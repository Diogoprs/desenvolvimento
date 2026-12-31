"use server";

import { revalidatePath } from "next/cache";
import { mensagemDeErro } from "@/lib/erros";
import { usuarioVerificado } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";
import { esquemaAcademia } from "@/lib/treinos/esquema";

const ERRO_SESSAO = "Sua sessão expirou. Entre de novo.";
export type EntradaAcademia = { nome: string; endereco: string; cep: string };

async function contexto() {
  const supabase = await criarClienteServidor();
  const data = { user: await usuarioVerificado(supabase) };
  return { supabase, uid: data.user?.id ?? null };
}

export async function criarAcademia(entrada: EntradaAcademia): Promise<{ erro?: string }> {
  const r = esquemaAcademia.safeParse(entrada);
  if (!r.success) return { erro: r.error.issues[0]?.message ?? "Confira os campos." };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { error } = await supabase.from("academias").insert({ ...r.data, personal_id: uid });
  if (error) return { erro: mensagemDeErro(error) };
  revalidatePath("/painel/academias");
  return {};
}

export async function salvarAcademia(id: string, entrada: EntradaAcademia): Promise<{ erro?: string }> {
  const r = esquemaAcademia.safeParse(entrada);
  if (!r.success) return { erro: r.error.issues[0]?.message ?? "Confira os campos." };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { error } = await supabase.from("academias").update(r.data).eq("id", id).eq("personal_id", uid);
  if (error) return { erro: mensagemDeErro(error) };
  revalidatePath("/painel/academias");
  return {};
}

export async function apagarAcademia(id: string): Promise<{ erro?: string }> {
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { error } = await supabase.from("academias").delete().eq("id", id).eq("personal_id", uid);
  if (error) return { erro: mensagemDeErro(error) };
  revalidatePath("/painel/academias");
  return {};
}
