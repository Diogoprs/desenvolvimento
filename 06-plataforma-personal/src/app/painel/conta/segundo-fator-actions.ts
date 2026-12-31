"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { usuarioVerificado } from "@/lib/auth";
import { registrarAcesso } from "@/lib/legal/registrar-acesso";
import { mensagemConferencia, mensagemEnvio } from "@/lib/segundo-fator/servico";
import {
  desligarSegundoFator, encerrarConfianca, enviarCodigoConta, ligarSegundoFator, servicoSegundoFator, sessionIdAtual,
} from "@/lib/segundo-fator/servidor";
import { criarClienteServidor } from "@/lib/supabase/server";

// Verificação em duas etapas em Minha conta: ligar (com código), desligar e sair de todos.

export type EstadoSegundoFator = { etapa?: "codigo"; ok?: string; erro?: string };

const ERRO_SESSAO = "Sua sessão expirou. Entre de novo.";
const FALHA = "Não conseguimos fazer isso agora. Tente de novo em instantes.";

/** Ligar, passo 1: envia um código para o e-mail da conta (só liga depois de confirmar). */
export async function pedirCodigoLigar(): Promise<EstadoSegundoFator> {
  const supabase = await criarClienteServidor();
  const user = await usuarioVerificado(supabase);
  if (!user) return { erro: ERRO_SESSAO };
  if (!user.email) return { erro: "Sua conta não tem e-mail para receber o código." };
  try {
    const r = await enviarCodigoConta(user.id, user.email, "ligar");
    if (!r.ok) return r.motivo === "aguarde" ? { etapa: "codigo", erro: mensagemEnvio(r) } : { erro: mensagemEnvio(r) };
  } catch {
    return { erro: mensagemEnvio({ ok: false, motivo: "falha_envio" }) };
  }
  revalidatePath("/painel/conta");
  return { etapa: "codigo", ok: "Enviamos um código para o seu e-mail." };
}

/** Ligar, passo 2: confere o código e liga. Esta sessão já fica verificada. */
export async function confirmarLigar(_anterior: EstadoSegundoFator, dados: FormData): Promise<EstadoSegundoFator> {
  const supabase = await criarClienteServidor();
  const user = await usuarioVerificado(supabase);
  if (!user) return { erro: ERRO_SESSAO };
  const sid = await sessionIdAtual(supabase);
  if (!sid) return { erro: ERRO_SESSAO };
  try {
    const r = await servicoSegundoFator().conferirCodigo({ conta: user.id, finalidade: "ligar", codigo: dados.get("codigo") });
    if (r.resultado !== "ok") return { etapa: "codigo", erro: mensagemConferencia(r) };
    await ligarSegundoFator(user.id, sid);
  } catch {
    return { etapa: "codigo", erro: FALHA };
  }
  revalidatePath("/painel/conta");
  return { ok: "Verificação em duas etapas ligada. No próximo login, vamos pedir um código enviado por e-mail." };
}

export async function desligarVerificacao(): Promise<EstadoSegundoFator> {
  const supabase = await criarClienteServidor();
  const user = await usuarioVerificado(supabase);
  if (!user) return { erro: ERRO_SESSAO };
  try {
    await desligarSegundoFator(user.id);
  } catch {
    return { erro: FALHA };
  }
  revalidatePath("/painel/conta");
  return { ok: "Verificação em duas etapas desligada." };
}

/** Sair de todos os aparelhos: encerra todas as sessões e a confiança dos aparelhos. */
export async function sairDeTodos(): Promise<void> {
  const supabase = await criarClienteServidor();
  const user = await usuarioVerificado(supabase);
  if (user) {
    await registrarAcesso(user.id, "logout", await headers());
    try {
      await encerrarConfianca(user.id);
    } catch {
      console.error("sairDeTodos: falha ao apagar os aparelhos confiáveis");
    }
  }
  await supabase.auth.signOut({ scope: "global" }).catch(() => undefined);
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  redirect("/entrar");
}
