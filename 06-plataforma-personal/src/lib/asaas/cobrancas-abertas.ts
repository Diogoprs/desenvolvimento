import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Ao cancelar a assinatura, o Asaas apaga as faturas de mensalidade em aberto. A cópia local passa a CANCELADA.
 * A taxa de troca (tipo "troca") NÃO é apagada pelo Asaas e pode ser paga depois: continua como está.
 * Melhor esforço: devolve false se o banco falhar.
 */
export async function cancelarMensalidadesAbertas(db: SupabaseClient, personalId: string): Promise<boolean> {
  const { error } = await db
    .from("cobrancas")
    .update({ status: "CANCELADA" })
    .eq("personal_id", personalId)
    .eq("tipo", "assinatura")
    .in("status", ["PENDENTE", "VENCIDA"]);
  return !error;
}

const ABERTAS = ["PENDENTE", "VENCIDA"];

/** Taxas de troca de plano em aberto (PENDENTE/VENCIDA); com `ciclo`, só as daquele ciclo (ciclo_valido_ate). */
export async function trocasAbertas(db: SupabaseClient, personalId: string, ciclo?: string): Promise<string[]> {
  let q = db.from("cobrancas").select("id").eq("personal_id", personalId).eq("tipo", "troca").in("status", ABERTAS);
  if (ciclo) q = q.eq("ciclo_valido_ate", ciclo);
  const { data, error } = await q;
  if (error) throw new Error("Falha ao ler as taxas de troca.");
  return (data ?? []).map((c) => c.id as string);
}

/** Marca a cobrança como CANCELADA só se ainda estiver em aberto: nunca sobrescreve PAGA, PAGA_FORA_DO_CICLO nem CANCELADA. */
export async function marcarCobrancaCancelada(db: SupabaseClient, personalId: string, id: string): Promise<void> {
  const { error } = await db
    .from("cobrancas")
    .update({ status: "CANCELADA" })
    .eq("id", id)
    .eq("personal_id", personalId)
    .in("status", ABERTAS);
  if (error) throw new Error("Falha ao cancelar a cobrança.");
}
