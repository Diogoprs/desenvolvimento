import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Uso e limite de um item do plano (por exemplo "fotos"), pela função meus_limites(). */
export async function carregarLimite(supabase: SupabaseClient, item: string): Promise<{ usado: number; limite: number }> {
  const { data } = await supabase.rpc("meus_limites");
  const linha = (data as { item: string; usado: number; limite: number }[] | null)?.find((l) => l.item === item);
  return { usado: linha?.usado ?? 0, limite: linha?.limite ?? 0 };
}

/** Cancelamentos do ciclo e a franquia de cancelamentos livres, pela função meus_cancelamentos(). */
export async function carregarCancelamentos(supabase: SupabaseClient): Promise<{ usados: number; livres: number }> {
  const { data } = await supabase.rpc("meus_cancelamentos");
  const linha = (data as { usados: number; livres: number }[] | null)?.[0];
  return { usados: linha?.usados ?? 0, livres: linha?.livres ?? 0 };
}
