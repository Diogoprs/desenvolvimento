// Arrependimento em 7 dias (CDC art. 49; spec 6.13), isolado do Next e do banco (dependências injetadas).
// As dependências reais ficam em src/app/painel/plano/actions.ts.
//
// Dois prazos de 7 dias:
// * Contratação (assinaturas.arrependimento_desde: dia do pagamento que contratou o plano, ou da assinatura
//   criada sem pagamento): desfaz a contratação inteira, como descrito abaixo.
// * Descida paga (assinaturas.troca_arrependimento_desde, 0048; spec 6.18): subir de plano não tem taxa,
//   então o prazo da troca só existe para a taxa de descida de R$ 10. Desistir devolve a taxa e desfaz a
//   descida agendada (desfazerDescida). Se a descida já começou, só devolve a taxa (o mês no plano menor
//   já foi cobrado por ele; subir de novo é sem taxa).
// Com os dois abertos, vale a contratação (ela já devolve a taxa paga no prazo).
// Desfazer a contratação, nesta ordem:
// 1. Lê as cobranças pagas no prazo e as cobranças avulsas em aberto. Falhou: para sem mudar nada.
// 2. Cancela a assinatura recorrente no Asaas, se houver. Falhou: para sem mudar nada (a pessoa tenta de
//    novo; cancelar de novo no Asaas não tem efeito).
// 3. Volta à regra sem assinatura (sem recorrência, sem plano pago, sem troca agendada), só se o prazo
//    ainda for o mesmo: no clique duplo, a segunda chamada para aqui e nada é estornado duas vezes.
// 4. Melhor esforço: marca as mensalidades em aberto e cancela (Asaas e banco) as cobranças avulsas em
//    aberto (taxa de troca, mês avulso).
// 5. Melhor esforço: pede ao Asaas o estorno de cada cobrança paga no prazo. Deu certo: ESTORNADA. Falhou:
//    ESTORNO_FALHOU, com um código técnico; o admin vê e devolve pelo painel do Asaas.
// 6. Registra o resultado (só ids e códigos) em eventos_asaas.
// No mês livre sem pagamento, não há o que estornar: só cancela.

export const DIAS_ARREPENDIMENTO = 7;

/** Último dia (AAAA-MM-DD) em que ainda dá para desistir. */
export function fimDoArrependimento(desde: string): string {
  const [a, m, d] = desde.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + DIAS_ARREPENDIMENTO)).toISOString().slice(0, 10);
}

export function podeArrepender(desde: string | null | undefined, hoje: string): boolean {
  return !!desde && hoje >= desde.slice(0, 10) && hoje <= fimDoArrependimento(desde);
}

/** Código técnico da falha do estorno. Nunca o texto do Asaas nem do JS (podem ter dados pessoais). */
export function codigoFalhaEstorno(e: unknown): string {
  if (e instanceof Error) {
    if (e.name === "TimeoutError" || e.name === "AbortError") return "SEM_RESPOSTA";
    if (/^ASAAS_HTTP_\d{3}$/.test(e.message) || /^[A-Z_]{3,40}$/.test(e.message)) return e.message;
  }
  return "FALHA";
}

export type CobrancaParaEstorno = { id: string; valor: number };

export type ResultadoArrependimento = {
  /** contratacao: desfez a contratação inteira; troca: desfez só a troca de plano paga. */
  tipo: "contratacao" | "troca";
  /** Outra chamada já tinha desfeito (clique duplo). */
  jaFeito: boolean;
  estornadas: number;
  falhas: number;
  valorEstornado: number;
  /** Valor que o Asaas não estornou: a equipe devolve pelo painel do Asaas. */
  valorPendente: number;
  /** Só na troca: plano e preço que continuam valendo. */
  planoAnterior?: string;
  precoAnterior?: number;
  /** Só na troca: a descida agendada foi desfeita (false: ela já tinha começado e só a taxa voltou). */
  descidaDesfeita?: boolean;
  /** Só na troca: o plano da descida. */
  planoDescida?: string;
};

export type AssinaturaParaArrependimento = {
  arrependimento_desde: string | null;
  plano_id?: string;
  preco_contratado?: number;
  plano_proximo_desde?: string | null;
  /** Fim do período pago: com plano_proximo_desde <= valido_ate, o mês no plano menor já foi pago. */
  valido_ate?: string | null;
  asaas_subscription_id: string | null;
  troca_arrependimento_desde?: string | null;
  troca_plano_anterior?: string | null;
  troca_preco_anterior?: number | null;
  troca_cobranca?: string | null;
  plano_proximo?: string | null;
  preco_proximo?: number | null;
};

export type DepsArrependimento = {
  uid: string;
  hoje(): string;
  lerAssinatura(): Promise<AssinaturaParaArrependimento | null>;
  cancelarAssinaturaAsaas(id: string): Promise<void>;
  /**
   * Volta à regra sem assinatura: limpa recorrência, plano pago (valido_ate), troca agendada, link da fatura
   * e os prazos de arrependimento. Só grava se arrependimento_desde ainda for `desde`; devolve se gravou.
   */
  voltarSemAssinatura(desde: string): Promise<boolean>;
  /** Mensalidades (tipo assinatura) em aberto viram CANCELADA. false se o banco falhar. */
  cancelarMensalidadesAbertas(): Promise<boolean>;
  /** Ids das cobranças avulsas (troca, renovacao) em aberto (PENDENTE/VENCIDA). */
  cobrancasAbertas(): Promise<string[]>;
  cancelarCobrancaAsaas(id: string): Promise<void>;
  /** Marca CANCELADA só se ainda estiver em aberto. */
  marcarCobrancaCancelada(id: string): Promise<void>;
  /** Cobranças PAGA ou PAGA_FORA_DO_CICLO com pago_em >= desde (valor: o que ainda não foi estornado). */
  cobrancasPagasDesde(desde: string): Promise<CobrancaParaEstorno[]>;
  /** A cobrança, se ainda estiver PAGA ou PAGA_FORA_DO_CICLO; senão null. */
  cobrancaPaga(id: string): Promise<CobrancaParaEstorno | null>;
  /** Ids das cobranças de renovação manual (tipo renovacao) em aberto. */
  renovacoesAbertas(): Promise<string[]>;
  /**
   * Limpa os campos da troca e, com `cancelarAgendada`, a descida agendada (plano_proximo, preco_proximo,
   * plano_proximo_desde); plano, valido_ate e a recorrência ficam. Só grava se troca_arrependimento_desde
   * ainda for `desde` e, com `cancelarAgendada`, se valido_ate ainda for `cancelarAgendada.validoAte`
   * (um mês pago no plano menor entre a leitura e a gravação muda o valido_ate); devolve se gravou.
   */
  desfazerDescida(desde: string, cancelarAgendada: { validoAte: string } | null): Promise<boolean>;
  /** Asaas: muda o valor da assinatura recorrente (mensalidade em aberto inclusive). */
  atualizarValorAssinaturaAsaas(id: string, valor: number): Promise<void>;
  /** Asaas: POST /payments/{id}/refund; com `valor`, estorno parcial desse valor. */
  estornarAsaas(id: string, valor?: number): Promise<void>;
  /** ESTORNADA ou ESTORNO_FALHOU, só se ainda estiver PAGA ou PAGA_FORA_DO_CICLO. */
  marcarEstorno(id: string, r: { ok: true } | { ok: false; falha: string }): Promise<void>;
  /** Registro em eventos_asaas (só ids e códigos). */
  registrarEvento(payload: Record<string, unknown>): Promise<void>;
  /**
   * Valor da assinatura que o Asaas não voltou: fica como pendência (0054, tipo valor_assinatura), refeita
   * pela rotina diária do expurgo e visível ao admin em /admin/assinaturas.
   */
  registrarPendenciaValor(sub: string, valor: number, erro: string): Promise<void>;
  /** Log sem dados pessoais (só ids). */
  registrarFalha(msg: string): void;
};

const centavos = (n: number) => Math.round(n * 100);
const nada = { jaFeito: true, estornadas: 0, falhas: 0, valorEstornado: 0, valorPendente: 0 };

/**
 * Desistir. Com o prazo da contratação aberto, desfaz a contratação inteira; senão, com o prazo de uma
 * troca paga aberto, desfaz só a troca. Fora dos dois: ARREPENDIMENTO_FORA_DO_PRAZO.
 */
export async function arrependerNucleo(deps: DepsArrependimento): Promise<ResultadoArrependimento> {
  const ass = await deps.lerAssinatura();
  const hoje = deps.hoje();
  if (ass?.arrependimento_desde && podeArrepender(ass.arrependimento_desde, hoje)) {
    return desfazerContratacao(deps, ass, ass.arrependimento_desde);
  }
  if (
    ass?.troca_arrependimento_desde &&
    ass.troca_plano_anterior &&
    ass.troca_preco_anterior != null &&
    ass.troca_cobranca &&
    podeArrepender(ass.troca_arrependimento_desde, hoje)
  ) {
    return desfazerDescida(deps, ass, ass.troca_arrependimento_desde);
  }
  throw new Error("ARREPENDIMENTO_FORA_DO_PRAZO");
}

async function desfazerContratacao(
  deps: DepsArrependimento,
  ass: AssinaturaParaArrependimento,
  desde: string,
): Promise<ResultadoArrependimento> {
  // 1. Leituras antes de mudar qualquer coisa.
  const pagas = await deps.cobrancasPagasDesde(desde);
  const abertas = await deps.cobrancasAbertas();

  // 2. Recorrência no Asaas.
  const sub = ass.asaas_subscription_id;
  if (sub) await deps.cancelarAssinaturaAsaas(sub);

  // 3. Volta à regra sem assinatura (trava contra o clique duplo).
  if (!(await deps.voltarSemAssinatura(desde))) return { tipo: "contratacao", ...nada };

  // 4. Cobranças em aberto.
  if (!(await deps.cancelarMensalidadesAbertas().catch(() => false))) {
    deps.registrarFalha(`arrependimento: falha ao marcar as mensalidades em aberto como canceladas (personal ${deps.uid})`);
  }
  await cancelarAvulsas(deps, abertas);

  // 5. Estornos e 6. registro.
  const r = await estornar(deps, pagas);
  await deps
    .registrarEvento({ tipo: "contratacao", desde, assinatura_cancelada: sub, cobrancas_canceladas: abertas, estornos: r.estornos })
    .catch(() => deps.registrarFalha(`arrependimento: falha ao registrar o evento (personal ${deps.uid})`));
  return { tipo: "contratacao", ...r.resumo };
}

/**
 * Desistir da descida paga: devolve a taxa de R$ 10 e desfaz a descida, se ela ainda estiver
 * agendada. O plano atual, valido_ate e a recorrência ficam. Na automática, o valor da assinatura no Asaas
 * volta ao preço do plano atual (a mensalidade já gerada inclusive; melhor esforço, com pendência para o
 * admin se falhar); a renovação manual em aberto, feita pelo preço do plano menor, é cancelada.
 * Se a descida já começou (plano_proximo já aplicado), só a taxa volta.
 */
async function desfazerDescida(
  deps: DepsArrependimento,
  ass: AssinaturaParaArrependimento,
  desde: string,
): Promise<ResultadoArrependimento> {
  const taxaId = ass.troca_cobranca as string;
  // Só está "agendada" (dá para desfazer) enquanto nenhum mês no plano menor foi pago: plano_proximo_desde
  // depois do valido_ate. Com o mês do plano menor já pago (desde <= valido_ate) ou já começado, desfazer
  // daria o plano maior pelo preço menor: aí só a taxa volta e o plano menor fica (decisão do coordenador,
  // revisão da 16l, C2); voltar a subir é uma subida comum, sem taxa.
  const agendada = !!ass.plano_proximo && !!ass.plano_proximo_desde && !!ass.valido_ate && ass.plano_proximo_desde > ass.valido_ate;
  const planoAtual = ass.plano_id ?? (ass.troca_plano_anterior as string);
  const precoAtual = ass.preco_contratado ?? Number(ass.troca_preco_anterior);
  // 1. Leituras antes de mudar qualquer coisa.
  const taxa = await deps.cobrancaPaga(taxaId);
  const renovacoesLidas = agendada ? await deps.renovacoesAbertas() : [];

  // 2. Desfaz (trava contra o clique duplo). Com a descida agendada, só desfaz se o valido_ate ainda for o
  // lido: se o mês no plano menor foi pago nesse meio tempo (webhook), a gravação não acontece e cai no
  // caminho "mês menor já pago": só a taxa volta e a descida fica (revisão da 16l, rr2).
  let desfeita = agendada;
  let gravou = await deps.desfazerDescida(desde, agendada ? { validoAte: ass.valido_ate as string } : null);
  if (!gravou && agendada) {
    desfeita = false;
    gravou = await deps.desfazerDescida(desde, null);
  }
  const extra = { planoAnterior: planoAtual, precoAnterior: precoAtual, descidaDesfeita: desfeita, planoDescida: ass.plano_proximo ?? undefined };
  if (!gravou) return { tipo: "troca", ...nada, ...extra };
  const renovacoes = desfeita ? renovacoesLidas : [];

  // 3. Asaas: a próxima mensalidade volta ao preço do plano atual.
  const sub = ass.asaas_subscription_id;
  if (sub && desfeita) {
    try {
      await deps.atualizarValorAssinaturaAsaas(sub, precoAtual);
    } catch (e) {
      // Sem corrigir, a próxima mensalidade sairia pelo preço da descida: fica para o admin e a rotina diária.
      deps.registrarFalha(`arrependimento da descida: falha ao voltar o valor da assinatura ${sub} no Asaas (personal ${deps.uid}); fica pendente`);
      await deps
        .registrarPendenciaValor(sub, precoAtual, codigoFalhaEstorno(e))
        .catch(() => deps.registrarFalha(`arrependimento da descida: falha ao registrar a pendência do valor da assinatura ${sub}`));
    }
  }

  // 4. Renovação manual em aberto (preço do plano menor).
  await cancelarAvulsas(deps, renovacoes);

  // 5. Estorno da taxa; 6. registro.
  const r = await estornar(deps, taxa ? [taxa] : []);
  await deps
    .registrarEvento({
      tipo: "troca", desde, plano_atual: planoAtual, descida_desfeita: desfeita, assinatura: sub, cobrancas_canceladas: renovacoes,
      estornos: r.estornos,
    })
    .catch(() => deps.registrarFalha(`arrependimento da descida: falha ao registrar o evento (personal ${deps.uid})`));
  return { tipo: "troca", ...r.resumo, ...extra };
}

async function cancelarAvulsas(deps: DepsArrependimento, ids: string[]) {
  for (const id of ids) {
    try {
      await deps.cancelarCobrancaAsaas(id);
    } catch {
      deps.registrarFalha(`arrependimento: falha ao cancelar a cobrança ${id} no Asaas (personal ${deps.uid})`);
    }
    await deps
      .marcarCobrancaCancelada(id)
      .catch(() => deps.registrarFalha(`arrependimento: falha ao marcar a cobrança ${id} como cancelada`));
  }
}

async function estornar(deps: DepsArrependimento, pagas: CobrancaParaEstorno[]) {
  const estornos: { id: string; ok: boolean; falha?: string }[] = [];
  let estornado = 0;
  let pendente = 0;
  for (const c of pagas) {
    let r: { ok: true } | { ok: false; falha: string };
    try {
      await deps.estornarAsaas(c.id);
      r = { ok: true };
      estornado += centavos(c.valor);
    } catch (e) {
      r = { ok: false, falha: codigoFalhaEstorno(e) };
      pendente += centavos(c.valor);
      deps.registrarFalha(`arrependimento: estorno da cobrança ${c.id} falhou (${r.falha}); devolver pelo painel do Asaas`);
    }
    estornos.push(r.ok ? { id: c.id, ok: true } : { id: c.id, ok: false, falha: r.falha });
    await deps
      .marcarEstorno(c.id, r)
      .catch(() => deps.registrarFalha(`arrependimento: falha ao registrar o estorno da cobrança ${c.id}`));
  }
  const falhas = estornos.filter((e) => !e.ok).length;
  return {
    estornos,
    resumo: { jaFeito: false, estornadas: estornos.length - falhas, falhas, valorEstornado: estornado / 100, valorPendente: pendente / 100 },
  };
}

const brl = (n: number) => `R$ ${n.toFixed(2).replace(".", ",")}`;

/** O que a tela mostra depois de desistir. `nomePlano` traduz o id do plano de antes (troca). */
export function textoArrependimento(r: ResultadoArrependimento, nomePlano: (id: string) => string = (id) => id): string {
  const devolucao: string[] = [];
  if (r.estornadas > 0) devolucao.push(`Pedimos ao Asaas a devolução de ${brl(r.valorEstornado)}, pelo mesmo meio de pagamento.`);
  if (r.falhas > 0) {
    devolucao.push(
      `Não conseguimos pedir a devolução de ${brl(r.valorPendente)} automaticamente: nossa equipe vai devolver pelo Asaas, pelo mesmo meio de pagamento.`,
    );
  }
  if (r.tipo === "troca") {
    if (r.jaFeito) return "Sua desistência da descida de plano já tinha sido feita.";
    if (!r.descidaDesfeita) {
      return [
        "Pronto: a taxa de descida vai ser devolvida.",
        "O mês no plano menor já tinha sido pago (ou a descida já tinha começado), então a descida continua: para voltar ao plano maior, troque de plano em Meu plano (subir não tem taxa).",
        ...devolucao,
      ].join(" ");
    }
    const fica = `Você continua no ${nomePlano(r.planoAnterior ?? "")} por ${brl(r.precoAnterior ?? 0)} por mês, com a mesma validade do período já pago.`;
    return ["Pronto: a descida de plano foi desfeita.", fica, ...devolucao].join(" ");
  }
  const volta = "Seu plano volta à regra sem assinatura (mês livre, se ainda estiver nele, ou os limites do plano Grátis), sem apagar nada.";
  if (r.jaFeito) return "Sua contratação já tinha sido desfeita.";
  if (r.estornadas === 0 && r.falhas === 0) return `Pronto: a assinatura foi cancelada e nada tinha sido cobrado. ${volta}`;
  return ["Pronto: a contratação foi desfeita.", ...devolucao, volta].join(" ");
}
