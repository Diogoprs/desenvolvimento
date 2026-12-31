import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { carregarPerfil } from "./carregar";
import { faltandoParaPublicar } from "./completo";
import { agendaBloqueada, emAnalise } from "./situacao";

export type BloqueioAgenda = { situacao: "em_analise" | "desativado"; faltando: string[]; motivo: string | null };

/**
 * Agenda bloqueada: em análise ou desativado, o personal não
 * usa a Agenda até o administrador aprovar. Devolve a situação e o que falta no perfil, ou null se a
 * agenda está liberada. O banco recusa as escritas do mesmo jeito (migração 0033); aqui é só a tela.
 */
export async function bloqueioAgenda(supabase: SupabaseClient, id: string): Promise<BloqueioAgenda | null> {
  const dados = await carregarPerfil(supabase, id);
  if (!dados || !agendaBloqueada(dados.perfil)) return null;
  return {
    situacao: emAnalise(dados.perfil) ? "em_analise" : "desativado",
    faltando: faltandoParaPublicar(dados.perfil, dados.qtdTipos),
    motivo: dados.perfil.situacao_motivo,
  };
}
