// Situação do plano para a faixa do painel. Usa as mesmas regras de ciclo.ts
// que a tela /painel/plano: mês livre até somarUmMes(cadastro), plano pago até valido_ate.
import { type AssinaturaResumo, diasEntre, emPeriodoExperiencia, emRegularizacao, fimRegularizar, somarUmMes, ultimoDiaExperiencia } from "./ciclo";

/** Dias finais em que a faixa fica em cor de aviso. */
export const DIAS_AVISO = 5;

export type SituacaoPlano =
  | { tipo: "experiencia"; ate: string; faltam: number; aviso: boolean }
  | { tipo: "pago"; planoId: string; ate: string; faltam: number; aviso: boolean }
  /** Venceu sem pagamento e está nos 3 dias para regularizar: o plano continua valendo até `ate`. */
  | { tipo: "regularizar"; planoId: string; venceu: string; ate: string; faltam: number }
  | { tipo: "gratis" }
  | { tipo: "vencido" };

/** Dia (AAAA-MM-DD) em São Paulo de um instante. */
export function dataEmSP(instante: Date | string = new Date()): string {
  return new Date(instante).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

/**
 * `faltam` conta o dia de hoje e o último dia (no último dia, falta 1).
 * `renovacaoAutomatica`: há assinatura recorrente no Asaas (asaas_subscription_id).
 */
export function situacaoDoPlano(
  assinatura: AssinaturaResumo | null,
  cadastroISO: string,
  hojeISO: string,
  opc?: { renovacaoAutomatica?: boolean },
): SituacaoPlano {
  if (emPeriodoExperiencia(cadastroISO, hojeISO)) {
    const faltam = diasEntre(hojeISO, somarUmMes(cadastroISO));
    // Quem já assinou não perde os limites no fim do
    // mês livre: a faixa segue com o texto do mês livre, sem o tom de aviso.
    const assinou = !!opc?.renovacaoAutomatica || (!!assinatura?.valido_ate && assinatura.valido_ate >= hojeISO);
    return { tipo: "experiencia", ate: ultimoDiaExperiencia(cadastroISO), faltam, aviso: faltam <= DIAS_AVISO && !assinou };
  }
  const ate = assinatura?.valido_ate ?? null;
  if (assinatura && ate && ate >= hojeISO) {
    const faltam = diasEntre(hojeISO, ate) + 1;
    return { tipo: "pago", planoId: assinatura.plano_id, ate, faltam, aviso: faltam <= DIAS_AVISO };
  }
  if (assinatura && ate && emRegularizacao(ate, hojeISO)) {
    const fim = fimRegularizar(ate);
    return { tipo: "regularizar", planoId: assinatura.plano_id, venceu: ate, ate: fim, faltam: diasEntre(hojeISO, fim) + 1 };
  }
  if (ate) return { tipo: "vencido" };
  return { tipo: "gratis" };
}

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Textos exatos da spec 6.12. */
export function textoFaixa(s: SituacaoPlano, n: { nomeDe: (id: string) => string; limiteGratis: number }): string {
  switch (s.tipo) {
    case "experiencia": {
      const resto = s.faltam === 1 ? "falta 1 dia" : `faltam ${s.faltam} dias`;
      return `Mês grátis com limites do ${n.nomeDe("plano3")}: ${resto} (até ${dm(s.ate)})`;
    }
    case "pago":
      return `${n.nomeDe(s.planoId)} até ${dm(s.ate)}`;
    case "regularizar":
      return `Seu plano venceu em ${dm(s.venceu)}: regularize até ${dm(s.ate)} para não perder os limites`;
    case "gratis":
      return `Plano Grátis: até ${n.limiteGratis} de cada item`;
    case "vencido":
      return "Seu plano venceu: itens acima do limite estão ocultos";
  }
}
