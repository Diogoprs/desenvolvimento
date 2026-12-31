"use server";

import { revalidatePath } from "next/cache";
import { mensagemDeErro } from "@/lib/erros";
import { usuarioVerificado } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";
import { esquemaTipoTreino, validarTreino } from "@/lib/treinos/esquema";

const ERRO_SESSAO = "Sua sessão expirou. Entre de novo.";
export type Retorno = { erro?: string; erros?: string[] };

async function contexto() {
  const supabase = await criarClienteServidor();
  const data = { user: await usuarioVerificado(supabase) };
  return { supabase, uid: data.user?.id ?? null };
}

function primeiroErro(r: { error: { issues: { message: string }[] } }): string {
  return r.error.issues[0]?.message ?? "Confira os campos.";
}

export type EntradaTipo = { nome: string; descricao: string; duracao_min: string; preco: string };

export async function criarTipo(entrada: EntradaTipo): Promise<Retorno> {
  const r = esquemaTipoTreino.safeParse(entrada);
  if (!r.success) return { erro: primeiroErro(r) };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { error } = await supabase.from("tipos_treino").insert({ ...r.data, personal_id: uid });
  if (error) return { erro: mensagemDeErro(error) };
  revalidatePath("/painel/treinos");
  return {};
}

export async function salvarTipo(id: string, entrada: EntradaTipo): Promise<Retorno> {
  const r = esquemaTipoTreino.safeParse(entrada);
  if (!r.success) return { erro: primeiroErro(r) };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { error } = await supabase.from("tipos_treino").update(r.data).eq("id", id).eq("personal_id", uid);
  if (error) return { erro: mensagemDeErro(error) };
  revalidatePath("/painel/treinos");
  return {};
}

export async function apagarTipo(id: string): Promise<Retorno> {
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { error } = await supabase.from("tipos_treino").delete().eq("id", id).eq("personal_id", uid);
  if (error) return { erro: mensagemDeErro(error) };
  revalidatePath("/painel/treinos");
  return {};
}

/** Cria o treino como rascunho (conta no limite do plano) e devolve o id para abrir o editor. */
export async function criarTreino(titulo: string): Promise<Retorno & { id?: string }> {
  const t = String(titulo ?? "").trim();
  if (t.length < 1 || t.length > 160) return { erro: "Informe o título do treino (até 160 letras)." };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { data, error } = await supabase
    .from("treinos").insert({ personal_id: uid, titulo: t, rascunho: true }).select("id").single();
  if (error || !data) return { erro: mensagemDeErro(error) };
  revalidatePath("/painel/treinos");
  return { id: data.id };
}

export async function apagarTreino(id: string): Promise<Retorno> {
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { error } = await supabase.from("treinos").delete().eq("id", id).eq("personal_id", uid);
  if (error) return { erro: mensagemDeErro(error) };
  revalidatePath("/painel/treinos");
  return {};
}

/** Salva o treino. `publicar` exige ao menos um exercício em cada dia; sem ele, vai como rascunho. */
export async function salvarTreino(id: string, treino: unknown, publicar: boolean): Promise<Retorno> {
  const v = validarTreino(treino, { publicar: publicar === true });
  if (!v.ok) return { erro: v.erros[0], erros: v.erros };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const d = v.dados;
  const { data, error } = await supabase
    .from("treinos")
    .update({
      titulo: d.titulo, objetivo: d.objetivo || null, nivel: d.nivel || null,
      descricao: d.descricao || null, dias: d.dias, rascunho: publicar !== true,
    })
    .eq("id", id).eq("personal_id", uid).select("id");
  if (error) return { erro: mensagemDeErro(error) };
  if (!data?.length) return { erro: "Treino não encontrado." };
  revalidatePath("/painel/treinos");
  revalidatePath(`/painel/treinos/${id}`);
  return {};
}
