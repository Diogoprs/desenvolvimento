// Decisão da troca de plano e o texto mostrado antes de confirmar (spec 6.18, que substitui a taxa
// proporcional e a taxa mínima de 6.10):
// * subir de plano não tem taxa: o plano novo vale na hora e o preço novo vem na próxima cobrança;
// * descer de plano tem uma taxa fixa de R$ 10,00: depois de paga, o plano menor vale no próximo ciclo.
import { diaSeguinte } from "@/lib/planos/renovacao";

/** Taxa de descida de plano (R$). */
export const TAXA_DESCIDA = 10;

export type DecisaoTroca = { tipo: "subida" } | { tipo: "descida"; taxa: number };

/** Mais barato é descida (com taxa); mais caro, ou mesmo preço, é subida (sem taxa, na hora). */
export function decidirTroca(e: { precoAtual: number; precoNovo: number }): DecisaoTroca {
  if (Math.round(e.precoNovo * 100) < Math.round(e.precoAtual * 100)) return { tipo: "descida", taxa: TAXA_DESCIDA };
  return { tipo: "subida" };
}

export const brl = (n: number) => `R$ ${n.toFixed(2).replace(".", ",")}`;
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Texto antes de confirmar. `limiteNovo`: quantos itens de cada tipo ficam visíveis depois da descida. */
export function textoPreviaTroca(d: DecisaoTroca, precoNovo: number, validoAte: string, limiteNovo?: number): string {
  if (d.tipo === "subida") {
    return `Sem taxa: o plano novo vale na hora. A partir da próxima cobrança, você paga ${brl(precoNovo)} por mês.`;
  }
  const itens = limiteNovo
    ? ` Depois disso, ficam visíveis os ${limiteNovo} itens mais antigos de cada tipo; os demais ficam bloqueados, sem apagar nada.`
    : " Depois disso, os itens acima do limite do plano menor ficam bloqueados (os mais antigos continuam visíveis), sem apagar nada.";
  return (
    `Taxa de descida: ${brl(d.taxa)}. Depois de paga, você segue no plano atual até ${dm(validoAte)} e passa para este plano a partir de ` +
    `${dm(diaSeguinte(validoAte))}, por ${brl(precoNovo)} por mês.${itens}`
  );
}
