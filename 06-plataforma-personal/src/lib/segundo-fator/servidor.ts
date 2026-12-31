import "server-only";
import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { enviarEmail } from "@/lib/email/enviar";
import { mensagemCodigo } from "@/lib/email/modelos";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { gravarCaixaTeste } from "./caixa-teste";
import { COOKIE_APARELHO, DIA_MS, sessionIdDoToken } from "./regras";
import { criarServicoSegundoFator, type CanalCodigo, type Finalidade, type RepoSegundoFator } from "./servico";

// Verificação em duas etapas com as dependências reais: tabelas da migração 0050 pela
// service_role (o navegador não grava nelas) e envio por e-mail. Só no servidor.

function repoSupabase(admin: SupabaseClient): RepoSegundoFator {
  return {
    async ultimoCodigo(conta, finalidade) {
      const { data, error } = await admin
        .from("codigos_verificacao")
        .select("id, hash, expira_em, criado_em, tentativas, usado_em")
        .eq("conta_id", conta).eq("finalidade", finalidade)
        .order("criado_em", { ascending: false }).order("id", { ascending: false })
        .limit(1).maybeSingle();
      if (error) throw new Error("FALHA_LER_CODIGO");
      if (!data) return null;
      return {
        id: String(data.id), hash: data.hash as string, expiraEm: new Date(data.expira_em as string),
        criadoEm: new Date(data.criado_em as string), tentativas: data.tentativas as number, usado: !!data.usado_em,
      };
    },
    async gravarCodigo(conta, finalidade, hash, expiraEm, criadoEm) {
      await this.descartarCodigos(conta, finalidade);
      const { error } = await admin.from("codigos_verificacao").insert({
        conta_id: conta, finalidade, hash, expira_em: expiraEm.toISOString(), criado_em: criadoEm.toISOString(),
      });
      if (error) throw new Error("FALHA_GRAVAR_CODIGO");
    },
    async descartarCodigos(conta, finalidade) {
      const { error } = await admin.from("codigos_verificacao").delete().eq("conta_id", conta).eq("finalidade", finalidade);
      if (error) throw new Error("FALHA_DESCARTAR_CODIGO");
    },
    async contarTentativa(id, antes) {
      const { data, error } = await admin
        .from("codigos_verificacao").update({ tentativas: antes + 1 })
        .eq("id", id).eq("tentativas", antes).is("usado_em", null).select("id");
      return !error && (data ?? []).length === 1;
    },
    async marcarUsado(id) {
      const { data, error } = await admin
        .from("codigos_verificacao").update({ usado_em: new Date().toISOString() })
        .eq("id", id).is("usado_em", null).select("id");
      return !error && (data ?? []).length === 1;
    },
    async gravarAparelho(conta, hash, expiraEm) {
      // Aproveita para limpar os vencidos da conta.
      await admin.from("aparelhos_confiaveis").delete().eq("conta_id", conta).lt("expira_em", new Date().toISOString());
      const { error } = await admin.from("aparelhos_confiaveis").insert({ conta_id: conta, hash, expira_em: expiraEm.toISOString() });
      if (error) throw new Error("FALHA_GRAVAR_APARELHO");
    },
    async buscarAparelho(hash) {
      const { data } = await admin.from("aparelhos_confiaveis").select("conta_id, expira_em").eq("hash", hash).maybeSingle();
      return data ? { conta: data.conta_id as string, expiraEm: new Date(data.expira_em as string) } : null;
    },
    async apagarAparelhos(conta) {
      const { error } = await admin.from("aparelhos_confiaveis").delete().eq("conta_id", conta);
      if (error) throw new Error("FALHA_APAGAR_APARELHOS");
    },
    async contarEventos(conta, tipo, desde) {
      const { count, error } = await admin
        .from("eventos_verificacao").select("id", { count: "exact", head: true })
        .eq("conta_id", conta).eq("tipo", tipo).gte("em", desde.toISOString());
      if (error) throw new Error("FALHA_LER_EVENTOS");
      return count ?? 0;
    },
    async registrarEvento(conta, tipo, em) {
      // Aproveita para limpar o que já saiu da maior janela (24 h).
      await admin.from("eventos_verificacao").delete().eq("conta_id", conta).lt("em", new Date(em.getTime() - DIA_MS).toISOString());
      const { error } = await admin.from("eventos_verificacao").insert({ conta_id: conta, tipo, em: em.toISOString() });
      if (error) throw new Error("FALHA_GRAVAR_EVENTO");
    },
  };
}

/** Canal de e-mail. Outro canal (WhatsApp) implementa a mesma interface CanalCodigo. */
const canalEmail: CanalCodigo = {
  async enviarCodigo({ destino, codigo, finalidade, conta }) {
    await gravarCaixaTeste(conta, codigo, finalidade);
    await enviarEmail({ para: destino, ...mensagemCodigo(codigo, finalidade) });
  },
};

export function servicoSegundoFator() {
  return criarServicoSegundoFator({ repo: repoSupabase(criarClienteAdmin()), canal: canalEmail });
}

/** A verificação está ligada para a conta? (Lida pela service_role.) */
export async function segundoFatorLigado(conta: string): Promise<{ ligado: boolean; ligadoEm: string | null }> {
  const { data, error } = await criarClienteAdmin().from("segundo_fator").select("ligado, ligado_em").eq("conta_id", conta).maybeSingle();
  if (error) throw new Error("FALHA_LER_SEGUNDO_FATOR");
  return { ligado: !!data?.ligado, ligadoEm: (data?.ligado_em as string | null | undefined) ?? null };
}

/** Marca a sessão do Auth como verificada (some sozinha quando a sessão acaba: FK com cascata). */
export async function marcarSessaoVerificada(sessionId: string, conta: string): Promise<void> {
  const { error } = await criarClienteAdmin()
    .from("sessoes_verificadas").upsert({ session_id: sessionId, conta_id: conta }, { onConflict: "session_id" });
  if (error) throw new Error("FALHA_MARCAR_SESSAO");
}

/** session_id da sessão atual, conferido pelo Auth (getClaims). */
export async function sessionIdAtual(supabase: SupabaseClient): Promise<string | null> {
  const { data } = await supabase.auth.getClaims();
  const sid = (data?.claims as { session_id?: unknown } | undefined)?.session_id;
  return typeof sid === "string" ? sid : null;
}

/** Liga a verificação (depois do código 'ligar'), marca esta sessão e começa sem aparelhos confiáveis. */
export async function ligarSegundoFator(conta: string, sessionId: string): Promise<void> {
  const admin = criarClienteAdmin();
  const agora = new Date().toISOString();
  const { error } = await admin.from("segundo_fator")
    .upsert({ conta_id: conta, ligado: true, ligado_em: agora, atualizado_em: agora }, { onConflict: "conta_id" });
  if (error) throw new Error("FALHA_LIGAR");
  await marcarSessaoVerificada(sessionId, conta);
  await admin.from("aparelhos_confiaveis").delete().eq("conta_id", conta);
}

export async function desligarSegundoFator(conta: string): Promise<void> {
  const admin = criarClienteAdmin();
  const { error } = await admin.from("segundo_fator")
    .update({ ligado: false, ligado_em: null, atualizado_em: new Date().toISOString() }).eq("conta_id", conta);
  if (error) throw new Error("FALHA_DESLIGAR");
  await admin.from("aparelhos_confiaveis").delete().eq("conta_id", conta);
  await admin.from("codigos_verificacao").delete().eq("conta_id", conta);
}

// --- Cookie do aparelho confiável ---------------------------------------------------------------

export async function lerCookieAparelho(): Promise<string | undefined> {
  return (await cookies()).get(COOKIE_APARELHO)?.value;
}

export async function gravarCookieAparelho(token: string, expiraEm: Date): Promise<void> {
  (await cookies()).set(COOKIE_APARELHO, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", expires: expiraEm,
  });
}

/** Encerra a confiança de todos os aparelhos da conta (troca de senha, "Sair de todos os aparelhos"). */
export async function encerrarConfianca(conta: string): Promise<void> {
  await servicoSegundoFator().esquecerAparelhos(conta);
  try {
    (await cookies()).delete(COOKIE_APARELHO);
  } catch {
    // Fora de uma ação ou rota: o cookie fica, mas o token já não vale.
  }
}

/**
 * Depois de criar a sessão (senha, link do e-mail ou Google). Com a verificação ligada:
 * aparelho confiável marca a sessão como verificada sem código; senão envia o código e devolve o
 * caminho da tela de verificação. Devolve null quando a pessoa pode seguir para o destino.
 */
export async function verificacaoAposLogin(p: {
  conta: string;
  email: string | undefined;
  accessToken: string | undefined;
  destino: string;
}): Promise<string | null> {
  const { ligado } = await segundoFatorLigado(p.conta);
  if (!ligado) return null;
  const servico = servicoSegundoFator();
  const sid = sessionIdDoToken(p.accessToken ?? "");
  if (sid && (await servico.aparelhoConfiavel(p.conta, await lerCookieAparelho()))) {
    await marcarSessaoVerificada(sid, p.conta);
    return null;
  }
  if (p.email) {
    const r = await servico.enviarCodigo({ conta: p.conta, destino: p.email, finalidade: "entrar" });
    if (!r.ok && r.motivo === "falha_envio") console.error("verificacaoAposLogin: falha ao enviar o código");
  }
  return `/verificar?volta=${encodeURIComponent(p.destino)}`;
}

/** Envia um código (reenviar na tela de verificação, ou ligar em Minha conta). */
export async function enviarCodigoConta(conta: string, email: string, finalidade: Finalidade) {
  return servicoSegundoFator().enviarCodigo({ conta, destino: email, finalidade });
}
