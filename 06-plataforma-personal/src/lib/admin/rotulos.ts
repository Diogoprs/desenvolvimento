// Rótulos do painel gerencial (telas e planilhas falam a mesma língua).

export const ROTULO_SITUACAO: Record<string, string> = {
  em_analise: "Em análise", ativo: "Ativo", desativado: "Desativado", encerrado: "Encerrado",
};

export const ROTULO_CREF: Record<string, string> = {
  nao_enviado: "CREF não enviado", em_analise: "CREF em análise", verificado: "CREF verificado", recusado: "CREF recusado",
};

/** Tipo da cobrança: mensalidade da assinatura recorrente, taxa de troca ou mês avulso (renovação manual). */
export function rotuloTipoCobranca(tipo: string): string {
  if (tipo === "troca") return "Taxa de descida";
  if (tipo === "renovacao") return "Mês avulso";
  return "Mensalidade";
}

export const ROTULO_COBRANCA: Record<string, string> = {
  PAGA: "Paga", PENDENTE: "Pendente", VENCIDA: "Vencida", CANCELADA: "Cancelada", PAGA_FORA_DO_CICLO: "Paga fora do ciclo",
};

/** Mesma regra da leitura pública (migração 0033): só o cadastro ativo fica no ar. */
export function noAr(r: { publicado: boolean; situacao_cadastro: string; despublicado_admin: boolean }): boolean {
  return r.publicado && r.situacao_cadastro === "ativo" && !r.despublicado_admin;
}

/** "mes_gratis" vira "Mês grátis"; um id de plano vira o nome dele. */
export function rotuloFaixa(faixa: string, nomePlano: (id: string) => string): string {
  return faixa === "mes_gratis" ? "Mês grátis" : nomePlano(faixa);
}

/** Dia (AAAA-MM-DD) em São Paulo de um instante. */
export function dataSP(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

/** dd/mm/aaaa de uma data AAAA-MM-DD. */
export function dma(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

