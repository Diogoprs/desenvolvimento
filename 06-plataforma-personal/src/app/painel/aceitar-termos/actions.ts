"use server";

import { redirect } from "next/navigation";
import { mensagemDeErro } from "@/lib/erros";
import { aceitesAtuais } from "@/lib/legal/documentos";
import { usuarioVerificado } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";

export type EstadoAceite = { erro?: string };

/** Grava o aceite das versões vigentes dos documentos obrigatórios e volta ao painel. */
export async function aceitarTermos(): Promise<EstadoAceite> {
  const supabase = await criarClienteServidor();
  const data = { user: await usuarioVerificado(supabase) };
  if (!data.user) redirect("/entrar");
  // As versões vêm do servidor (documentos.ts), nunca do formulário.
  const { error } = await supabase.rpc("aceitar_documentos", { p_docs: aceitesAtuais() });
  if (error) return { erro: mensagemDeErro(error) };
  redirect("/painel");
}
