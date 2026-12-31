"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { CAMINHO_ACEITAR, documentosPendentes, type AceiteGravado } from "@/lib/legal/documentos";
import { registrarAcesso } from "@/lib/legal/registrar-acesso";
import {
  enviarCodigoConta, gravarCookieAparelho, marcarSessaoVerificada, servicoSegundoFator, sessionIdAtual,
} from "@/lib/segundo-fator/servidor";
import { mensagemConferencia, mensagemEnvio } from "@/lib/segundo-fator/servico";
import { criarClienteServidor } from "@/lib/supabase/server";
import { destinoSeguro } from "@/lib/validacao/cadastro";

export type EstadoVerificar = { erro?: string; ok?: string };

const ERRO_SESSAO = "Sua sessão expirou. Entre de novo.";

/** Confere o código da verificação em duas etapas e libera esta sessão. */
export async function confirmarCodigo(_anterior: EstadoVerificar, dados: FormData): Promise<EstadoVerificar> {
  const supabase = await criarClienteServidor();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/entrar");
  const conta = data.user.id;
  const sid = await sessionIdAtual(supabase);
  if (!sid) return { erro: ERRO_SESSAO };

  const servico = servicoSegundoFator();
  try {
    const r = await servico.conferirCodigo({ conta, finalidade: "entrar", codigo: dados.get("codigo") });
    if (r.resultado !== "ok") return { erro: mensagemConferencia(r) };
    await marcarSessaoVerificada(sid, conta);
    if (dados.get("confiar") === "on") {
      const { token, expiraEm } = await servico.confiarAparelho(conta);
      await gravarCookieAparelho(token, expiraEm);
    }
  } catch {
    return { erro: "Não conseguimos conferir o código agora. Tente de novo em instantes." };
  }

  const destino = destinoSeguro(dados.get("volta"));
  // O proxy não roda no redirect de uma Server Action: mesma trava de novo aceite do login.
  if (/^\/painel([/?#]|$)/.test(destino)) {
    const { data: aceites } = await supabase.from("aceites").select("documento, versao, aceito_em").eq("conta_id", conta);
    if (Array.isArray(aceites) && documentosPendentes(aceites as AceiteGravado[]).length > 0) redirect(CAMINHO_ACEITAR);
  }
  redirect(destino);
}

/** Envia um novo código (depois de 60 segundos do anterior). */
export async function reenviarCodigo(): Promise<EstadoVerificar> {
  const supabase = await criarClienteServidor();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/entrar");
  if (!data.user.email) return { erro: "Sua conta não tem e-mail para receber o código. Fale com o suporte." };
  try {
    const r = await enviarCodigoConta(data.user.id, data.user.email, "entrar");
    if (!r.ok) return { erro: mensagemEnvio(r) };
  } catch {
    return { erro: mensagemEnvio({ ok: false, motivo: "falha_envio" }) };
  }
  revalidatePath("/verificar"); // atualiza a caixa de teste do desenvolvimento
  return { ok: "Enviamos um novo código. Confira o seu e-mail." };
}

/** Sair sem verificar (ex.: entrou na conta errada). */
export async function sairDaVerificacao(): Promise<void> {
  const supabase = await criarClienteServidor();
  const { data } = await supabase.auth.getUser();
  if (data.user) await registrarAcesso(data.user.id, "logout", await headers());
  await supabase.auth.signOut({ scope: "local" });
  redirect("/entrar");
}
