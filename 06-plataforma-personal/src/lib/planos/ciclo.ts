// Regras de ciclo mensal. Datas são strings AAAA-MM-DD, sem hora e sem fuso.

export type AssinaturaResumo = { plano_id: string; valido_ate: string | null };

function partes(dataISO: string): [number, number, number] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dataISO);
  if (!m) throw new Error(`Data inválida: ${dataISO}`);
  const a = Number(m[1]);
  const mes = Number(m[2]);
  const d = Number(m[3]);
  if (mes < 1 || mes > 12 || d < 1 || d > diasNoMes(a, mes)) {
    throw new Error(`Data inválida: ${dataISO}`);
  }
  return [a, mes, d];
}

/** Valida AAAA-MM-DD (formato e faixa) e devolve [ano, mês, dia]; lança Error se inválida. */
export function lerData(dataISO: string): [number, number, number] {
  return partes(dataISO);
}

function fmt(a: number, m: number, d: number): string {
  return `${String(a).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Quantidade de dias do mês (mes de 1 a 12). */
export function diasNoMes(ano: number, mes: number): number {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

/** Mesmo dia no mês seguinte; se não existir, o último dia do mês. */
export function somarUmMes(dataISO: string): string {
  const [a, m, d] = partes(dataISO);
  const ano = m === 12 ? a + 1 : a;
  const mes = m === 12 ? 1 : m + 1;
  return fmt(ano, mes, Math.min(d, diasNoMes(ano, mes)));
}

/** Número de dias inteiros de `deISO` até `ateISO` (negativo se `ate` for antes). */
export function diasEntre(deISO: string, ateISO: string): number {
  const [a1, m1, d1] = partes(deISO);
  const [a2, m2, d2] = partes(ateISO);
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86_400_000);
}

/**
 * Dias para regularizar depois do vencimento: sem pagamento, o plano pago continua valendo
 * do D+1 ao D+3; do D+4 em diante vale a regra do plano vencido. A SQL (limite_atual, 0056) usa o mesmo 3.
 */
export const DIAS_REGULARIZAR = 3;

/** Último dia (AAAA-MM-DD) dos dias para regularizar: valido_ate + 3. */
export function fimRegularizar(validoAteISO: string): string {
  const [a, m, d] = partes(validoAteISO);
  return new Date(Date.UTC(a, m - 1, d + DIAS_REGULARIZAR)).toISOString().slice(0, 10);
}

/** Vencido, mas ainda nos 3 dias para regularizar (valido_ate < hoje <= valido_ate + 3). */
export function emRegularizacao(validoAteISO: string | null | undefined, hojeISO: string): boolean {
  return !!validoAteISO && validoAteISO < hojeISO && hojeISO <= fimRegularizar(validoAteISO);
}

/** Plano em vigor pela assinatura: vale até o dia do vencimento, inclusive, e mais os 3 dias para regularizar. */
export function planoEmVigor(assinatura: AssinaturaResumo | null, hojeISO: string): string {
  if (assinatura && assinatura.valido_ate !== null && fimRegularizar(assinatura.valido_ate) >= hojeISO) {
    return assinatura.plano_id;
  }
  return "gratis";
}

/** Primeiro mês livre: do cadastro até o dia anterior a somarUmMes(cadastro). */
export function emPeriodoExperiencia(cadastroISO: string, hojeISO: string): boolean {
  return hojeISO < somarUmMes(cadastroISO);
}

/** Último dia livre da experiência: o dia anterior a somarUmMes(cadastro). Para textos "até DD/MM". */
export function ultimoDiaExperiencia(cadastroISO: string): string {
  const [a, m, d] = partes(somarUmMes(cadastroISO));
  if (d > 1) return fmt(a, m, d - 1);
  return m === 1 ? fmt(a - 1, 12, 31) : fmt(a, m - 1, diasNoMes(a, m - 1));
}

/**
 * Plano efetivo. Na experiência vale o maior limite entre a assinatura e o plano3;
 * como o plano3 é o topo, é sempre 'plano3' (pagar nunca reduz os limites do mês livre).
 * Depois: assinatura vigente, senão grátis. A SQL `limite_atual` deve usar a mesma regra.
 */
export function planoEfetivo(
  assinatura: AssinaturaResumo | null,
  cadastroISO: string,
  hojeISO: string,
): string {
  if (emPeriodoExperiencia(cadastroISO, hojeISO)) return "plano3";
  return planoEmVigor(assinatura, hojeISO);
}
