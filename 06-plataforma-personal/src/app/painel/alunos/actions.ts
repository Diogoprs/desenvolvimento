"use server";

import { revalidatePath } from "next/cache";
import { esquemaAluno, esquemaIdAluno, type EntradaAluno } from "@/lib/alunos/esquema";
import { mensagemDeErro } from "@/lib/erros";
import { usuarioVerificado } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";

const ERRO_SESSAO = "Sua sessão expirou. Entre de novo.";
const NAO_ACHADO = "Não encontramos este aluno.";

async function contexto() {
  const supabase = await criarClienteServidor();
  const data = { user: await usuarioVerificado(supabase) };
  return { supabase, uid: data.user?.id ?? null };
}

export async function criarAluno(entrada: EntradaAluno): Promise<{ erro?: string }> {
  const r = esquemaAluno.safeParse(entrada);
  if (!r.success) return { erro: r.error.issues[0]?.message ?? "Confira os campos." };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { error } = await supabase.from("alunos").insert({ ...r.data, personal_id: uid });
  if (error) return { erro: mensagemDeErro(error) };
  revalidatePath("/painel/alunos");
  return {};
}

export async function salvarAluno(id: string, entrada: EntradaAluno): Promise<{ erro?: string }> {
  if (!esquemaIdAluno.safeParse(id).success) return { erro: NAO_ACHADO };
  const r = esquemaAluno.safeParse(entrada);
  if (!r.success) return { erro: r.error.issues[0]?.message ?? "Confira os campos." };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { data, error } = await supabase.from("alunos").update(r.data).eq("id", id).eq("personal_id", uid).select("id");
  if (error) return { erro: mensagemDeErro(error) };
  if (!data || data.length === 0) return { erro: NAO_ACHADO };
  revalidatePath("/painel/alunos");
  return {};
}

/** Arquiva (libera a vaga) ou desarquiva (o banco confere o limite do plano). */
export async function arquivarAluno(id: string, arquivado: boolean): Promise<{ erro?: string }> {
  if (!esquemaIdAluno.safeParse(id).success) return { erro: NAO_ACHADO };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { data, error } = await supabase.from("alunos").update({ arquivado }).eq("id", id).eq("personal_id", uid).select("id");
  if (error) return { erro: mensagemDeErro(error) };
  if (!data || data.length === 0) return { erro: NAO_ACHADO };
  revalidatePath("/painel/alunos");
  return {};
}
