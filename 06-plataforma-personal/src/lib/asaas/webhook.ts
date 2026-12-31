// Regras do webhook do Asaas, isoladas do banco e do Asaas (as dependências são injetadas).
import { fimRegularizar, somarUmMes } from "@/lib/planos/ciclo";
import { camposDoMesAvulso, diaSeguinte } from "@/lib/planos/renovacao";
import { ErroAsaas } from "./cliente";
import { codigoFalhaAsaas, type NovaPendencia } from "./pendencias";

export type PagamentoAsaas = {
  id: string;
  subscription?: string | null;
  externalReference?: string | null;
  value: number;
  dueDate: string;
  paymentDate?: string | null;
  clientPaymentDate?: string | null;
  status: string;
};
/** Eventos de cobrança trazem payment; SUBSCRIPTION_DELETED traz subscription. */
export type EventoAsaas = { id: string; event: string; payment?: PagamentoAsaas; subscription?: { id: string } | null };

export type AssinaturaLida = {
  plano_id: string;
  valido_ate: string | null;
  plano_proximo: string | null;
  /** plano_proximo já pago (renovação manual antecipada), valendo a partir desta data. */
  plano_proximo_desde?: string | null;
  preco_proximo?: number | null;
  preco_contratado?: number;
  asaas_subscription_id?: string | null;
  /** Início do prazo de arrependimento de 7 dias (16e). */
  arrependimento_desde?: string | null;
  troca_arrependimento_desde?: string | null;
  troca_plano_anterior?: string | null;
  troca_preco_anterior?: number | null;
  troca_cobranca?: string | null;
};

export type CamposAssinatura = {
  plano_id?: string;
  valido_ate?: string | null;
  plano_proximo?: string | null;
  plano_proximo_desde?: string | null;
  preco_proximo?: number | null;
  preco_contratado?: number;
  fatura_pendente_url?: string | null;
  asaas_subscription_id?: string | null;
  arrependimento_desde?: string | null;
  /** Prazo para desistir só da troca paga (0048) e o plano/preço de antes dela. */
  troca_arrependimento_desde?: string | null;
  troca_plano_anterior?: string | null;
  troca_preco_anterior?: number | null;
  troca_cobranca?: string | null;
};

/** Pagamento que contrata: abre o prazo de arrependimento e esquece a troca anterior. */
function camposContratacao(pagoEm: string): CamposAssinatura {
  return {
    arrependimento_desde: pagoEm,
    troca_arrependimento_desde: null,
    troca_plano_anterior: null,
    troca_preco_anterior: null,
    troca_cobranca: null,
  };
}

export type TipoCobranca = "assinatura" | "troca" | "renovacao";

export type CobrancaSalva = {
  id: string;
  personal_id: string;
  tipo: TipoCobranca;
  plano_id: string;
  valor: number;
  vencimento: string;
  status: string;
  pago_em: string | null;
  /** Presente só quando o pagamento acabou de mudar a assinatura (idempotência por pagamento). */
  aplicada_em?: string;
};

export type DepsWebhook = {
  jaProcessado(id: string): Promise<boolean>;
  registrar(id: string, tipo: string, payload: unknown): Promise<void>;
  lerAssinatura(personalId: string): Promise<AssinaturaLida | null>;
  salvarAssinatura(personalId: string, dados: CamposAssinatura): Promise<void>;
  /** `ciclo_valido_ate`: para a taxa de troca, o valido_ate da assinatura quando ela foi criada. */
  lerCobranca(id: string): Promise<{
    status: string;
    aplicada: boolean;
    ciclo_valido_ate?: string | null;
    /** Estorno parcial (0049): já devolvido e pendente com o admin. */
    valor_estornado?: number;
    estorno_parcial_pendente?: number | null;
  } | null>;
  salvarCobranca(c: CobrancaSalva): Promise<void>;
  /** O personal ainda existe (linha em personais)? Erro de banco lança (a rota responde 500). */
  personalExiste(personalId: string): Promise<boolean>;
  /** A conta foi encerrada pelo personal (contas.encerrada_em)? Erro de banco lança (a rota responde 500). */
  contaEncerrada(personalId: string): Promise<boolean>;
  /** Ids das cobranças `troca` em aberto (PENDENTE/VENCIDA) de ciclos anteriores a `cicloNovo`. */
  trocasEmAberto(personalId: string, cicloNovo: string): Promise<string[]>;
  /** Marca a cobrança como CANCELADA (só se ainda estiver em aberto). */
  marcarCobrancaCancelada(id: string): Promise<void>;
  /** Marca a cobrança como ESTORNADA (evento PAYMENT_REFUNDED), com a data do estorno. */
  marcarCobrancaEstornada(id: string): Promise<void>;
  /** Estorno parcial pendente feito pelo admin no Asaas: soma o pendente a valor_estornado e limpa a falha. */
  resolverEstornoParcial(id: string): Promise<void>;
  /** Asaas: cancela uma cobrança avulsa. */
  cancelarCobrancaAsaas(paymentId: string): Promise<void>;
  /** Asaas: cancela uma assinatura. */
  cancelarAssinaturaAsaas(subId: string): Promise<void>;
  /** Log sem dados pessoais (só ids técnicos do Asaas). */
  avisar(mensagem: string): void;
  precoDoPlano(planoId: string): Promise<number>;
  /** Asaas: muda o valor da assinatura (com updatePendingPayments). */
  atualizarValorAssinatura(subId: string, valor: number): Promise<void>;
  hojeISO(): string;
  agoraISO(): string;
  /** Ação no Asaas que falhou ou pagamento para devolver (0054): o admin vê em /admin/assinaturas. Lança em falha. */
  registrarPendencia(p: NovaPendencia): Promise<void>;
  /** Pagamento estornado no Asaas: resolve a pendência estornar_pagamento dele, se houver. */
  resolverPendenciaDoPagamento(paymentId: string): Promise<void>;
  /**
   * Pagamento recebido de uma cobrança que estava para ser cancelada (pendência cancelar_cobranca, m1): o
   * Asaas nunca cancelaria um pagamento recebido, então a pendência é resolvida (resolucao cobranca_paga).
   */
  resolverCancelamentoDaCobrancaPaga(paymentId: string): Promise<void>;
  /** Conta cuja assinatura local ainda é esta (renovação automática ligada), ou null. Erro de banco lança. */
  assinaturaDaSubscription(subId: string): Promise<{ personalId: string; encerrada: boolean } | null>;
};

/**
 * Pagamento de um personal sem linha em assinaturas. Nova tentativa não cria a linha: a rota responde 200
 * com a pendência evento_com_erro para o admin.
 */
export class ErroAssinaturaAusente extends Error {
  constructor() {
    super("ASSINATURA_AUSENTE");
    this.name = "ErroAssinaturaAusente";
  }
}

/** Dado do evento que nunca vai ser aceito (ex.: valor ausente). `message` é só um código técnico. */
export class ErroEventoInvalido extends Error {
  constructor(codigo: string) {
    super(codigo);
    this.name = "ErroEventoInvalido";
  }
}

/** Classes de erro do Postgres que nova tentativa não resolve: dado inválido (22), restrição (23), exceção de validação (P0). */
const BANCO_PERMANENTE = /^(22|23|P0)[0-9A-Z]{3}$/;
/**
 * Restrição que pode vir de duas entregas do mesmo evento ao mesmo tempo (único e exclusão): passageira,
 * a nova tentativa acha a linha já gravada. Na dúvida, 500 (revisão da Task H2, M2).
 */
const BANCO_CORRIDA = new Set(["23505", "23P01"]);
/** Status do Asaas que nova tentativa resolve: chave/permissão (corrige a configuração), tempo esgotado e limite. */
const ASAAS_PASSAGEIRO = new Set([401, 403, 408, 429]);

/**
 * Código da falha quando nova tentativa não resolve; null quando é passageira (banco fora do ar, tempo
 * esgotado, rede, 5xx do Asaas, erro desconhecido). Na dúvida, passageira: o Asaas tenta de novo.
 */
export function codigoFalhaPermanente(e: unknown): string | null {
  if (e instanceof ErroEventoInvalido || e instanceof ErroAssinaturaAusente) return e.message;
  if (e instanceof ErroAsaas) return e.status >= 400 && e.status < 500 && !ASAAS_PASSAGEIRO.has(e.status) ? e.message : null;
  const codigo = e && typeof e === "object" && "code" in e ? (e as { code: unknown }).code : undefined;
  return typeof codigo === "string" && BANCO_PERMANENTE.test(codigo) && !BANCO_CORRIDA.has(codigo) ? `BANCO_${codigo}` : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Status HTTP da resposta ao Asaas. O Asaas pausa a fila do webhook
 * depois de falhas seguidas, o que pararia os eventos de todos os personais. Então:
 * - processou: 200;
 * - falha passageira: 500, e o Asaas tenta de novo;
 * - falha que nova tentativa não resolve: registra a pendência evento_com_erro (o admin confere em
 *   /admin/assinaturas) e responde 200. O evento não fica marcado como processado: se o admin corrigir e
 *   reenviar pelo painel do Asaas, ele roda de novo. Se nem a pendência gravar, 500 (nada se perde).
 * O log leva só ids técnicos e códigos.
 */
export async function responderEventoAsaas(
  evento: EventoAsaas,
  deps: DepsWebhook,
  processar: (e: EventoAsaas, d: DepsWebhook) => Promise<unknown> = processarEventoAsaas,
): Promise<200 | 500> {
  try {
    await processar(evento, deps);
    return 200;
  } catch (e) {
    const codigo = codigoFalhaPermanente(e);
    if (!codigo) {
      deps.avisar(`asaas webhook: falha passageira no evento ${evento?.id}; o Asaas tenta de novo`);
      return 500;
    }
    const p = evento?.payment;
    const ref = lerReferencia(p?.externalReference);
    const valor = typeof p?.value === "number" && Number.isFinite(p.value) && p.value >= 0 ? p.value : null;
    try {
      await deps.registrarPendencia({
        tipo: "evento_com_erro",
        asaasId: String(p?.id || evento?.subscription?.id || evento?.id).slice(0, 100),
        personalId: ref && UUID.test(ref.personalId) ? ref.personalId : null,
        valor,
        erro: codigo,
      });
    } catch {
      deps.avisar(`asaas webhook: evento ${evento?.id} não processado (${codigo}) e a pendência não gravou; o Asaas tenta de novo`);
      return 500;
    }
    deps.avisar(`asaas webhook: evento ${evento?.id} (${evento?.event}) não processado: ${codigo}; pendência para o admin`);
    return 200;
  }
}

const PAGAS = new Set(["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"]);
/** Status do Asaas de uma cobrança que segue recebida (estorno parcial não muda o status para REFUNDED). */
const AINDA_RECEBIDA = new Set(["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"]);
const mesmoValor = (a: number, b: number) => Math.abs(a - b) < 0.005;

/**
 * `assinatura:` (mensalidade da assinatura recorrente), `troca:` (taxa de troca de plano) ou
 * `renovacao:` (1 mês avulso da renovação manual), seguidos de `<personal_id>:<plano_id>`; senão null.
 */
export function lerReferencia(ref?: string | null): { tipo: TipoCobranca; personalId: string; planoId: string } | null {
  const m = /^(assinatura|troca|renovacao):([A-Za-z0-9-]{1,64}):([a-z0-9_]+)$/.exec(ref ?? "");
  return m ? { tipo: m[1] as TipoCobranca, personalId: m[2], planoId: m[3] } : null;
}

const dataOk = (s?: string | null) => !!s && /^\d{4}-\d{2}-\d{2}/.test(s);

export const STATUS_PAGA_FORA_DO_CICLO = "PAGA_FORA_DO_CICLO";
export const STATUS_ESTORNADA = "ESTORNADA";
export const STATUS_ESTORNO_FALHOU = "ESTORNO_FALHOU";
/** Estorno pedido (arrependimento) ou feito: nenhum evento de pagamento desfaz. Só PAYMENT_REFUNDED muda para ESTORNADA. */
const ESTORNOS = new Set([STATUS_ESTORNADA, STATUS_ESTORNO_FALHOU]);
/** Status de uma cobrança já paga: um estorno total vindo do Asaas a leva para ESTORNADA. */
const JA_PAGAS = new Set(["PAGA", STATUS_PAGA_FORA_DO_CICLO, STATUS_ESTORNO_FALHOU]);
/** Contestação (chargeback) de pagamento no cartão: nada muda sozinho; o admin confere. */
const CONTESTACOES = new Set(["PAYMENT_CHARGEBACK_REQUESTED", "PAYMENT_CHARGEBACK_DISPUTE", "PAYMENT_AWAITING_CHARGEBACK_REVERSAL"]);
/** Status que um OVERDUE atrasado não pode sobrescrever. */
const FINAIS = new Set(["PAGA", STATUS_PAGA_FORA_DO_CICLO, "CANCELADA", ...ESTORNOS]);

export async function processarEventoAsaas(
  evento: EventoAsaas,
  deps: DepsWebhook,
): Promise<"ignorado" | "processado" | "conta_apagada" | "conta_encerrada"> {
  if (!evento?.id) return "ignorado";
  if (evento.event === "SUBSCRIPTION_DELETED" && evento.subscription?.id) {
    if (await deps.jaProcessado(evento.id)) return "ignorado";
    // Assinatura apagada no Asaas. Se ela ainda é a assinatura da conta aqui (renovação automática
    // ligada), alguém a apagou fora do sistema: o admin confere. Nada muda sozinho e o acesso não é cortado.
    // Apagada por nós (cancelar, encerrar a conta) já saiu da linha local, ou a conta está encerrada: só registra.
    const sub = evento.subscription.id;
    const dona = await deps.assinaturaDaSubscription(sub);
    if (dona && !dona.encerrada) {
      await deps.registrarPendencia({ tipo: "assinatura_apagada", asaasId: sub, personalId: dona.personalId, erro: "CONFERIR" });
      deps.avisar(`asaas webhook: assinatura ${sub} apagada no Asaas com a renovação automática ligada (conferir)`);
    }
    await deps.registrar(evento.id, evento.event, { event: evento.event, subscription: { id: sub } });
    return "processado";
  }
  if (!evento.payment) return "ignorado";
  if (await deps.jaProcessado(evento.id)) return "ignorado";

  const p = evento.payment;
  const ref = lerReferencia(p.externalReference);
  const paga = PAGAS.has(evento.event);
  const vencida = evento.event === "PAYMENT_OVERDUE";
  if (ref && (paga || vencida) && !(typeof p.value === "number" && Number.isFinite(p.value) && p.value >= 0)) {
    // Sem valor válido a cobrança nunca grava (not null/check): não adianta o Asaas tentar de novo.
    throw new ErroEventoInvalido("VALOR_INVALIDO");
  }
  if (paga) {
    // m1: melhor esforço; uma falha só fica no log (a rotina diária também resolve pela cobrança local paga).
    await deps.resolverCancelamentoDaCobrancaPaga(p.id).catch(() => deps.avisar(`asaas webhook: falha ao resolver a pendência de cancelamento de ${p.id}`));
  }

  if (evento.event === "PAYMENT_DELETED") {
    // Fatura apagada no Asaas (ex.: assinatura cancelada): a cobrança local em aberto vira CANCELADA.
    // Nunca sobrescreve PAGA (nem outro status final); repetir o evento não muda nada.
    const existente = await deps.lerCobranca(p.id);
    if (existente && !FINAIS.has(existente.status)) await deps.marcarCobrancaCancelada(p.id);
    await deps.registrar(evento.id, evento.event, { event: evento.event, payment: { id: p.id, status: p.status } });
    return "processado";
  }

  if (CONTESTACOES.has(evento.event)) {
    // Contestação (chargeback): o dinheiro está em disputa. Nunca muda o plano nem a cobrança sozinho
    //: cada evento novo fica como pendência para o admin conferir (a mesma pendência aberta só
    // soma a tentativa). Sem gravar a pendência, lança: o Asaas tenta de novo.
    await deps.registrarPendencia({ tipo: "contestacao", asaasId: p.id, personalId: ref?.personalId ?? null, valor: p.value, erro: evento.event });
    deps.avisar(`asaas webhook: contestação do pagamento ${p.id} (conferir)`);
    await deps.registrar(evento.id, evento.event, { event: evento.event, payment: { id: p.id, status: p.status } });
    return "processado";
  }

  if (evento.event === "PAYMENT_REFUNDED" || evento.event === "PAYMENT_PARTIALLY_REFUNDED") {
    // Estorno feito no Asaas (pelo arrependimento ou pelo admin no painel do Asaas): a cobrança vira
    // ESTORNADA. A assinatura não muda aqui (o arrependimento já voltou à regra sem assinatura; um estorno
    // manual do admin é decidido por ele). Repetir o evento não muda nada.
    // Estorno parcial (diferença de preço ao desistir da troca, 0049): a cobrança continua PAGA. Se havia
    // um parcial pendente (o Asaas recusou e o admin devolveu pelo painel), ele passa a valor_estornado.
    // Um PAYMENT_REFUNDED com a cobrança ainda recebida no Asaas, numa cobrança com estorno parcial, é
    // tratado como parcial (nunca marca como estornada por inteiro).
    const existente = await deps.lerCobranca(p.id);
    const comParcial = !!existente && ((existente.valor_estornado ?? 0) > 0 || (existente.estorno_parcial_pendente ?? 0) > 0);
    const parcial =
      evento.event === "PAYMENT_PARTIALLY_REFUNDED" ||
      (comParcial && existente?.status === "PAGA" && AINDA_RECEBIDA.has(p.status ?? ""));
    if (existente && parcial) {
      if ((existente.estorno_parcial_pendente ?? 0) > 0) await deps.resolverEstornoParcial(p.id);
    } else if (existente && JA_PAGAS.has(existente.status)) {
      // Estorno total de uma cobrança paga. PAGA_FORA_DO_CICLO e ESTORNO_FALHOU esperam exatamente isso
      // (o admin devolve pelo Asaas). Uma PAGA estornada fora do nosso fluxo (o arrependimento marca
      // ESTORNADA na hora) vira ESTORNADA, mas o plano não muda sozinho: o admin confere.
      // A pendência vem antes: se ela falhar, nada mudou e a nova tentativa do Asaas refaz tudo.
      if (existente.status === "PAGA") {
        await deps.registrarPendencia({ tipo: "estorno_no_asaas", asaasId: p.id, personalId: ref?.personalId ?? null, valor: p.value, erro: "CONFERIR" });
      }
      await deps.marcarCobrancaEstornada(p.id);
    } else if (existente && existente.status === "CANCELADA") {
      // Status final: não muda. Estorno de uma cobrança que estava cancelada aqui: o admin confere.
      await deps.registrarPendencia({ tipo: "estorno_no_asaas", asaasId: p.id, personalId: ref?.personalId ?? null, valor: p.value, erro: "CONFERIR" });
    } else if (existente && existente.status !== STATUS_ESTORNADA) {
      // Ainda em aberto aqui (PENDENTE/VENCIDA: o pagamento chegou e foi devolvido antes do aviso de pago).
      await deps.marcarCobrancaEstornada(p.id);
    }
    // Pagamento de conta já apagada que o admin devolveu: a pendência sai da lista.
    if (!existente && !parcial) await deps.resolverPendenciaDoPagamento(p.id);
    await deps.registrar(evento.id, evento.event, { event: evento.event, payment: { id: p.id, status: p.status } });
    return "processado";
  }

  if (ref && (paga || vencida) && dataOk(p.dueDate)) {
    // No cartão, paymentDate é o dia do crédito; o dia em que o cliente pagou vem em clientPaymentDate.
    const pagoEm = paga ? (p.clientPaymentDate ?? p.paymentDate ?? deps.hojeISO()).slice(0, 10) : null;
    const cobranca: CobrancaSalva = {
      id: p.id,
      personal_id: ref.personalId,
      tipo: ref.tipo,
      plano_id: ref.planoId,
      valor: p.value,
      vencimento: p.dueDate.slice(0, 10),
      status: paga ? "PAGA" : "VENCIDA",
      pago_em: pagoEm,
    };
    const atual = await deps.lerAssinatura(ref.personalId);
    if (!atual && !(await deps.personalExiste(ref.personalId))) {
      // Conta apagada: nenhuma nova tentativa resolve. Registra, cancela a assinatura órfã e responde 200.
      // O pagamento recebido fica como pendência para o admin devolver (não há mais cobrança local).
      if (paga) {
        await deps.registrarPendencia({ tipo: "estornar_pagamento", asaasId: p.id, personalId: ref.personalId, valor: p.value, erro: "CONTA_APAGADA" });
        deps.avisar(`asaas webhook: pagamento ${p.id} de conta apagada (estorno manual)`);
      }
      if (p.subscription) {
        const sub = p.subscription;
        try {
          await deps.cancelarAssinaturaAsaas(sub);
        } catch (e) {
          deps.avisar(`asaas webhook: falha ao cancelar a assinatura ${sub} de conta apagada; fica pendente`);
          await deps
            .registrarPendencia({ tipo: "cancelar_assinatura", asaasId: sub, personalId: ref.personalId, erro: codigoFalhaAsaas(e) })
            .catch(() => deps.avisar(`asaas webhook: falha ao registrar a pendência da assinatura ${sub}`));
        }
      }
      deps.avisar(`asaas webhook: evento ${evento.id} de conta apagada`);
      await deps.registrar(evento.id, evento.event, { event: evento.event, payment: { id: p.id, status: p.status } });
      return "conta_apagada";
    }

    const existente = await deps.lerCobranca(p.id);

    if (existente && ESTORNOS.has(existente.status)) {
      // Pagamento estornado: um evento atrasado (RECEIVED depois do CONFIRMED, OVERDUE) não desfaz o
      // estorno nem volta a aplicar o plano.
      await deps.registrar(evento.id, evento.event, { event: evento.event, payment: { id: p.id, status: p.status } });
      return "processado";
    }

    if (await deps.contaEncerrada(ref.personalId)) {
      // Conta encerrada: a conta continua existindo (guarda de 5 anos), então o caso
      // "conta apagada" acima não pega. Se o cancelamento no encerramento falhou, a assinatura seguiria
      // cobrando: aqui ela é cancelada de novo e nada renova. A cobrança fica guardada (pagamento vira
      // PAGA_FORA_DO_CICLO, para estorno manual). Nova tentativa do evento não resolve nada: responde 200.
      const sub = p.subscription ?? atual?.asaas_subscription_id ?? null;
      if (sub) {
        try {
          await deps.cancelarAssinaturaAsaas(sub);
          if (atual?.asaas_subscription_id === sub) await deps.salvarAssinatura(ref.personalId, { asaas_subscription_id: null });
        } catch (e) {
          deps.avisar(`asaas webhook: falha ao cancelar a assinatura ${sub} de conta encerrada; fica pendente`);
          await deps
            .registrarPendencia({ tipo: "cancelar_assinatura", asaasId: sub, personalId: ref.personalId, erro: codigoFalhaAsaas(e) })
            .catch(() => deps.avisar(`asaas webhook: falha ao registrar a pendência da assinatura ${sub}`));
        }
      }
      if (paga) {
        if (!existente || !FINAIS.has(existente.status)) await deps.salvarCobranca({ ...cobranca, status: STATUS_PAGA_FORA_DO_CICLO });
        deps.avisar(`asaas webhook: pagamento ${p.id} de conta encerrada (estorno manual)`);
      } else if (!existente || !FINAIS.has(existente.status)) {
        await deps.salvarCobranca(cobranca);
      }
      await deps.registrar(evento.id, evento.event, { event: evento.event, payment: { id: p.id, status: p.status } });
      return "conta_encerrada";
    }

    if (vencida) {
      // Um OVERDUE atrasado não desfaz um pagamento (nem um cancelamento) já registrado.
      if (!existente || !FINAIS.has(existente.status)) await deps.salvarCobranca(cobranca);
    } else if (existente?.aplicada) {
      // Outro evento do mesmo pagamento (ex.: RECEIVED depois do CONFIRMED): só atualiza a cobrança.
      await deps.salvarCobranca(cobranca);
    } else {
      if (!atual) throw new ErroAssinaturaAusente();
      const foraDoCiclo = ref.tipo === "troca" ? await descidaForaDoCiclo(existente, atual, ref.planoId, pagoEm as string, deps) : false;
      if (ref.tipo === "renovacao" && mesAvulsoDeOutroPlano(atual, ref.planoId, pagoEm as string)) {
        // Mês avulso de um plano que não é o da renovação, pago com o plano valendo (ou nos 3 dias para
        // regularizar): seria uma descida sem a taxa de R$ 10 (16l, C1). A tela não cria essa cobrança
        // (TROCA_PELO_PLANO); se uma antiga for paga, nada muda e o admin devolve (Pago fora do ciclo).
        await deps.salvarCobranca({ ...cobranca, status: STATUS_PAGA_FORA_DO_CICLO });
        deps.avisar(`asaas webhook: mês avulso ${p.id} de outro plano pago com o plano valendo (estorno manual)`);
      } else if (foraDoCiclo) {
        // Taxa de descida de um ciclo que já fechou (ou de ciclo desconhecido), paga depois do vencimento,
        // paga duas vezes ou que não é mais descida: não muda plano nem preço; o admin devolve (Pago fora do ciclo).
        await deps.salvarCobranca({ ...cobranca, status: STATUS_PAGA_FORA_DO_CICLO });
        deps.avisar(`asaas webhook: taxa de troca ${p.id} paga fora do ciclo (estorno manual)`);
      } else {
        if (ref.tipo === "troca") await aplicarDescida(ref.personalId, ref.planoId, p.id, pagoEm as string, atual, deps);
        else if (ref.tipo === "renovacao") await aplicarMesAvulso(ref.personalId, ref.planoId, p, pagoEm as string, atual, deps);
        else await aplicarRenovacao(ref.personalId, ref.planoId, p, pagoEm as string, atual, deps);
        await deps.salvarCobranca({ ...cobranca, aplicada_em: deps.agoraISO() });
      }
    }
  }

  await deps.registrar(evento.id, evento.event, { event: evento.event, payment: { id: p.id, status: p.status } });
  return "processado";
}

/**
 * A taxa de descida paga não vale (vira PAGA_FORA_DO_CICLO, estorno manual) quando:
 * - é de outro ciclo (ciclo_valido_ate diferente do valido_ate de agora) ou de ciclo desconhecido;
 * - foi paga depois do vencimento do plano;
 * - a mesma descida já está agendada (taxa paga duas vezes);
 * - não é mais uma descida (o plano atual já é igual ou mais barato que o da taxa, ou é uma taxa antiga de subida).
 */
async function descidaForaDoCiclo(
  existente: { ciclo_valido_ate?: string | null } | null,
  atual: AssinaturaLida,
  planoId: string,
  pagoEm: string,
  deps: DepsWebhook,
): Promise<boolean> {
  if (!existente?.ciclo_valido_ate || !atual.valido_ate || existente.ciclo_valido_ate !== atual.valido_ate) return true;
  if (pagoEm > atual.valido_ate) return true;
  if (atual.plano_proximo === planoId && atual.plano_proximo_desde) return true;
  const preco = await deps.precoDoPlano(planoId);
  return !(Math.round(preco * 100) < Math.round((atual.preco_contratado ?? 0) * 100));
}

/**
 * Taxa de descida paga: o plano menor fica agendado para o próximo ciclo (plano_proximo_desde =
 * dia seguinte ao valido_ate); o mês já pago segue no plano atual. Na renovação automática, a assinatura
 * passa a cobrar o preço menor, inclusive a mensalidade já gerada do próximo ciclo (updatePendingPayments).
 * Guarda a taxa e o plano de agora para o arrependimento em 7 dias (devolve a taxa e desfaz a descida).
 */
async function aplicarDescida(
  personalId: string,
  planoId: string,
  cobrancaId: string,
  pagoEm: string,
  atual: AssinaturaLida,
  deps: DepsWebhook,
) {
  const preco = await deps.precoDoPlano(planoId);
  // Asaas primeiro: se falhar, nada muda no banco e a nova tentativa refaz tudo (a chamada é idempotente).
  if (atual.asaas_subscription_id) await deps.atualizarValorAssinatura(atual.asaas_subscription_id, preco);
  await deps.salvarAssinatura(personalId, {
    plano_proximo: planoId,
    preco_proximo: preco,
    plano_proximo_desde: diaSeguinte(atual.valido_ate as string),
    troca_arrependimento_desde: pagoEm,
    troca_plano_anterior: atual.plano_id,
    troca_preco_anterior: atual.preco_contratado ?? null,
    troca_cobranca: cobrancaId,
  });
}

/** Mensalidade paga: estende valido_ate e decide o plano do ciclo pelo valor pago. */
async function aplicarRenovacao(
  personalId: string,
  planoRef: string,
  p: PagamentoAsaas,
  pagoEm: string,
  atual: AssinaturaLida,
  deps: DepsWebhook,
) {
  // Primeiro pagamento: o ciclo começa no dia do pagamento, mas nunca antes do vencimento (fatura paga
  // adiantada no mês livre ancora no dia em que o mês livre acaba). Renovações ancoram no vencimento.
  const primeiro = atual.valido_ate === null;
  const vencimento = p.dueDate.slice(0, 10);
  const base = primeiro ? (pagoEm > vencimento ? pagoEm : vencimento) : vencimento;
  const novo = somarUmMes(base);
  if (!primeiro && novo <= (atual.valido_ate as string)) return; // pagamento de um ciclo já coberto

  const campos: CamposAssinatura = { valido_ate: novo, fatura_pendente_url: null };
  // Plano vencido ou nunca pago: este pagamento contrata de novo (mesma regra do mês avulso, 16e).
  // Pago nos 3 dias para regularizar não é contratação nova: o plano continuou valendo.
  if (primeiro || fimRegularizar(atual.valido_ate as string) < pagoEm) Object.assign(campos, camposContratacao(pagoEm));
  if (primeiro) {
    campos.plano_id = planoRef;
  } else if (atual.plano_proximo && atual.preco_proximo != null && mesmoValor(p.value, atual.preco_proximo)) {
    const validoAte = atual.valido_ate as string;
    if (pagoEm <= validoAte) {
      // Pago com o plano ainda valendo (adiantado ou no vencimento): o plano maior, já pago, segue até o
      // fim do ciclo; o agendado vale a partir do dia seguinte (plano_proximo_desde, mesma regra do mês
      // avulso; limite_atual e rolar_planos_agendados já leem a data).
      campos.plano_proximo_desde = atual.plano_proximo_desde ?? diaSeguinte(validoAte);
    } else {
      // Plano já vencido quando pagou: o plano agendado vale já.
      campos.plano_id = atual.plano_proximo;
      campos.preco_contratado = atual.preco_proximo;
      campos.plano_proximo = null;
      campos.preco_proximo = null;
      campos.plano_proximo_desde = null;
    }
  } else if (atual.plano_proximo && atual.plano_proximo_desde && atual.plano_proximo_desde > (atual.valido_ate as string)) {
    // Descida paga agendada para este ciclo, mas a mensalidade foi paga pelo preço do plano atual: este
    // ciclo segue no plano atual e a descida passa para o ciclo seguinte.
    campos.plano_proximo_desde = diaSeguinte(novo);
  }
  // Senão: mantém o plano atual neste ciclo; plano_proximo segue pendente para a próxima renovação.
  await deps.salvarAssinatura(personalId, campos);
  await cancelarTrocasAntigas(personalId, novo, deps);
}

/**
 * Plano valendo (inclusive nos 3 dias para regularizar) e o mês pago não é nem do plano atual nem do plano
 * da renovação (a descida agendada). Um mês do plano atual pago com a descida paga agendada (cobrança antiga
 * que não foi cancelada) segue a regra de camposDoMesAvulso: o ciclo fica no plano atual e a descida passa
 * para o ciclo seguinte (revisão da 16l, rr1).
 */
function mesAvulsoDeOutroPlano(atual: AssinaturaLida, planoRef: string, pagoEm: string): boolean {
  if (!atual.valido_ate || fimRegularizar(atual.valido_ate) < pagoEm) return false;
  return planoRef !== atual.plano_id && planoRef !== atual.plano_proximo;
}

/**
 * Mês avulso pago (renovação manual, spec 6.16). A regra fica em camposDoMesAvulso: estende valido_ate;
 * plano vencido troca de plano já; plano valendo com outro plano (a descida agendada) só troca no fim do
 * ciclo pago (plano_proximo_desde). A idempotência vem de cobrancas.aplicada_em.
 */
async function aplicarMesAvulso(
  personalId: string,
  planoRef: string,
  p: PagamentoAsaas,
  pagoEm: string,
  atual: AssinaturaLida,
  deps: DepsWebhook,
) {
  const { campos, cicloDasTrocas } = camposDoMesAvulso(atual, {
    planoId: planoRef,
    valor: p.value,
    pagoEm,
    vencimento: p.dueDate.slice(0, 10),
  });
  // Plano vencido ou nunca pago: este pagamento contrata de novo e abre o prazo de arrependimento (16e).
  const contrata = atual.valido_ate === null || fimRegularizar(atual.valido_ate) < pagoEm;
  await deps.salvarAssinatura(personalId, { ...campos, fatura_pendente_url: null, ...(contrata ? camposContratacao(pagoEm) : {}) });
  await cancelarTrocasAntigas(personalId, cicloDasTrocas, deps);
}

/**
 * Ciclo novo: a taxa de troca em aberto de um ciclo anterior perde a validade. Cancela no Asaas e marca
 * CANCELADA. Melhor esforço: uma falha só gera aviso (se ela for paga mesmo assim, vira PAGA_FORA_DO_CICLO).
 */
async function cancelarTrocasAntigas(personalId: string, cicloNovo: string, deps: DepsWebhook) {
  let ids: string[] = [];
  try {
    ids = await deps.trocasEmAberto(personalId, cicloNovo);
  } catch {
    deps.avisar("asaas webhook: falha ao listar as taxas de troca em aberto");
    return;
  }
  for (const id of ids) {
    try {
      await deps.cancelarCobrancaAsaas(id);
      await deps.marcarCobrancaCancelada(id);
    } catch {
      deps.avisar(`asaas webhook: falha ao cancelar a taxa de troca ${id}`);
    }
  }
}
