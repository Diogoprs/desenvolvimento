"use server";

import { revalidatePath } from "next/cache";
import { exigirAdmin } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";
import { aprovarCadastro, desaprovarCadastro, type Resultado } from "../actions";

export type ResultadoDecisao = Resultado & { proximo?: string | null };

/** Quem é o primeiro da fila agora (mais antigo em análise), para abrir depois da decisão. */
async function primeiroDaFila(): Promise<string | null> {
  const supabase = await criarClienteServidor();
  const { data } = await supabase.rpc("admin_fila_aprovacoes");
  const fila = (data ?? []) as { id: string }[];
  return fila[0]?.id ?? null;
}

async function depois(r: Resultado): Promise<ResultadoDecisao> {
  if (r.erro) return r;
  // O número no menu mora no layout do admin.
  revalidatePath("/admin", "layout");
  return { ok: true, proximo: await primeiroDaFila() };
}

/** Aprova (a página vai ao ar) e diz qual cadastro abrir em seguida. */
export async function aprovarEAvancar(personal: string): Promise<ResultadoDecisao> {
  await exigirAdmin();
  return depois(await aprovarCadastro(personal));
}

/** Recusa com motivo obrigatório (o personal vê) e diz qual cadastro abrir em seguida. */
export async function recusarEAvancar(personal: string, motivo: string): Promise<ResultadoDecisao> {
  await exigirAdmin();
  return depois(await desaprovarCadastro(personal, motivo));
}
