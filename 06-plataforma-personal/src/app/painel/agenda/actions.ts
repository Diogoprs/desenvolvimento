"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { conferirAulaAvulsa } from "@/lib/agenda/aula-avulsa";
import { dataValida, hojeISO, instanteLocal } from "@/lib/agenda/tempo";
import { mensagemDeErro } from "@/lib/erros";
import { usuarioVerificado } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";

const ERRO_SESSAO = "Sua sessão expirou. Entre de novo.";
const CONFIRA = "Confira os campos.";

const data = z.string().refine(dataValida, "Informe uma data válida.");
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Informe uma hora válida.");
const duracao = z.number().int().min(10, "A duração mínima é 10 minutos.").max(480, "A duração máxima é 8 horas.");
const id = z.string().uuid();
const detalhes = {
  duracao_min: duracao,
  vagas: z.number().int().min(1, "Informe pelo menos 1 vaga.").max(50, "No máximo 50 vagas."),
  tipo_treino_id: id.nullable(),
  local: z.string().trim().max(160, "O local pode ter até 160 caracteres.").nullable(),
  obs: z.string().trim().max(500, "A observação pode ter até 500 caracteres.").nullable(),
  alunos: z.array(id).max(50),
};

const esquemaAula = z.object({ data, hora, ...detalhes });
const esquemaSerie = z.object({
  data, hora, ...detalhes,
  dias_semana: z.array(z.number().int().min(0).max(6)).min(1, "Escolha pelo menos um dia da semana."),
  fim: data.nullable(),
});

async function contexto() {
  const supabase = await criarClienteServidor();
  const u = { user: await usuarioVerificado(supabase) };
  return { supabase, uid: u.user?.id ?? null };
}

function atualizar() {
  revalidatePath("/painel/agenda");
}

function vazioParaNulo<T extends { local: string | null; obs: string | null }>(v: T) {
  return { ...v, local: v.local || null, obs: v.obs || null };
}

export type EntradaAula = z.input<typeof esquemaAula>;
export type EntradaSerie = z.input<typeof esquemaSerie>;

export async function marcarAula(entrada: EntradaAula): Promise<{ erro?: string; id?: string }> {
  const r = esquemaAula.safeParse(entrada);
  if (!r.success) return { erro: r.error.issues[0]?.message ?? CONFIRA };
  if (r.data.alunos.length > r.data.vagas) return { erro: "Há mais alunos do que vagas." };
  // Aula avulsa: 15 a 300 minutos, até 1 ano à frente (o banco confere o mesmo, 0061).
  const teto = conferirAulaAvulsa({ data: r.data.data, duracaoMin: r.data.duracao_min }, hojeISO());
  if (teto) return { erro: teto };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { data: criada, error } = await supabase.rpc("marcar_aula", {
    p: { ...vazioParaNulo(r.data), inicio: instanteLocal(r.data.data, r.data.hora).toISOString(), data: undefined, hora: undefined },
  });
  if (error) return { erro: mensagemDeErro(error) };
  atualizar();
  return { id: criada as string };
}

export async function criarSerie(entrada: EntradaSerie): Promise<{ erro?: string; criadas?: number; conflitos?: string[] }> {
  const r = esquemaSerie.safeParse(entrada);
  if (!r.success) return { erro: r.error.issues[0]?.message ?? CONFIRA };
  if (r.data.alunos.length > r.data.vagas) return { erro: "Há mais alunos do que vagas." };
  if (r.data.fim && r.data.fim < r.data.data) return { erro: "O fim da repetição vem antes do começo." };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { data: res, error } = await supabase.rpc("criar_serie", {
    p: { ...vazioParaNulo(r.data), inicio: r.data.data, data: undefined },
  });
  if (error) return { erro: mensagemDeErro(error) };
  atualizar();
  const o = res as { criadas: number; conflitos: string[] };
  return { criadas: o.criadas, conflitos: o.conflitos ?? [] };
}

export async function cancelarAula(aulaId: string, motivo?: string): Promise<{ erro?: string }> {
  if (!id.safeParse(aulaId).success) return { erro: CONFIRA };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { error } = await supabase.rpc("cancelar_aula", { p_aula: aulaId, p_motivo: motivo?.trim() || null });
  if (error) return { erro: mensagemDeErro(error) };
  atualizar();
  return {};
}

export async function cancelarSerie(serieId: string, aPartir: string, motivo?: string): Promise<{ erro?: string; canceladas?: number }> {
  if (!id.safeParse(serieId).success || !dataValida(aPartir)) return { erro: CONFIRA };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { data: n, error } = await supabase.rpc("cancelar_serie", { p_serie: serieId, p_a_partir: aPartir, p_motivo: motivo?.trim() || null });
  if (error) return { erro: mensagemDeErro(error) };
  atualizar();
  return { canceladas: Number(n ?? 0) };
}

export async function alterarAula(aulaId: string, d: string, h: string, duracaoMin: number): Promise<{ erro?: string }> {
  const r = z.object({ aulaId: id, d: data, h: hora, duracaoMin: duracao }).safeParse({ aulaId, d, h, duracaoMin });
  if (!r.success) return { erro: r.error.issues[0]?.message ?? CONFIRA };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { error } = await supabase.rpc("alterar_aula", {
    p_aula: aulaId, p_inicio: instanteLocal(d, h).toISOString(), p_duracao_min: duracaoMin,
  });
  if (error) return { erro: mensagemDeErro(error) };
  atualizar();
  return {};
}

/** Muda a hora e a duração desta aula da série e das próximas (a partir do dia local dela). */
export async function alterarSerie(
  serieId: string, aPartir: string, h: string, duracaoMin: number,
): Promise<{ erro?: string; criadas?: number; conflitos?: string[] }> {
  const r = z.object({ serieId: id, aPartir: data, h: hora, duracaoMin: duracao }).safeParse({ serieId, aPartir, h, duracaoMin });
  if (!r.success) return { erro: r.error.issues[0]?.message ?? CONFIRA };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { data: res, error } = await supabase.rpc("alterar_serie", {
    p_serie: serieId, p_a_partir: aPartir, p: { hora: h, duracao_min: duracaoMin },
  });
  if (error) return { erro: mensagemDeErro(error) };
  atualizar();
  const o = res as { criadas: number; conflitos: string[] };
  return { criadas: o.criadas, conflitos: o.conflitos ?? [] };
}

const esquemaHorarios = z.object({
  dias: z.array(z.number().int().min(0).max(6)).min(1, "Escolha pelo menos um dia da semana."),
  inicio: hora, fim: hora,
}).refine((v) => v.fim > v.inicio, { message: "O fim precisa ser depois do começo.", path: ["fim"] });

export async function criarHorarios(entrada: { dias: number[]; inicio: string; fim: string }): Promise<{ erro?: string }> {
  const r = esquemaHorarios.safeParse(entrada);
  if (!r.success) return { erro: r.error.issues[0]?.message ?? CONFIRA };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const novas = [...new Set(r.data.dias)].map((dia_semana) => ({ dia_semana, inicio: r.data.inicio, fim: r.data.fim }));
  const { error } = await supabase.rpc("adicionar_horario_atendimento", { p: novas });
  if (error) return { erro: mensagemDeErro(error) };
  revalidatePath("/painel/agenda", "layout");
  return {};
}

export async function apagarHorario(horarioId: string): Promise<{ erro?: string }> {
  if (!id.safeParse(horarioId).success) return { erro: CONFIRA };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { error } = await supabase.rpc("remover_horario_atendimento", { p_id: horarioId });
  if (error) return { erro: mensagemDeErro(error) };
  revalidatePath("/painel/agenda", "layout");
  return {};
}

const esquemaBloqueio = z.object({
  dataInicio: data, horaInicio: hora, dataFim: data, horaFim: hora,
  motivo: z.string().trim().max(160, "O motivo pode ter até 160 caracteres."),
});

export async function criarBloqueio(entrada: z.input<typeof esquemaBloqueio>): Promise<{ erro?: string }> {
  const r = esquemaBloqueio.safeParse(entrada);
  if (!r.success) return { erro: r.error.issues[0]?.message ?? CONFIRA };
  const ini = instanteLocal(r.data.dataInicio, r.data.horaInicio);
  const fim = instanteLocal(r.data.dataFim, r.data.horaFim);
  if (fim <= ini) return { erro: "O fim do bloqueio precisa ser depois do começo." };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { error } = await supabase.from("bloqueios").insert({
    personal_id: uid, periodo: `[${ini.toISOString()},${fim.toISOString()})`, motivo: r.data.motivo || null,
  });
  if (error) return { erro: mensagemDeErro(error) };
  revalidatePath("/painel/agenda", "layout");
  return {};
}

export async function apagarBloqueio(bloqueioId: string): Promise<{ erro?: string }> {
  if (!id.safeParse(bloqueioId).success) return { erro: CONFIRA };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { error } = await supabase.from("bloqueios").delete().eq("id", bloqueioId).eq("personal_id", uid);
  if (error) return { erro: mensagemDeErro(error) };
  revalidatePath("/painel/agenda", "layout");
  return {};
}
