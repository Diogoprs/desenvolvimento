import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { CAMINHO_ACEITAR as ACEITAR, documentosPendentes, type AceiteGravado } from "@/lib/legal/documentos";
import { destinoSeguro } from "@/lib/validacao/cadastro";

const CONTA = "/painel/conta";
const VERIFICAR = "/verificar";

// Verificação otimista de rota (a segurança de verdade está no banco, com RLS).
// Next 16 chama o antigo "middleware" de "proxy".
export async function proxy(request: NextRequest) {
  let resposta = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(lista) {
          lista.forEach(({ name, value }) => request.cookies.set(name, value));
          resposta = NextResponse.next({ request });
          lista.forEach(({ name, value, options }) => resposta.cookies.set(name, value, options));
        },
      },
    },
  );

  function redirecionar(caminho: string) {
    const url = request.nextUrl.clone();
    const [rota, consulta] = caminho.split("?");
    url.pathname = rota;
    url.search = consulta ? `?${consulta}` : "";
    const r = NextResponse.redirect(url);
    resposta.cookies.getAll().forEach((c) => r.cookies.set(c));
    return r;
  }

  const { pathname, search } = request.nextUrl;
  const { data } = await supabase.auth.getUser();
  const user = data.user;

  if (!user) {
    return redirecionar(`/entrar?volta=${encodeURIComponent(pathname + search)}`);
  }

  // Os aceites vêm na mesma consulta (FK aceites.conta_id -> contas.id; a RLS só devolve os do próprio).
  // Junto, a verificação em duas etapas: sessão ainda sem o código? Erro conta como pendente.
  const [leitura, verificacao] = await Promise.all([
    supabase.from("contas").select("id, encerrada_em, aceites(documento, versao, aceito_em)").eq("id", user.id).maybeSingle(),
    supabase.rpc("verificacao_pendente"),
  ]);
  let { data: conta, error: erroConta } = leitura;
  const pendente = !!verificacao.error || verificacao.data !== false;
  if (erroConta) {
    // Falha só na leitura dos aceites não pode mandar quem tem conta para o completar-cadastro:
    // repete sem os aceites (a trava de novo aceite fica de fora nesta requisição).
    ({ data: conta, error: erroConta } = await supabase.from("contas").select("id, encerrada_em").eq("id", user.id).maybeSingle());
  }
  if (!conta) {
    return pathname === "/completar-cadastro" ? resposta : redirecionar("/completar-cadastro");
  }
  // Conta encerrada: o banco já não deixa ler nem escrever nada; aqui a sessão acaba e a
  // pessoa vê o aviso na tela de entrar (o login está banido, então não volta).
  if ((conta as { encerrada_em?: string | null }).encerrada_em) {
    await supabase.auth.signOut({ scope: "local" });
    return redirecionar("/entrar?conta=encerrada");
  }
  if (pathname === "/completar-cadastro") return redirecionar("/painel");

  // Verificação em duas etapas, antes de tudo o que é do painel e do admin (inclusive a tela
  // de novo aceite e a troca de senha pelo link): sem o código, só a tela de verificação.
  if (pathname === VERIFICAR) {
    return pendente ? resposta : redirecionar(destinoSeguro(request.nextUrl.searchParams.get("volta")));
  }
  if (pendente) return redirecionar(`${VERIFICAR}?volta=${encodeURIComponent(pathname + search)}`);

  // Novo aceite: com versão nova de um documento obrigatório ainda não aceita, o painel
  // inteiro (páginas, navegações e Server Actions, que também passam por aqui) leva à tela de aceite.
  // A própria tela fica de fora (sem laço), e Minha conta também: quem não aceita precisa poder sair,
  // trocar a senha e encerrar a conta (a tela de aceite manda para lá). O /admin não tem esta trava. Feito aqui, e não no layout
  // do painel, porque o proxy conhece o caminho e roda antes de renderizar qualquer coisa.
  if ((pathname === "/painel" || pathname.startsWith("/painel/")) && pathname !== ACEITAR && pathname !== CONTA) {
    const aceites = (conta as { aceites?: AceiteGravado[] | null }).aceites;
    if (Array.isArray(aceites) && documentosPendentes(aceites).length > 0) return redirecionar(ACEITAR);
  }

  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    const { data: admin } = await supabase.rpc("eh_admin");
    if (admin !== true) return redirecionar("/painel");
  }

  return resposta;
}

export const config = {
  matcher: ["/painel/:path*", "/admin/:path*", "/completar-cadastro", "/redefinir-senha", "/verificar"],
};
