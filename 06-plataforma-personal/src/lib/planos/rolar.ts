import "server-only";
import { criarClienteAdmin } from "@/lib/supabase/admin";

/**
 * Grava a troca de plano já paga que venceu (assinaturas.plano_proximo_desde <= hoje; migração 0045).
 * Chamada antes de ler a assinatura (painel, tela do plano, ações, telas do admin). Sem personalId,
 * aplica para todos (telas do admin). Melhor esforço: o limite (limite_atual) já lê a troca na hora.
 */
export async function rolarPlanosAgendados(personalId?: string): Promise<void> {
  const { error } = await criarClienteAdmin().rpc("rolar_planos_agendados", { p_personal: personalId ?? null });
  if (error) console.warn("planos: falha ao aplicar a troca agendada");
}
