// Renovação manual: um mês pago de cada vez, por cobrança avulsa. Datas AAAA-MM-DD.
import { fimRegularizar, lerData, somarUmMes } from "./ciclo";

/**
 * Novo valido_ate depois de pagar 1 mês avulso.
 * - Plano ainda válido no dia do pagamento (valido_ate >= pagoEm), ou pago nos 3 dias para regularizar
 *  : soma a partir do valido_ate atual, sem perder nem ganhar dias.
 * - Plano vencido há mais de 3 dias (ou nunca pago): o ciclo conta a partir do dia do pagamento.
 * - Nunca antes do vencimento da cobrança: a primeira cobrança feita no mês livre vence no dia em que o
 *   mês livre acaba, e o ciclo pago começa aí mesmo se ela for paga antes.
 */
export function validoAteAposRenovacaoAvulsa(d: { validoAte: string | null; pagoEm: string; vencimento: string }): string {
  // Plano valendo (ou nos 3 dias para regularizar): emenda no período anterior. A cobrança criada nesses
  // dias vence no dia do clique, e isso não empurra o ciclo.
  if (d.validoAte && fimRegularizar(d.validoAte) >= d.pagoEm) return somarUmMes(d.validoAte);
  let base = d.pagoEm;
  if (d.vencimento > base) base = d.vencimento;
  return somarUmMes(base);
}

/** Dia seguinte (AAAA-MM-DD). */
export function diaSeguinte(dataISO: string): string {
  const [a, m, d] = lerData(dataISO);
  return new Date(Date.UTC(a, m - 1, d + 1)).toISOString().slice(0, 10);
}

export type AssinaturaParaMesAvulso = {
  plano_id: string;
  valido_ate: string | null;
  plano_proximo: string | null;
  plano_proximo_desde?: string | null;
};

export type CamposMesAvulso = {
  valido_ate: string;
  plano_id?: string;
  preco_contratado?: number;
  plano_proximo?: string | null;
  preco_proximo?: number | null;
  plano_proximo_desde?: string | null;
};

/**
 * O que muda na assinatura quando 1 mês avulso é pago (webhook).
 * - Plano vencido ou nunca pago: o plano da cobrança vale já, pelo valor pago.
 * - Plano ainda valendo e mesmo plano: só estende (o preço passa a ser o pago).
 * - Plano ainda valendo e outro plano (a descida agendada): o plano atual segue até o fim do ciclo pago;
 *   o novo fica em plano_proximo, já pago, e vale a partir do dia seguinte ao valido_ate atual
 *   (plano_proximo_desde; spec 6.10: a descida vale no próximo ciclo). Pagar outro mês antes disso mantém
 *   a mesma data de troca.
 * `cicloDasTrocas`: as taxas de troca de ciclos anteriores a esta data perdem a validade. Com o plano
 * valendo, é o ciclo em curso (a taxa dele continua valendo); senão, o ciclo novo.
 */
export function camposDoMesAvulso(
  atual: AssinaturaParaMesAvulso,
  p: { planoId: string; valor: number; pagoEm: string; vencimento: string },
): { campos: CamposMesAvulso; cicloDasTrocas: string } {
  const novo = validoAteAposRenovacaoAvulsa({ validoAte: atual.valido_ate, pagoEm: p.pagoEm, vencimento: p.vencimento });
  // Nos 3 dias para regularizar o plano continua valendo.
  const valendo = atual.valido_ate !== null && fimRegularizar(atual.valido_ate) >= p.pagoEm;
  if (!valendo) {
    return {
      campos: { valido_ate: novo, plano_id: p.planoId, preco_contratado: p.valor, plano_proximo: null, preco_proximo: null, plano_proximo_desde: null },
      cicloDasTrocas: novo,
    };
  }
  const validoAte = atual.valido_ate as string;
  if (p.planoId === atual.plano_id) {
    const campos: CamposMesAvulso = { valido_ate: novo, preco_contratado: p.valor };
    if (!atual.plano_proximo_desde) {
      // Pagou o plano atual: a descida que estava só agendada (sem pagamento) deixa de valer.
      campos.plano_proximo = null;
      campos.preco_proximo = null;
    } else if (atual.plano_proximo_desde > validoAte) {
      // Descida paga (taxa de R$ 10) agendada para o ciclo que este pagamento cobre, mas o mês foi pago no
      // plano atual: este ciclo segue no plano atual e a descida passa para o ciclo seguinte.
      campos.plano_proximo_desde = diaSeguinte(novo);
    }
    return { campos, cicloDasTrocas: validoAte };
  }
  return {
    campos: {
      valido_ate: novo,
      plano_proximo: p.planoId,
      preco_proximo: p.valor,
      plano_proximo_desde: atual.plano_proximo_desde ?? diaSeguinte(validoAte),
    },
    cicloDasTrocas: validoAte,
  };
}
