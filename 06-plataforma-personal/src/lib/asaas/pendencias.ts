// Pendências no Asaas (migração 0054): uma ação no Asaas que falhou e precisa ser refeita (cancelar a
// assinatura de uma conta encerrada, cancelar uma cobrança órfã, voltar o valor da assinatura ao desfazer
// uma troca) ou conferida pelo admin (pagamento de conta já apagada, para devolver).
// A rotina diária do expurgo refaz as três primeiras (reprocessarPendencias); o admin vê todas em
// /admin/assinaturas. Dependências injetáveis para o teste; as reais ficam em pendencias-servidor.ts.
import { codigoFalhaEstorno } from "./arrependimento";

export type TipoPendencia =
  | "cancelar_assinatura"
  | "cancelar_cobranca"
  | "valor_assinatura"
  | "estornar_pagamento"
  | "estorno_no_asaas"
  | "contestacao"
  | "assinatura_apagada"
  | "evento_com_erro";

/**
 * Pendências que a rotina diária não refaz: o admin resolve pelo painel do Asaas e marca como resolvida.
 * estorno_no_asaas, contestacao e assinatura_apagada vêm do webhook e são só para conferir.
 * evento_com_erro: evento do webhook que nova tentativa não resolve (o webhook respondeu 200).
 */
export const PENDENCIAS_SO_DO_ADMIN: readonly TipoPendencia[] = [
  "estornar_pagamento",
  "estorno_no_asaas",
  "contestacao",
  "assinatura_apagada",
  "evento_com_erro",
];

export type NovaPendencia = {
  tipo: TipoPendencia;
  /** Id no Asaas: assinatura (cancelar_assinatura, valor_assinatura) ou cobrança (os outros dois). */
  asaasId: string;
  personalId: string | null;
  valor?: number | null;
  /** Só um código técnico (nunca o texto do Asaas, que pode ter dados pessoais). */
  erro: string;
};

export type PendenciaAberta = {
  id: number;
  tipo: TipoPendencia;
  asaas_id: string;
  personal_id: string | null;
  valor: number | null;
};

/** Código técnico de uma falha do Asaas, para a pendência. */
export const codigoFalhaAsaas = codigoFalhaEstorno;

export const ROTULO_PENDENCIA: Record<TipoPendencia, string> = {
  cancelar_assinatura: "Cancelar a assinatura no Asaas",
  cancelar_cobranca: "Cancelar a cobrança no Asaas",
  valor_assinatura: "Voltar o valor da assinatura no Asaas",
  estornar_pagamento: "Devolver o pagamento pelo Asaas",
  estorno_no_asaas: "Conferir: pagamento estornado direto no Asaas (o plano não mudou)",
  contestacao: "Conferir: contestação (chargeback) do pagamento no cartão",
  assinatura_apagada: "Conferir: assinatura apagada no Asaas com a renovação automática ligada",
  evento_com_erro: "Conferir: aviso do Asaas que não pôde ser processado (veja o pagamento no Asaas)",
};

export type DepsPendencias = {
  /** Contas encerradas que ainda têm assinatura no Asaas (o cancelamento no encerramento falhou). */
  assinaturasDeContasEncerradas(): Promise<{ personal_id: string; asaas_subscription_id: string }[]>;
  listarPendencias(): Promise<PendenciaAberta[]>;
  /** Cria a pendência ou soma uma tentativa à que já está aberta. */
  registrarPendencia(p: NovaPendencia): Promise<void>;
  /** Marca como resolvida. `resolucao`: feita (refeita no Asaas) ou cobranca_paga (m1). */
  resolverPendencia(id: number, resolucao?: "feita" | "cobranca_paga"): Promise<void>;
  /**
   * A cobrança local já foi paga (PAGA, PAGA_FORA_DO_CICLO ou estornada)? Aí não há o que cancelar: o Asaas
   * recusa cancelar um pagamento recebido. O pagamento fica em "Pago fora do ciclo" para o admin devolver.
   */
  cobrancaJaPaga(id: string): Promise<boolean>;
  cancelarAssinaturaAsaas(id: string): Promise<void>;
  cancelarCobrancaAsaas(id: string): Promise<void>;
  atualizarValorAssinaturaAsaas(id: string, valor: number): Promise<void>;
  /** Assinatura cancelada no Asaas: tira o id da cópia local (só se ainda for o mesmo) e fecha as mensalidades em aberto. */
  limparAssinaturaCancelada(personalId: string, sub: string): Promise<void>;
  /** Cobrança cancelada no Asaas: a cópia local, se existir e estiver em aberto, vira CANCELADA. */
  marcarCobrancaCancelada(id: string): Promise<void>;
  /**
   * Valor que a assinatura deve cobrar agora (a descida agendada, senão o preço contratado), ou null se
   * ela não é mais a assinatura da conta (cancelada ou trocada): aí não há o que corrigir.
   */
  valorEsperado(personalId: string, sub: string): Promise<number | null>;
  /** Só ids e códigos. */
  registrar(mensagem: string): void;
};

/**
 * Refaz as pendências abertas e cancela as assinaturas de contas encerradas que ficaram vivas no Asaas.
 * Deu certo: a pendência é resolvida. Falhou de novo: soma uma tentativa (com o código da falha) e conta
 * em `falhas`. `estornar_pagamento` não é refeita: o admin devolve pelo painel do Asaas e o webhook
 * (PAYMENT_REFUNDED) resolve.
 */
export async function reprocessarPendencias(d: DepsPendencias): Promise<{ resolvidas: number; falhas: number }> {
  let resolvidas = 0;
  let falhas = 0;

  let abertas: PendenciaAberta[] = [];
  try {
    abertas = await d.listarPendencias();
  } catch {
    falhas++;
    d.registrar("pendências do Asaas: falha ao listar");
  }
  // Conta encerrada com assinatura viva e sem pendência: entra na lista (sem id; vira pendência se falhar).
  const itens: (Omit<PendenciaAberta, "id"> & { id: number | null })[] = [...abertas];
  try {
    for (const a of await d.assinaturasDeContasEncerradas()) {
      if (!abertas.some((p) => p.tipo === "cancelar_assinatura" && p.asaas_id === a.asaas_subscription_id)) {
        itens.push({ id: null, tipo: "cancelar_assinatura", asaas_id: a.asaas_subscription_id, personal_id: a.personal_id, valor: null });
      }
    }
  } catch {
    falhas++;
    d.registrar("pendências do Asaas: falha ao listar as contas encerradas com assinatura");
  }

  for (const p of itens) {
    if (PENDENCIAS_SO_DO_ADMIN.includes(p.tipo)) continue;
    // m1: cobrança que seria cancelada, mas foi paga depois. Nunca daria certo no Asaas: resolve e segue.
    if (p.tipo === "cancelar_cobranca" && p.id !== null && (await d.cobrancaJaPaga(p.asaas_id).catch(() => false))) {
      try {
        await d.resolverPendencia(p.id, "cobranca_paga");
        d.registrar(`pendências do Asaas: cobrança ${p.asaas_id} já paga; pendência resolvida (ver Pago fora do ciclo)`);
        resolvidas++;
      } catch {
        falhas++;
        d.registrar(`pendências do Asaas: falha ao resolver a pendência da cobrança paga ${p.asaas_id}`);
      }
      continue;
    }
    try {
      if (p.tipo === "cancelar_assinatura") {
        await d.cancelarAssinaturaAsaas(p.asaas_id);
        if (p.personal_id) await d.limparAssinaturaCancelada(p.personal_id, p.asaas_id);
      } else if (p.tipo === "cancelar_cobranca") {
        await d.cancelarCobrancaAsaas(p.asaas_id);
        await d.marcarCobrancaCancelada(p.asaas_id);
      } else {
        const valor = p.personal_id ? await d.valorEsperado(p.personal_id, p.asaas_id) : null;
        if (valor !== null) await d.atualizarValorAssinaturaAsaas(p.asaas_id, valor);
      }
    } catch (e) {
      falhas++;
      d.registrar(`pendências do Asaas: ${p.tipo} ${p.asaas_id} falhou de novo`);
      await d
        .registrarPendencia({ tipo: p.tipo, asaasId: p.asaas_id, personalId: p.personal_id, valor: p.valor, erro: codigoFalhaAsaas(e) })
        .catch(() => d.registrar(`pendências do Asaas: falha ao registrar a tentativa de ${p.asaas_id}`));
      continue;
    }
    if (p.id !== null) {
      try {
        await d.resolverPendencia(p.id, "feita");
      } catch {
        falhas++;
        d.registrar(`pendências do Asaas: ${p.asaas_id} feito no Asaas, mas a pendência não foi marcada como resolvida`);
        continue;
      }
    }
    resolvidas++;
  }
  return { resolvidas, falhas };
}
