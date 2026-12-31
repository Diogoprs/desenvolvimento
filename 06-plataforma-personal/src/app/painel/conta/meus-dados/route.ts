// "Baixar meus dados": devolve um arquivo JSON com os dados guardados do próprio personal.
// Leitura pela sessão (RLS) e sempre filtrada pelo id da conta: mesmo uma conta de admin só leva os seus.
import { NextResponse } from "next/server";
import { montarMeusDados, nomeArquivoMeusDados, type Linha } from "@/lib/conta/meus-dados";
import { usuarioVerificado } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";

export async function GET(req: Request) {
  const supabase = await criarClienteServidor();
  const usuario = { user: await usuarioVerificado(supabase) };
  const uid = usuario.user?.id;
  if (!uid) return NextResponse.redirect(new URL("/entrar", req.url));

  const lista = async (q: PromiseLike<{ data: unknown; error: unknown }>): Promise<Linha[]> => {
    const { data, error } = await q;
    if (error) throw new Error("FALHA_LER");
    return (data as Linha[] | null) ?? [];
  };
  const uma = async (q: PromiseLike<{ data: unknown; error: unknown }>): Promise<Linha | null> => {
    const { data, error } = await q;
    if (error) throw new Error("FALHA_LER");
    return (data as Linha | null) ?? null;
  };

  try {
    const [conta, personal, fotos, tiposTreino, treinos, academias, alunos, horarios, bloqueios, series, aulas, alteracoesAgenda, assinatura, cobrancas, aceites, pedidos] =
      await Promise.all([
        uma(supabase.from("contas").select("*").eq("id", uid).maybeSingle()),
        uma(supabase.from("personais").select("*").eq("id", uid).maybeSingle()),
        lista(supabase.from("fotos").select("*").eq("personal_id", uid).order("ordem")),
        lista(supabase.from("tipos_treino").select("*").eq("personal_id", uid).order("criado_em")),
        lista(supabase.from("treinos").select("*").eq("personal_id", uid).order("criado_em")),
        lista(supabase.from("academias").select("*").eq("personal_id", uid).order("criado_em")),
        lista(supabase.from("alunos").select("*").eq("personal_id", uid).order("criado_em")),
        lista(supabase.from("horarios_atendimento").select("*").eq("personal_id", uid)),
        lista(supabase.from("bloqueios").select("*").eq("personal_id", uid)),
        lista(supabase.from("series_aula").select("*, series_alunos(*)").eq("personal_id", uid)),
        lista(supabase.from("aulas").select("*, aula_alunos(*)").eq("personal_id", uid)),
        lista(supabase.from("alteracoes_agenda").select("*").eq("personal_id", uid).order("criado_em")),
        uma(supabase.from("assinaturas").select("*").eq("personal_id", uid).maybeSingle()),
        lista(supabase.from("cobrancas").select("*").eq("personal_id", uid).order("vencimento")),
        lista(supabase.from("aceites").select("*").eq("conta_id", uid).order("aceito_em")),
        lista(supabase.from("pedidos_lgpd").select("*").eq("conta_id", uid).order("criado_em")),
      ]);

    const agora = new Date();
    const dados = montarMeusDados({
      agora,
      email: usuario.user?.email ?? "",
      conta,
      personal,
      fotos,
      tiposTreino,
      treinos,
      academias,
      alunos,
      horarios,
      bloqueios,
      series,
      aulas,
      alteracoesAgenda,
      assinatura,
      cobrancas,
      aceites,
      pedidos,
      urlFoto: (caminho) => supabase.storage.from("portfolio").getPublicUrl(caminho).data.publicUrl,
    });
    return new NextResponse(JSON.stringify(dados, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${nomeArquivoMeusDados(agora)}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    console.error(`meus dados: falha ao montar o arquivo da conta ${uid}`);
    return new NextResponse("Não conseguimos gerar o arquivo agora. Tente de novo em instantes.", {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
}
