import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { criarClienteServidor } from "@/lib/supabase/server";
import { destinoSeguro } from "@/lib/validacao/cadastro";
import { aceitesDoCadastro } from "@/lib/legal/documentos";
import { registrarAcesso } from "@/lib/legal/registrar-acesso";
import { verificacaoAposLogin } from "@/lib/segundo-fator/servidor";

// Só os tipos que o produto usa: confirmação de cadastro e recuperação de senha.
const TIPOS: readonly string[] = ["signup", "recovery"];
const CODIGOS_CONTA = ["CONTA_ENCERRADA", "CPF_JA_CADASTRADO", "CPF_INVALIDO", "ACEITE_OBRIGATORIO", "NOME_INVALIDO", "CONTA_JA_CADASTRADA"];

// Destino do link de confirmação do e-mail: cria a sessão (código PKCE ou token_hash)
// e conclui o cadastro com os dados guardados no cadastro.
export async function GET(request: NextRequest) {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? request.nextUrl.origin;
  const ir = (caminho: string) => NextResponse.redirect(new URL(caminho, base));
  const linkInvalido = () => ir("/entrar?erro=link_invalido");
  // O código PKCE só vale no navegador que pediu o link (o verificador fica num cookie dele).
  const linkOutroNavegador = () => ir("/entrar?erro=link_outro_navegador");

  const params = request.nextUrl.searchParams;
  // Conta encerrada: o login está banido; o Auth devolve o erro na própria URL.
  const contaEncerrada = () => ir("/entrar?conta=encerrada");
  if (params.get("error_code") === "user_banned") return contaEncerrada();
  // Google: a pessoa recusou o acesso ou o provedor devolveu erro na própria URL.
  if (params.get("error") && !params.get("code") && !params.get("token_hash")) {
    return ir(params.get("error") === "access_denied" ? "/entrar?erro=google_cancelado" : "/entrar?erro=link_invalido");
  }
  const code = params.get("code");
  const tokenHash = params.get("token_hash");
  const tipo = params.get("type");

  const supabase = await criarClienteServidor();
  let user;
  let accessToken: string | undefined;
  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error || !data.user) return linkOutroNavegador();
    user = data.user;
    accessToken = data.session?.access_token;
  } else if (tokenHash && tipo && TIPOS.includes(tipo)) {
    const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: tipo as EmailOtpType });
    if (error || !data.user) return linkInvalido();
    user = data.user;
    accessToken = data.session?.access_token ?? undefined;
  } else {
    return linkInvalido();
  }

  // Registro de acesso (Marco Civil, art. 15): o link cria uma sessão (cadastro, recuperação e Google).
  await registrarAcesso(user.id, "login", request.headers);

  // Quem já tem conta (ex.: link de recuperação de senha) só segue para o destino: não registra de novo.
  const destino = destinoSeguro(params.get("volta") ?? params.get("next"));
  const { data: jaTem } = await supabase.from("contas").select("id, encerrada_em").eq("id", user.id).maybeSingle();
  if (jaTem?.encerrada_em) {
    // Segunda barreira, se o banimento falhou.
    await supabase.auth.signOut({ scope: "local" });
    return contaEncerrada();
  }
  if (jaTem) {
    // Verificação em duas etapas: o mesmo passo do login com senha vale para quem chega por
    // aqui (link do e-mail e Google). Na dúvida, a tela de verificação decide.
    let verificar: string | null;
    try {
      verificar = await verificacaoAposLogin({ conta: user.id, email: user.email, accessToken, destino });
    } catch {
      verificar = `/verificar?volta=${encodeURIComponent(destino)}`;
    }
    return ir(verificar ?? destino);
  }

  const meta = user.user_metadata ?? {};
  if (typeof meta.nome !== "string" || typeof meta.cpf !== "string" || meta.aceite !== true) {
    return ir("/completar-cadastro");
  }
  const { error: erroConta } = await supabase.rpc("registrar_conta", {
    p_nome: meta.nome,
    p_cpf: meta.cpf,
    p_aceite: true,
    p_personal: true,
    // Versões que a pessoa viu no formulário, só se forem as vigentes (o banco também confere); gravadas
    // junto com a conta. Senão, nada: a tela de novo aceite aparece no primeiro acesso ao painel.
    p_docs: aceitesDoCadastro(meta.aceites),
  });
  if (erroConta) {
    const codigo = CODIGOS_CONTA.find((c) => erroConta.message.includes(c)) ?? "ERRO";
    return ir(`/completar-cadastro?erro=${codigo}`);
  }
  return ir(destino);
}
