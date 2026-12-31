// Teto da aula avulsa. O banco confere o mesmo (gatilho
// aulas_conferir_avulsa, 0061): duração de 15 a 300 minutos e início até hoje (São Paulo) + 366 dias,
// o mesmo teto das séries. As séries continuam com as regras delas.
import { somarDias } from "./tempo";

export const DURACAO_MIN_AVULSA = 15;
export const DURACAO_MAX_AVULSA = 300;
export const DIAS_A_FRENTE_AVULSA = 366;

export const MSG_AULA_DURACAO = "A aula avulsa dura de 15 minutos a 5 horas.";
export const MSG_AULA_LONGE = "A aula pode ser marcada até 1 ano à frente.";

/** Último dia (AAAA-MM-DD) em que dá para marcar uma aula avulsa. */
export function dataMaximaAulaAvulsa(hoje: string): string {
  return somarDias(hoje, DIAS_A_FRENTE_AVULSA);
}

/** Mensagem do primeiro problema, ou null se a aula avulsa cabe nos limites. */
export function conferirAulaAvulsa(a: { data: string; duracaoMin: number }, hoje: string): string | null {
  if (!(a.duracaoMin >= DURACAO_MIN_AVULSA && a.duracaoMin <= DURACAO_MAX_AVULSA)) return MSG_AULA_DURACAO;
  if (a.data > dataMaximaAulaAvulsa(hoje)) return MSG_AULA_LONGE;
  return null;
}

/** Duração sugerida (padrão do perfil, ?dur=, tipo de treino) trazida para 15–300, para o formulário já abrir válido. */
export function ajustarDuracaoAvulsa(min: number): number {
  return Math.min(DURACAO_MAX_AVULSA, Math.max(DURACAO_MIN_AVULSA, min));
}
