// Regras de assinar e trocar de plano, isoladas do Next e do banco (dependências injetadas).
// As actions em src/app/painel/plano/actions.ts montam as dependências reais.
// Erros com código (ex.: "SEM_ASSINATURA") são lançados como Error(código); o resto sobe como veio.
import { emPeriodoExperiencia, fimRegularizar, somarUmMes } from "@/lib/planos/ciclo";
import { decidirTroca } from "@/lib/planos/troca";

export type AssinaturaAtual = {
  plano_id: string;
  preco_contratado: number;
  valido_ate: string | null;
  plano_proximo: string | null;
  preco_proximo: number | null;
  asaas_customer_id: string | null;
  asaas_subscription_id: string | null;
  /** CNPJ informado na contratação (null = CPF da conta). */
  cpf_cnpj_cobranca?: string | null;
  /** plano_proximo já pago (renovação manual antecipada), valendo a partir desta data. */
  plano_proximo_desde?: string | null;
};

/** Taxa de descida em aberto (PENDENTE ou VENCIDA): no máximo uma por vez é criada (trava reservar_troca). */
export type TaxaDescidaAberta = { id: string; plano_id: string; valor: number; fatura_url: string | null; ciclo_valido_ate: string | null };

/** Cobrança de renovação manual em aberto (PENDENTE ou VENCIDA): no máximo uma por personal. */
export type RenovacaoAberta = { id: string; plano_id: string; valor: number; fatura_url: string | null };

export type ClienteAsaasDeps = {
  criarCliente(d: { nome: string; cpfCnpj: string; email: string }): Promise<{ id: string }>;
  criarAssinatura(d: {
    customer: string;
    valor: number;
    proximoVencimento: string;
    descricao: string;
    externalReference: string;
  }): Promise<{ id: string }>;
  /**
   * Muda o valor da assinatura. `pendentes`: a mensalidade já gerada e ainda não paga também muda
   * (updatePendingPayments). Sem ele, só as faturas geradas depois.
   */
  atualizarValor(subId: string, valor: number, opc?: { pendentes: boolean }): Promise<void>;
  criarCobrancaAvulsa(d: {
    customer: string;
    valor: number;
    vencimento: string;
    descricao: string;
    externalReference: string;
  }): Promise<{ id: string; invoiceUrl: string }>;
  cobrancaPendente(subId: string, status?: "PENDING" | "OVERDUE"): Promise<{ id: string; invoiceUrl: string } | null>;
  cancelarAssinatura(subId: string): Promise<void>;
  cancelarCobranca(paymentId: string): Promise<void>;
};

export type DepsAssinatura = {
  uid: string;
  hoje(): string;
  /** Dia do cadastro (AAAA-MM-DD, fuso de São Paulo): define o fim do mês livre. */
  cadastro(): Promise<string>;
  lerAssinatura(): Promise<AssinaturaAtual | null>;
  precoDoPlano(id: string): Promise<{ nome: string; preco: number }>;
  /** Linha de assinatura reservada pelo servidor (RPC reservar_assinatura). */
  reservar(planoId: string, preco: number): Promise<"ok" | "existente" | "ocupado">;
  liberarReserva(): Promise<void>;
  /** Grava campos de assinaturas (service role). Lança em falha. */
  gravar(campos: Record<string, unknown>): Promise<void>;
  registrarCobranca(c: {
    id: string;
    tipo: "troca" | "renovacao";
    plano_id: string;
    valor: number;
    vencimento: string;
    status: string;
    /** valido_ate da assinatura quando a cobrança foi criada: a taxa de troca só vale neste ciclo. */
    ciclo_valido_ate: string | null;
    /** Link da fatura (a renovação em aberto é reaproveitada). */
    fatura_url?: string | null;
  }): Promise<void>;
  renovacaoAberta(): Promise<RenovacaoAberta | null>;
  /** Há taxa de troca em aberto (PENDENTE/VENCIDA) deste ciclo (ciclo_valido_ate)? */
  trocaAbertaNoCiclo(ciclo: string): Promise<boolean>;
  /** Ids das taxas de troca em aberto (PENDENTE/VENCIDA), de qualquer ciclo. */
  trocasAbertas(): Promise<string[]>;
  /** A taxa de descida em aberto mais recente (PENDENTE/VENCIDA), se houver. */
  taxaDescidaAberta(): Promise<TaxaDescidaAberta | null>;
  /** Trava curta contra o clique duplo (RPC reservar_troca, 0056): true = reservou. */
  reservarTroca(): Promise<boolean>;
  liberarTroca(): Promise<void>;
  /** Marca as mensalidades da assinatura em aberto como CANCELADA (melhor esforço: false se falhar). */
  cancelarMensalidadesAbertas(): Promise<boolean>;
  /** Marca a cobrança local como CANCELADA (só se ainda estiver em aberto). */
  marcarCobrancaCancelada(id: string): Promise<void>;
  asaas: ClienteAsaasDeps;
  esperar(ms: number): Promise<void>;
  registrarFalha(msg: string): void;
};

export async function assinarNucleo(
  deps: DepsAssinatura,
  entrada: { planoId: string; conta: { nome: string; cpf: string; email: string }; cpfCnpj: string },
): Promise<{ fatura: string | null }> {
  const antes = await deps.lerAssinatura();
  if (antes?.asaas_subscription_id) throw new Error("ASSINATURA_EXISTENTE");
  exigirPlanoDaRenovacao(antes, entrada.planoId, deps.hoje());
  // Nos 3 dias para regularizar o plano ainda vale e o mês em aberto ancora no vencimento antigo
  // (Termos §5). Uma assinatura nova venceria hoje e o mês contaria daqui, ganhando os dias de prazo; e
  // seria tratada como plano vencido (limites do Grátis já, novo prazo de arrependimento). Por isso,
  // nesses dias, primeiro regulariza (Renovar por 1 mês); depois liga a renovação automática.
  if (emRegularizacaoHoje(antes, deps.hoje())) throw new Error("REGULARIZAR_ANTES");
  const tabela = await deps.precoDoPlano(entrada.planoId);
  const nome = tabela.nome;
  const preco = precoParaPlano(antes, entrada.planoId, tabela.preco);

  const reserva = await deps.reservar(entrada.planoId, preco);
  if (reserva === "existente") throw new Error("ASSINATURA_EXISTENTE");
  if (reserva === "ocupado") throw new Error("ASSINATURA_EM_ANDAMENTO");

  let sub: { id: string } | null = null;
  try {
    const atual = await deps.lerAssinatura(); // relida depois da reserva
    const hoje = deps.hoje();
    const vigente = !!atual?.valido_ate && atual.valido_ate >= hoje;
    const customer =
      atual?.asaas_customer_id ??
      (await deps.asaas.criarCliente({ nome: entrada.conta.nome, cpfCnpj: entrada.cpfCnpj, email: entrada.conta.email })).id;
    // Pagou e cancelou, mas o prazo ainda vale: a nova cobrança começa quando o prazo acaba.
    const validoAte = vigente ? atual!.valido_ate! : null;
    const outroPlano = vigente && atual!.plano_id !== entrada.planoId;
    // Assinar durante o mês livre: a primeira cobrança vence no dia em que o mês livre acaba.
    const cadastro = await deps.cadastro();
    const vencimentoInicial = emPeriodoExperiencia(cadastro, hoje) ? somarUmMes(cadastro) : hoje;
    sub = await deps.asaas.criarAssinatura({
      customer,
      valor: preco,
      proximoVencimento: validoAte ?? vencimentoInicial,
      descricao: `Treinador e Treinados - ${nome}`,
      externalReference: `assinatura:${deps.uid}:${entrada.planoId}`,
    });

    try {
      await deps.gravar({
        plano_id: vigente ? atual!.plano_id : entrada.planoId,
        preco_contratado: vigente ? atual!.preco_contratado : preco,
        valido_ate: validoAte,
        plano_proximo: outroPlano ? entrada.planoId : null,
        preco_proximo: outroPlano ? preco : null,
        asaas_customer_id: customer,
        asaas_subscription_id: sub.id,
        cpf_cnpj_cobranca: entrada.cpfCnpj === entrada.conta.cpf ? null : entrada.cpfCnpj,
        fatura_pendente_url: null,
        reservado_em: null,
        // Contratação nova (sem plano valendo): abre o prazo de arrependimento de 7 dias (16e). Se nada for
        // pago, desistir só cancela; o primeiro pagamento reabre o prazo a partir do dia em que foi pago.
        ...(vigente
          ? {}
          : {
              arrependimento_desde: hoje,
              troca_arrependimento_desde: null,
              troca_plano_anterior: null,
              troca_preco_anterior: null,
              troca_cobranca: null,
            }),
      });
    } catch {
      // Compensa: a assinatura não pode ficar viva no Asaas sem a linha no banco.
      try {
        await deps.asaas.cancelarAssinatura(sub.id);
      } catch {
        deps.registrarFalha("asaas: falha ao cancelar assinatura órfã");
      }
      throw new Error("ASSINATURA_NAO_SALVA");
    }
  } catch (e) {
    // Nada foi gravado: solta a reserva para o personal poder tentar de novo.
    await deps.liberarReserva().catch(() => deps.registrarFalha("assinatura: falha ao liberar a reserva"));
    throw e;
  }

  // Com a recorrência criada, a renovação manual em aberto sobraria (pagar as duas cobraria 2 vezes).
  await cancelarRenovacaoAberta(deps).catch(() => deps.registrarFalha("assinatura: falha ao cancelar a renovação manual em aberto"));

  // A primeira fatura nasce no Asaas logo depois; tenta algumas vezes antes de desistir.
  let fatura: string | null = null;
  for (let i = 0; i < 4 && !fatura; i++) {
    if (i > 0) await deps.esperar(700);
    try {
      fatura = (await deps.asaas.cobrancaPendente(sub.id))?.invoiceUrl ?? null;
    } catch {
      fatura = null;
    }
  }
  if (fatura) await deps.gravar({ fatura_pendente_url: fatura }).catch(() => undefined);
  return { fatura };
}

export type ResultadoTroca = {
  /** Link da taxa de descida a pagar (null quando nada precisa ser pago). */
  fatura: string | null;
  /** subida: valeu na hora; descida: taxa criada (ou reaproveitada); desfeita: a descida agendada saiu. */
  tipo: "subida" | "descida" | "desfeita";
};

/**
 * Troca de plano. Qualquer troca cancela a renovação manual em aberto (Asaas e banco, melhor
 * esforço): ela era do plano de antes e, paga depois, desfaria a troca.
 */
export async function trocarPlanoNucleo(deps: DepsAssinatura, novoPlanoId: string): Promise<ResultadoTroca> {
  const r = await trocarPlanoInterno(deps, novoPlanoId);
  await cancelarRenovacaoAberta(deps).catch(() => deps.registrarFalha("troca de plano: falha ao cancelar a renovação manual em aberto"));
  return r;
}

/** Cancela as taxas de descida em aberto (Asaas e banco), em melhor esforço. */
async function cancelarTaxasAbertas(deps: DepsAssinatura, motivo: string): Promise<void> {
  let ids: string[] = [];
  try {
    ids = await deps.trocasAbertas();
  } catch {
    deps.registrarFalha(`${motivo}: falha ao listar as taxas de descida em aberto`);
    return;
  }
  for (const id of ids) {
    try {
      await deps.asaas.cancelarCobranca(id);
    } catch {
      deps.registrarFalha(`${motivo}: falha ao cancelar a taxa ${id} no Asaas`);
    }
    await deps.marcarCobrancaCancelada(id).catch(() => deps.registrarFalha(`${motivo}: falha ao marcar a taxa ${id}`));
  }
}

async function trocarPlanoInterno(deps: DepsAssinatura, novoPlanoId: string): Promise<ResultadoTroca> {
  const atual = await deps.lerAssinatura();
  const hoje = deps.hoje();
  // Vale para a renovação automática (assinatura no Asaas) e para a manual (sem assinatura, só o mês pago).
  if (!atual?.valido_ate || atual.valido_ate < hoje) throw new Error("SEM_ASSINATURA");
  // O próximo mês já foi pago em outro plano (renovação manual antecipada): a troca espera ele começar.
  // (Uma descida paga e só agendada tem plano_proximo_desde depois do valido_ate: não entra aqui.)
  if (atual.plano_proximo_desde && atual.plano_proximo_desde <= atual.valido_ate) throw new Error("TROCA_COM_MES_PAGO");
  if (atual.plano_id === novoPlanoId && !atual.plano_proximo) throw new Error("MESMO_PLANO");
  const sub = atual.asaas_subscription_id;
  // Na renovação manual não há assinatura para mudar o valor: o próximo mês avulso já sai pelo preço novo.
  const atualizarValor = (valor: number, pendentes: boolean) =>
    sub ? deps.asaas.atualizarValor(sub, valor, { pendentes }) : Promise.resolve();

  if (atual.plano_id === novoPlanoId) {
    // Fica no plano atual: desfaz a descida agendada, sem taxa (a taxa paga não é devolvida, salvo o
    // arrependimento em 7 dias). A mensalidade já gerada tinha sido baixada pela descida: volta junto.
    await atualizarValor(atual.preco_contratado, true);
    await deps.gravar({ plano_proximo: null, preco_proximo: null, plano_proximo_desde: null });
    await cancelarTaxasAbertas(deps, "desfazer a descida");
    return { fatura: null, tipo: "desfeita" };
  }

  const { nome, preco } = await deps.precoDoPlano(novoPlanoId);
  const d = decidirTroca({ precoAtual: atual.preco_contratado, precoNovo: preco });

  if (d.tipo === "subida") {
    // Sem taxa e na hora. O preço novo vem na próxima fatura: a mensalidade em aberto que o
    // Asaas já gerou passa a ter o valor novo (updatePendingPayments ligado; decisão do coordenador na
    // revisão da 16l: a fatura em aberto é a próxima que o personal paga).
    await atualizarValor(preco, true);
    await deps.gravar({ plano_id: novoPlanoId, preco_contratado: preco, plano_proximo: null, preco_proximo: null, plano_proximo_desde: null });
    // A taxa de descida em aberto perde o sentido.
    await cancelarTaxasAbertas(deps, "subida de plano");
    return { fatura: null, tipo: "subida" };
  }

  // Descida: taxa de R$ 10. O plano menor só é agendado quando ela for paga (webhook).
  if (!atual.asaas_customer_id) throw new Error("SEM_ASSINATURA");
  if (atual.plano_proximo === novoPlanoId && atual.plano_proximo_desde) throw new Error("DESCIDA_JA_AGENDADA");
  // Uma taxa por vez: a mesma descida, no mesmo ciclo, reaproveita a fatura.
  const aberta = await deps.taxaDescidaAberta();
  if (aberta?.fatura_url && aberta.plano_id === novoPlanoId && aberta.ciclo_valido_ate === atual.valido_ate) {
    return { fatura: aberta.fatura_url, tipo: "descida" };
  }
  if (!(await deps.reservarTroca())) throw new Error("TROCA_EM_ANDAMENTO");
  try {
    // Outra taxa em aberto (outro plano ou outro ciclo) sai antes: nunca duas.
    if (aberta) await cancelarTaxasAbertas(deps, "nova descida");
    const cobranca = await deps.asaas.criarCobrancaAvulsa({
      customer: atual.asaas_customer_id,
      valor: d.taxa,
      vencimento: hoje,
      descricao: `Taxa de descida para o ${nome}`,
      externalReference: `troca:${deps.uid}:${novoPlanoId}`,
    });
    try {
      await deps.registrarCobranca({
        id: cobranca.id,
        tipo: "troca",
        plano_id: novoPlanoId,
        valor: d.taxa,
        vencimento: hoje,
        status: "PENDENTE",
        ciclo_valido_ate: atual.valido_ate,
        fatura_url: cobranca.invoiceUrl,
      });
    } catch {
      // Sem a linha local a taxa não seria reaproveitada nem reconhecida: cancela no Asaas.
      try {
        await deps.asaas.cancelarCobranca(cobranca.id);
      } catch {
        deps.registrarFalha("asaas: falha ao cancelar a taxa de descida órfã");
      }
      throw new Error("ASSINATURA_NAO_SALVA");
    }
    return { fatura: cobranca.invoiceUrl, tipo: "descida" };
  } finally {
    await deps.liberarTroca().catch(() => deps.registrarFalha("troca de plano: falha ao liberar a trava"));
  }
}

// ---------------------------------------------------------------------------
// Renovação manual: sem renovação automática não existe assinatura no Asaas, só cobranças
// avulsas de 1 mês (tipo "renovacao"). Uma em aberto por vez: a mesma é reaproveitada.
// ---------------------------------------------------------------------------

const mesmoValor = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** Cancela no Asaas e no banco a renovação manual em aberto, se houver. Lança se o Asaas falhar. */
async function cancelarRenovacaoAberta(deps: DepsAssinatura): Promise<void> {
  const aberta = await deps.renovacaoAberta();
  if (!aberta) return;
  await deps.asaas.cancelarCobranca(aberta.id);
  await deps.marcarCobrancaCancelada(aberta.id);
}

/**
 * Cobra 1 mês avulso do plano pelo preço atual dele. Ao ser pago (webhook), o plano vale por mais um mês:
 * a partir do valido_ate se ainda estiver valendo, senão a partir do dia do pagamento.
 * No mês livre, a cobrança vence no dia em que ele acaba.
 */
export async function cobrarMesAvulsoNucleo(
  deps: DepsAssinatura,
  entrada: { planoId: string; conta: { nome: string; cpf: string; email: string }; cpfCnpj: string },
): Promise<{ fatura: string }> {
  const antes = await deps.lerAssinatura();
  if (antes?.asaas_subscription_id) throw new Error("ASSINATURA_EXISTENTE"); // a recorrência já cobra
  exigirPlanoDaRenovacao(antes, entrada.planoId, deps.hoje());
  // Taxa de troca do ciclo em curso em aberto: renovar antes deixaria a taxa sem efeito (fora do ciclo).
  if (antes?.valido_ate && antes.valido_ate >= deps.hoje() && (await deps.trocaAbertaNoCiclo(antes.valido_ate))) {
    throw new Error("TROCA_EM_ABERTO");
  }
  const tabela = await deps.precoDoPlano(entrada.planoId);
  const nome = tabela.nome;
  const preco = precoParaPlano(antes, entrada.planoId, tabela.preco);

  const aberta = await deps.renovacaoAberta();
  if (aberta && aberta.fatura_url && aberta.plano_id === entrada.planoId && mesmoValor(aberta.valor, preco)) {
    return { fatura: aberta.fatura_url };
  }

  const reserva = await deps.reservar(entrada.planoId, preco);
  if (reserva === "existente") throw new Error("ASSINATURA_EXISTENTE");
  if (reserva === "ocupado") throw new Error("ASSINATURA_EM_ANDAMENTO");

  try {
    const atual = await deps.lerAssinatura();
    const hoje = deps.hoje();
    const vigente = !!atual?.valido_ate && atual.valido_ate >= hoje;
    let customer = atual?.asaas_customer_id ?? null;
    const novoCliente = !customer;
    if (!customer) {
      customer = (await deps.asaas.criarCliente({ nome: entrada.conta.nome, cpfCnpj: entrada.cpfCnpj, email: entrada.conta.email })).id;
    }
    // Outra renovação em aberto (outro plano ou preço): sai antes, para nunca haver duas.
    if (aberta) {
      await deps.asaas.cancelarCobranca(aberta.id);
      await deps.marcarCobrancaCancelada(aberta.id);
    }
    const cadastro = await deps.cadastro();
    const vencimento = !vigente && emPeriodoExperiencia(cadastro, hoje) ? somarUmMes(cadastro) : hoje;
    const cobranca = await deps.asaas.criarCobrancaAvulsa({
      customer,
      valor: preco,
      vencimento,
      descricao: `Treinador e Treinados - ${nome} (1 mês)`,
      externalReference: `renovacao:${deps.uid}:${entrada.planoId}`,
    });
    const cancelarOrfa = async () => {
      try {
        await deps.asaas.cancelarCobranca(cobranca.id);
      } catch {
        deps.registrarFalha("asaas: falha ao cancelar a cobrança de renovação órfã");
      }
    };
    try {
      await deps.registrarCobranca({
        id: cobranca.id,
        tipo: "renovacao",
        plano_id: entrada.planoId,
        valor: preco,
        vencimento,
        status: "PENDENTE",
        ciclo_valido_ate: atual?.valido_ate ?? null,
        fatura_url: cobranca.invoiceUrl,
      });
    } catch {
      // Sem a linha local, a cobrança não seria reaproveitada nem bloqueada: cancela no Asaas.
      await cancelarOrfa();
      throw new Error("ASSINATURA_NAO_SALVA");
    }
    try {
      await deps.gravar({
        asaas_customer_id: customer,
        ...(novoCliente ? { cpf_cnpj_cobranca: entrada.cpfCnpj === entrada.conta.cpf ? null : entrada.cpfCnpj } : {}),
        reservado_em: null,
      });
    } catch {
      // A linha local já existe: cancela no Asaas e marca CANCELADA, para não reaproveitar um link morto.
      await cancelarOrfa();
      await deps.marcarCobrancaCancelada(cobranca.id).catch(() => deps.registrarFalha("assinatura: falha ao marcar a renovação órfã"));
      throw new Error("ASSINATURA_NAO_SALVA");
    }
    return { fatura: cobranca.invoiceUrl };
  } catch (e) {
    await deps.liberarReserva().catch(() => deps.registrarFalha("assinatura: falha ao liberar a reserva"));
    throw e;
  }
}

/**
 * Campos gravados em assinaturas ao cancelar a assinatura (a renovação passa a ser manual). Uma descida
 * paga (taxa de R$ 10 paga, com plano_proximo_desde) continua agendada e vale na próxima renovação; uma
 * descida só agendada (sem taxa paga) sai inteira.
 */
export function camposAoCancelarAssinatura(atual: Pick<AssinaturaAtual, "plano_proximo" | "plano_proximo_desde">) {
  return {
    asaas_subscription_id: null,
    fatura_pendente_url: null,
    ...(atual.plano_proximo_desde ? {} : { plano_proximo: null, preco_proximo: null, plano_proximo_desde: null }),
  };
}

/** Plano da próxima renovação: a descida agendada, se houver; senão o plano atual. */
export function planoDaRenovacao(a: Pick<AssinaturaAtual, "plano_id" | "plano_proximo">): string {
  return a.plano_proximo ?? a.plano_id;
}

/**
 * Preço de 1 mês do plano da renovação: o que o personal já tem (preco_proximo da descida, senão
 * preco_contratado). Mudar o preço no admin vale só para quem contrata de novo. Outro plano,
 * ou quem nunca contratou, paga o preço da tabela.
 */
export function precoParaPlano(antes: AssinaturaAtual | null, planoId: string, precoTabela: number): number {
  if (!antes || planoId !== planoDaRenovacao(antes)) return precoTabela;
  return antes.plano_proximo ? (antes.preco_proximo ?? antes.preco_contratado) : antes.preco_contratado;
}

/** Vencido, mas dentro dos 3 dias para regularizar. */
function emRegularizacaoHoje(a: AssinaturaAtual | null, hoje: string): boolean {
  return !!a?.valido_ate && a.valido_ate < hoje && fimRegularizar(a.valido_ate) >= hoje;
}

/**
 * Com o plano valendo, inclusive nos 3 dias para regularizar, só se renova (ou liga a
 * automática) no plano da renovação; mudar é pela troca (descer tem a taxa de R$ 10). Sem isso, renovar
 * um plano menor nos dias de prazo seria uma descida sem taxa e na hora.
 */
function exigirPlanoDaRenovacao(antes: AssinaturaAtual | null, planoId: string, hoje: string) {
  if (antes?.valido_ate && fimRegularizar(antes.valido_ate) >= hoje && planoId !== planoDaRenovacao(antes)) {
    throw new Error("TROCA_PELO_PLANO");
  }
}

/**
 * "Renovar por 1 mês" (janela de renovação). Na renovação automática, abre a fatura em aberto da
 * assinatura (não cria outra cobrança); na manual, cobra 1 mês avulso do plano da renovação.
 */
export async function renovarNucleo(
  deps: DepsAssinatura,
  conta: { nome: string; cpf: string; email: string },
): Promise<{ fatura: string }> {
  const atual = await deps.lerAssinatura();
  if (!atual) throw new Error("RENOVAR_SEM_PLANO");
  if (atual.asaas_subscription_id) {
    const sub = atual.asaas_subscription_id;
    const fatura = (await deps.asaas.cobrancaPendente(sub, "PENDING")) ?? (await deps.asaas.cobrancaPendente(sub, "OVERDUE"));
    if (!fatura) throw new Error("FATURA_INDISPONIVEL");
    return { fatura: fatura.invoiceUrl };
  }
  return cobrarMesAvulsoNucleo(deps, {
    planoId: planoDaRenovacao(atual),
    conta,
    cpfCnpj: atual.cpf_cnpj_cobranca ?? conta.cpf,
  });
}

/**
 * Liga a renovação automática: cria a assinatura no Asaas para o plano da renovação. Com o plano valendo,
 * a primeira fatura vence no fim do mês já pago (valido_ate); vencido, é uma assinatura nova (vence hoje).
 * A renovação manual em aberto é cancelada (assinarNucleo).
 */
export async function ligarRenovacaoAutomaticaNucleo(
  deps: DepsAssinatura,
  conta: { nome: string; cpf: string; email: string },
): Promise<{ fatura: string | null; vigente: boolean; proximoVencimento: string | null }> {
  const atual = await deps.lerAssinatura();
  if (!atual) throw new Error("RENOVAR_SEM_PLANO");
  const vigente = !!atual.valido_ate && atual.valido_ate >= deps.hoje();
  if (atual.asaas_subscription_id) return { fatura: null, vigente, proximoVencimento: vigente ? atual.valido_ate : null };
  const { fatura } = await assinarNucleo(deps, {
    planoId: planoDaRenovacao(atual),
    conta,
    cpfCnpj: atual.cpf_cnpj_cobranca ?? conta.cpf,
  });
  return { fatura, vigente, proximoVencimento: vigente ? atual.valido_ate : null };
}

/**
 * Desliga a renovação automática: cancela a assinatura no Asaas, limpa o id e o link da fatura e marca as
 * mensalidades em aberto como canceladas. Mantém valido_ate (o mês já pago) e a descida agendada, que vale
 * na próxima renovação manual. Sem assinatura, não faz nada.
 */
export async function desligarRenovacaoAutomaticaNucleo(deps: DepsAssinatura): Promise<{ validoAte: string | null; desligou: boolean }> {
  const atual = await deps.lerAssinatura();
  const validoAte = atual?.valido_ate ?? null;
  if (!atual?.asaas_subscription_id) return { validoAte, desligou: false };
  await deps.asaas.cancelarAssinatura(atual.asaas_subscription_id);
  await deps.gravar({ asaas_subscription_id: null, fatura_pendente_url: null });
  if (!(await deps.cancelarMensalidadesAbertas())) {
    deps.registrarFalha("desligar renovação automática: falha ao marcar as cobranças em aberto como canceladas");
  }
  return { validoAte, desligou: true };
}

/**
 * "Desistir da troca": cancela as taxas de troca em aberto (Asaas e banco). O plano atual não muda e a
 * renovação volta a ser permitida (TROCA_EM_ABERTO). Asaas em melhor esforço: uma falha fica no log e a
 * cópia local vira CANCELADA mesmo assim (se a taxa for paga depois, o webhook ainda a trata).
 * Status finais (PAGA, PAGA_FORA_DO_CICLO, CANCELADA) nunca são sobrescritos (marcarCobrancaCancelada).
 */
export async function desistirDaTrocaNucleo(deps: DepsAssinatura): Promise<{ canceladas: number }> {
  const ids = await deps.trocasAbertas();
  for (const id of ids) {
    try {
      await deps.asaas.cancelarCobranca(id);
    } catch {
      deps.registrarFalha(`desistir da troca: falha ao cancelar a taxa ${id} no Asaas`);
    }
    await deps.marcarCobrancaCancelada(id);
  }
  return { canceladas: ids.length };
}
