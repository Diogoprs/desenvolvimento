import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { COLUNAS_PERFIL, type PerfilPersonal } from "./tipos";

/** Lê o perfil do personal logado (com o nome da conta) e quantos tipos de treino ele tem. */
export async function carregarPerfil(
  supabase: SupabaseClient,
  id: string,
): Promise<{ perfil: PerfilPersonal; qtdTipos: number } | null> {
  const [p, c, t] = await Promise.all([
    supabase.from("personais").select(COLUNAS_PERFIL).eq("id", id).maybeSingle(),
    supabase.from("contas").select("nome").eq("id", id).maybeSingle(),
    supabase.from("tipos_treino").select("id", { count: "exact", head: true }).eq("personal_id", id),
  ]);
  if (!p.data) return null;
  const { cref_foto_path, ...linha } = p.data as unknown as Omit<PerfilPersonal, "nome" | "preco_aula" | "cref_com_foto"> & {
    preco_aula: string | number | null;
    cref_foto_path: string | null;
  };
  return {
    perfil: {
      ...linha,
      cref_com_foto: !!cref_foto_path?.trim(),
      preco_aula: linha.preco_aula === null ? null : Number(linha.preco_aula),
      nome: (c.data?.nome as string | undefined) ?? null,
    },
    qtdTipos: t.count ?? 0,
  };
}

/** Domínio mostrado nos links (sem https://). */
export function dominioDoSite(): string {
  try {
    return new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "").host;
  } catch {
    return "treinadortreinados.com.br";
  }
}
