import { describe, expect, it, vi } from "vitest";
import { criarAssinatura, ErroAsaas } from "@/lib/asaas/cliente";
import { MSG_CPF_RECUSADO, MSG_EMAIL_RECUSADO, MSG_PAGAMENTO_FORA_DO_AR, mensagemFalhaPagamento } from "@/lib/asaas/erros";
import {
  assinarNucleo,
  cobrarMesAvulsoNucleo,
  desistirDaTrocaNucleo,
  desligarRenovacaoAutomaticaNucleo,
  ligarRenovacaoAutomaticaNucleo,
  renovarNucleo,
  trocarPlanoNucleo,
  type AssinaturaAtual,
  type DepsAssinatura,
  type RenovacaoAberta,
  type TaxaDescidaAberta,
} from "@/lib/asaas/servico-assinatura";

const PRECOS: Record<string, { nome: string; preco: number }> = {
  plano1: { nome: "Plano 1", preco: 30 },
  plano2: { nome: "Plano 2", preco: 40 },
  plano3: { nome: "Plano 3", preco: 50 },
};

function criarDeps(
  inicial: AssinaturaAtual | null,
  opc: { reserva?: "ok" | "existente" | "ocupado"; gravarFalha?: boolean | string; registrarFalha?: boolean; cadastro?: string } = {},
) {
  const estado = {
    ass: inicial ? ({ ...inicial } as Record<string, unknown>) : null,
    gravacoes: [] as Record<string, unknown>[],
    chamadas: [] as string[],
    liberou: false,
    cobrancas: [] as unknown[],
    falhas: [] as string[],
    aberta: null as RenovacaoAberta | null,
    assinaturasCriadas: [] as Record<string, unknown>[],
    avulsas: [] as Record<string, unknown>[],
    canceladasLocais: [] as string[],
    trocaAberta: false,
    /** Taxa de descida em aberto lida por taxaDescidaAberta. */
    taxaAberta: null as TaxaDescidaAberta | null,
    reservaTroca: true,
    liberouTroca: 0,
    /** Para cada atualizarValor: atualizou a mensalidade já gerada (updatePendingPayments)? */
    pendentesNoValor: [] as boolean[],
    /** Taxas de troca locais: id -> status (as em aberto são PENDENTE/VENCIDA). */
    trocas: new Map<string, string>(),
    mensalidadesCanceladas: 0,
    mensalidadesFalham: false,
    pendentes: { PENDING: { id: "pay_1", invoiceUrl: "https://fatura.test/1" }, OVERDUE: null } as Record<
      "PENDING" | "OVERDUE",
      { id: string; invoiceUrl: string } | null
    >,
  };
  const deps: DepsAssinatura = {
    uid: "u1",
    hoje: () => "2026-12-12",
    cadastro: async () => opc.cadastro ?? "2026-10-01", // mês livre já acabou
    lerAssinatura: async () => (estado.ass ? ({ ...estado.ass } as AssinaturaAtual) : null),
    precoDoPlano: async (id) => PRECOS[id],
    reservar: async () => opc.reserva ?? "ok",
    liberarReserva: async () => void (estado.liberou = true),
    gravar: async (campos) => {
      const chave = typeof opc.gravarFalha === "string" ? opc.gravarFalha : "asaas_subscription_id";
      if (opc.gravarFalha && chave in campos) throw new Error("Falha ao salvar a assinatura.");
      estado.gravacoes.push(campos);
      estado.ass = { ...(estado.ass ?? {}), ...campos };
    },
    registrarCobranca: async (c) => {
      if (opc.registrarFalha) throw new Error("Falha ao registrar a cobrança.");
      estado.cobrancas.push(c);
    },
    renovacaoAberta: async () => estado.aberta,
    trocaAbertaNoCiclo: async () => estado.trocaAberta || [...estado.trocas.values()].some((st) => st === "PENDENTE" || st === "VENCIDA"),
    trocasAbertas: async () => [...estado.trocas].filter(([, st]) => st === "PENDENTE" || st === "VENCIDA").map(([id]) => id),
    taxaDescidaAberta: async () => estado.taxaAberta,
    reservarTroca: async () => estado.reservaTroca,
    liberarTroca: async () => void estado.liberouTroca++,
    cancelarMensalidadesAbertas: async () => {
      estado.mensalidadesCanceladas++;
      return !estado.mensalidadesFalham;
    },
    marcarCobrancaCancelada: async (id) => {
      estado.canceladasLocais.push(id);
      const st = estado.trocas.get(id);
      if (st === "PENDENTE" || st === "VENCIDA") estado.trocas.set(id, "CANCELADA");
      if (estado.aberta?.id === id) estado.aberta = null;
    },
    asaas: {
      criarCliente: async () => (estado.chamadas.push("criarCliente"), { id: "cus_1" }),
      criarAssinatura: async (d) => (estado.chamadas.push("criarAssinatura"), estado.assinaturasCriadas.push(d), { id: "sub_novo" }),
      atualizarValor: async (id, v, o) => {
        estado.chamadas.push(`atualizarValor:${id}:${v}`);
        estado.pendentesNoValor.push(o?.pendentes ?? true);
      },
      criarCobrancaAvulsa: async (d) => (
        estado.chamadas.push(`cobranca:${d.valor}`), estado.avulsas.push(d), { id: "pay_t", invoiceUrl: "https://fatura.test/t" }
      ),
      cobrancaPendente: async (_id, status = "PENDING") => estado.pendentes[status],
      cancelarAssinatura: async (id) => void estado.chamadas.push(`cancelar:${id}`),
      cancelarCobranca: async (id) => void estado.chamadas.push(`cancelarCobranca:${id}`),
    },
    esperar: async () => undefined,
    registrarFalha: (m) => void estado.falhas.push(m),
  };
  return { estado, deps };
}

const conta = { nome: "Ana", cpf: "52998224725", email: "ana@exemplo.test" };
const ativa = (a: Partial<AssinaturaAtual> = {}): AssinaturaAtual => ({
  plano_id: "plano1",
  preco_contratado: 30,
  valido_ate: "2027-01-12", // 31 dias de ciclo; 31 restantes a partir de 12/12
  plano_proximo: null,
  preco_proximo: null,
  asaas_customer_id: "cus_1",
  asaas_subscription_id: "sub_1",
  ...a,
});

describe("trocarPlanoNucleo (spec 6.18: subida sem taxa, descida com R$ 10)", () => {
  it("subida: vale na hora, sem cobrança; a fatura em aberto já gerada passa ao preço novo (updatePendingPayments)", async () => {
    const { estado, deps } = criarDeps(ativa());
    const r = await trocarPlanoNucleo(deps, "plano3");
    expect(r).toEqual({ fatura: null, tipo: "subida" });
    expect(estado.chamadas).toEqual(["atualizarValor:sub_1:50"]);
    expect(estado.pendentesNoValor).toEqual([true]);
    expect(estado.avulsas).toEqual([]);
    expect(estado.ass).toMatchObject({ plano_id: "plano3", preco_contratado: 50, plano_proximo: null, plano_proximo_desde: null });
  });

  it("subida com descida paga agendada: a mensalidade já baixada volta junto (updatePendingPayments)", async () => {
    const { estado, deps } = criarDeps(ativa({ plano_id: "plano2", preco_contratado: 40, plano_proximo: "plano1", preco_proximo: 30, plano_proximo_desde: "2027-01-13" }));
    await trocarPlanoNucleo(deps, "plano3");
    expect(estado.pendentesNoValor).toEqual([true]);
    expect(estado.ass).toMatchObject({ plano_id: "plano3", plano_proximo: null, preco_proximo: null, plano_proximo_desde: null });
  });

  it("subida cancela a taxa de descida em aberto", async () => {
    const { estado, deps } = criarDeps(ativa({ plano_id: "plano2", preco_contratado: 40 }));
    estado.trocas.set("pay_desc", "PENDENTE");
    await trocarPlanoNucleo(deps, "plano3");
    expect(estado.chamadas).toContain("cancelarCobranca:pay_desc");
    expect(estado.trocas.get("pay_desc")).toBe("CANCELADA");
  });

  it("descida: cria a taxa de R$ 10 e não muda plano, preço nem a assinatura até ela ser paga", async () => {
    const { estado, deps } = criarDeps(ativa({ plano_id: "plano3", preco_contratado: 50 }));
    const r = await trocarPlanoNucleo(deps, "plano1");
    expect(r).toEqual({ fatura: "https://fatura.test/t", tipo: "descida" });
    expect(estado.chamadas).toEqual(["cobranca:10"]);
    expect(estado.avulsas[0]).toMatchObject({ valor: 10, externalReference: "troca:u1:plano1", vencimento: "2026-12-12" });
    expect(estado.gravacoes).toEqual([]);
    expect(estado.cobrancas).toEqual([
      expect.objectContaining({ id: "pay_t", tipo: "troca", plano_id: "plano1", valor: 10, status: "PENDENTE", ciclo_valido_ate: "2027-01-12", fatura_url: "https://fatura.test/t" }),
    ]);
    expect(estado.liberouTroca).toBe(1);
  });

  it("descida: a mesma taxa em aberto (mesmo plano e ciclo) é reaproveitada, sem nova cobrança", async () => {
    const { estado, deps } = criarDeps(ativa({ plano_id: "plano3", preco_contratado: 50 }));
    estado.taxaAberta = { id: "pay_old", plano_id: "plano1", valor: 10, fatura_url: "https://fatura.test/old", ciclo_valido_ate: "2027-01-12" };
    expect(await trocarPlanoNucleo(deps, "plano1")).toEqual({ fatura: "https://fatura.test/old", tipo: "descida" });
    expect(estado.avulsas).toEqual([]);
  });

  it("descida para outro plano com taxa em aberto: cancela a antiga e cria uma nova (nunca duas)", async () => {
    const { estado, deps } = criarDeps(ativa({ plano_id: "plano3", preco_contratado: 50 }));
    estado.taxaAberta = { id: "pay_old", plano_id: "plano2", valor: 10, fatura_url: "https://fatura.test/old", ciclo_valido_ate: "2027-01-12" };
    estado.trocas.set("pay_old", "PENDENTE");
    await trocarPlanoNucleo(deps, "plano1");
    expect(estado.chamadas).toEqual(["cancelarCobranca:pay_old", "cobranca:10"]);
    expect(estado.trocas.get("pay_old")).toBe("CANCELADA");
  });

  it("clique duplo: sem a trava, recusa antes de chamar o Asaas", async () => {
    const { estado, deps } = criarDeps(ativa({ plano_id: "plano3", preco_contratado: 50 }));
    estado.reservaTroca = false;
    await expect(trocarPlanoNucleo(deps, "plano1")).rejects.toThrow("TROCA_EM_ANDAMENTO");
    expect(estado.avulsas).toEqual([]);
  });

  it("falha ao registrar a taxa: cancela no Asaas e solta a trava", async () => {
    const { estado, deps } = criarDeps(ativa({ plano_id: "plano3", preco_contratado: 50 }), { registrarFalha: true });
    await expect(trocarPlanoNucleo(deps, "plano1")).rejects.toThrow("ASSINATURA_NAO_SALVA");
    expect(estado.chamadas).toEqual(["cobranca:10", "cancelarCobranca:pay_t"]);
    expect(estado.liberouTroca).toBe(1);
  });

  it("a mesma descida já paga e agendada: recusa", async () => {
    const { deps } = criarDeps(ativa({ plano_id: "plano3", preco_contratado: 50, plano_proximo: "plano1", preco_proximo: 30, plano_proximo_desde: "2027-01-13" }));
    await expect(trocarPlanoNucleo(deps, "plano1")).rejects.toThrow("DESCIDA_JA_AGENDADA");
  });

  it("voltar ao plano atual desfaz a descida agendada, sem taxa, e volta a mensalidade já gerada", async () => {
    const { estado, deps } = criarDeps(ativa({ plano_id: "plano3", preco_contratado: 50, plano_proximo: "plano1", preco_proximo: 30, plano_proximo_desde: "2027-01-13" }));
    expect(await trocarPlanoNucleo(deps, "plano3")).toEqual({ fatura: null, tipo: "desfeita" });
    expect(estado.chamadas).toEqual(["atualizarValor:sub_1:50"]);
    expect(estado.pendentesNoValor).toEqual([true]);
    expect(estado.gravacoes).toEqual([{ plano_proximo: null, preco_proximo: null, plano_proximo_desde: null }]);
  });

  it("sem assinatura ativa, vencido (mesmo nos dias para regularizar) ou mesmo plano: erros com código", async () => {
    await expect(trocarPlanoNucleo(criarDeps(null).deps, "plano2")).rejects.toThrow("SEM_ASSINATURA");
    await expect(trocarPlanoNucleo(criarDeps(ativa({ valido_ate: null })).deps, "plano2")).rejects.toThrow("SEM_ASSINATURA");
    await expect(trocarPlanoNucleo(criarDeps(ativa({ valido_ate: "2026-12-11" })).deps, "plano2")).rejects.toThrow("SEM_ASSINATURA");
    await expect(trocarPlanoNucleo(criarDeps(ativa()).deps, "plano1")).rejects.toThrow("MESMO_PLANO");
  });
});

describe("assinarNucleo", () => {
  it("reserva, cria cliente e assinatura, grava e guarda o link da fatura", async () => {
    const { estado, deps } = criarDeps(null);
    const r = await assinarNucleo(deps, { planoId: "plano1", conta, cpfCnpj: conta.cpf });
    expect(r.fatura).toBe("https://fatura.test/1");
    expect(estado.chamadas).toEqual(["criarCliente", "criarAssinatura"]);
    expect(estado.ass).toMatchObject({
      plano_id: "plano1",
      preco_contratado: 30,
      valido_ate: null,
      asaas_subscription_id: "sub_novo",
      reservado_em: null,
      fatura_pendente_url: "https://fatura.test/1",
    });
  });

  it("assinatura existente (ativa ou pendente) é recusada antes de chamar o Asaas", async () => {
    const pendente = criarDeps(ativa({ valido_ate: null }));
    await expect(assinarNucleo(pendente.deps, { planoId: "plano2", conta, cpfCnpj: conta.cpf })).rejects.toThrow("ASSINATURA_EXISTENTE");
    expect(pendente.estado.chamadas).toEqual([]);
    const corrida = criarDeps(null, { reserva: "existente" });
    await expect(assinarNucleo(corrida.deps, { planoId: "plano2", conta, cpfCnpj: conta.cpf })).rejects.toThrow("ASSINATURA_EXISTENTE");
    expect(corrida.estado.chamadas).toEqual([]);
  });

  it("clique duplo: a segunda chamada encontra a reserva e não chama o Asaas", async () => {
    const { estado, deps } = criarDeps(null, { reserva: "ocupado" });
    await expect(assinarNucleo(deps, { planoId: "plano1", conta, cpfCnpj: conta.cpf })).rejects.toThrow("ASSINATURA_EM_ANDAMENTO");
    expect(estado.chamadas).toEqual([]);
  });

  it("falha ao gravar depois de criar no Asaas: cancela a assinatura criada e solta a reserva", async () => {
    const { estado, deps } = criarDeps(null, { gravarFalha: true });
    await expect(assinarNucleo(deps, { planoId: "plano1", conta, cpfCnpj: conta.cpf })).rejects.toThrow("ASSINATURA_NAO_SALVA");
    expect(estado.chamadas).toEqual(["criarCliente", "criarAssinatura", "cancelar:sub_novo"]);
    expect(estado.liberou).toBe(true);
  });

  it("erro do Asaas ao criar: solta a reserva e repassa o erro", async () => {
    const { estado, deps } = criarDeps(null);
    deps.asaas.criarCliente = async () => {
      throw new ErroAsaas(400, "invalid_cpfCnpj", "CPF inválido");
    };
    await expect(assinarNucleo(deps, { planoId: "plano1", conta, cpfCnpj: conta.cpf })).rejects.toBeInstanceOf(ErroAsaas);
    expect(estado.liberou).toBe(true);
  });

  it("plano ainda valendo sem assinatura: assinar outro plano é recusado (mudar é pela troca, com a taxa)", async () => {
    const { estado, deps } = criarDeps(ativa({ plano_id: "plano1", preco_contratado: 30, asaas_subscription_id: null }));
    await expect(assinarNucleo(deps, { planoId: "plano3", conta, cpfCnpj: conta.cpf })).rejects.toThrow("TROCA_PELO_PLANO");
    expect(estado.chamadas).toEqual([]);
  });

  it("plano ainda valendo, mesmo plano: liga a recorrência pelo preço contratado (não o da tabela)", async () => {
    const { estado, deps } = criarDeps(ativa({ plano_id: "plano1", preco_contratado: 25, asaas_subscription_id: null }));
    await assinarNucleo(deps, { planoId: "plano1", conta, cpfCnpj: conta.cpf });
    expect(estado.assinaturasCriadas[0]).toMatchObject({ valor: 25, proximoVencimento: "2027-01-12" });
  });
});

describe("assinar durante o mês livre (fetch falso)", () => {
  function comFetchFalso(cadastro: string, hoje: string) {
    const corpos: Record<string, unknown>[] = [];
    const f = (async (_url: string, init?: { body?: string }) => {
      corpos.push(JSON.parse(init?.body ?? "{}"));
      return { ok: true, status: 200, json: async () => ({ id: "sub_f" }) };
    }) as unknown as typeof fetch;
    const { estado, deps } = criarDeps(null);
    deps.hoje = () => hoje;
    deps.cadastro = async () => cadastro;
    deps.asaas.criarAssinatura = (d) => criarAssinatura(d, { fetch: f, url: "https://asaas.test/v3", chave: "k" });
    return { estado, deps, corpos };
  }

  it("no mês livre, o primeiro vencimento é o dia em que o mês livre acaba", async () => {
    const { deps, corpos } = comFetchFalso("2026-12-01", "2026-12-12");
    await assinarNucleo(deps, { planoId: "plano1", conta, cpfCnpj: conta.cpf });
    expect(corpos[0]).toMatchObject({ nextDueDate: "2027-01-01", value: 30 });
  });

  it("cadastro em 31/01: o mês livre acaba em 28/02", async () => {
    const { deps, corpos } = comFetchFalso("2027-01-31", "2027-02-10");
    await assinarNucleo(deps, { planoId: "plano1", conta, cpfCnpj: conta.cpf });
    expect(corpos[0]).toMatchObject({ nextDueDate: "2027-02-28" });
  });

  it("depois do mês livre, o vencimento é hoje", async () => {
    const { deps, corpos } = comFetchFalso("2026-10-01", "2026-12-12");
    await assinarNucleo(deps, { planoId: "plano1", conta, cpfCnpj: conta.cpf });
    expect(corpos[0]).toMatchObject({ nextDueDate: "2026-12-12" });
  });

  it("no último dia livre ainda é mês livre; no dia seguinte já não", async () => {
    const a = comFetchFalso("2026-12-01", "2026-12-31");
    await assinarNucleo(a.deps, { planoId: "plano1", conta, cpfCnpj: conta.cpf });
    expect(a.corpos[0]).toMatchObject({ nextDueDate: "2027-01-01" });
    const b = comFetchFalso("2026-12-01", "2027-01-01");
    await assinarNucleo(b.deps, { planoId: "plano1", conta, cpfCnpj: conta.cpf });
    expect(b.corpos[0]).toMatchObject({ nextDueDate: "2027-01-01" });
  });
});

const manual = (a: Partial<AssinaturaAtual> = {}): AssinaturaAtual => ativa({ asaas_subscription_id: null, ...a });

describe("renovação manual: cobrarMesAvulsoNucleo (16j)", () => {
  it("contratar sem renovação automática: cria cliente e 1 cobrança avulsa (nunca assinatura) e registra a renovação", async () => {
    const { estado, deps } = criarDeps(null);
    const r = await cobrarMesAvulsoNucleo(deps, { planoId: "plano2", conta, cpfCnpj: conta.cpf });
    expect(r.fatura).toBe("https://fatura.test/t");
    expect(estado.chamadas).toEqual(["criarCliente", "cobranca:40"]);
    expect(estado.avulsas[0]).toMatchObject({ customer: "cus_1", valor: 40, vencimento: "2026-12-12", externalReference: "renovacao:u1:plano2" });
    expect(estado.cobrancas).toEqual([
      {
        id: "pay_t", tipo: "renovacao", plano_id: "plano2", valor: 40, vencimento: "2026-12-12", status: "PENDENTE",
        ciclo_valido_ate: null, fatura_url: "https://fatura.test/t",
      },
    ]);
    expect(estado.ass).toMatchObject({ asaas_customer_id: "cus_1", cpf_cnpj_cobranca: null, reservado_em: null });
    expect(estado.ass).not.toHaveProperty("asaas_subscription_id");
    expect(estado.ass).not.toHaveProperty("valido_ate"); // o plano só vale depois do pagamento (webhook)
  });

  it("no mês livre, a cobrança vence no dia em que o mês livre acaba", async () => {
    const { estado, deps } = criarDeps(null, { cadastro: "2026-12-01" });
    await cobrarMesAvulsoNucleo(deps, { planoId: "plano1", conta, cpfCnpj: conta.cpf });
    expect(estado.avulsas[0]).toMatchObject({ vencimento: "2027-01-01" });
  });

  it("renovação em aberto do mesmo plano e preço: reaproveita o link sem chamar o Asaas", async () => {
    const { estado, deps } = criarDeps(manual({ valido_ate: "2026-12-01" }));
    estado.aberta = { id: "pay_velha", plano_id: "plano1", valor: 30, fatura_url: "https://fatura.test/velha" };
    const r = await cobrarMesAvulsoNucleo(deps, { planoId: "plano1", conta, cpfCnpj: conta.cpf });
    expect(r.fatura).toBe("https://fatura.test/velha");
    expect(estado.chamadas).toEqual([]);
    expect(estado.cobrancas).toEqual([]);
  });

  it("renovação em aberto de outro plano: cancela a antiga (Asaas e banco) antes de criar a nova", async () => {
    const { estado, deps } = criarDeps(manual({ valido_ate: "2026-12-01" }));
    estado.aberta = { id: "pay_velha", plano_id: "plano1", valor: 30, fatura_url: "https://fatura.test/velha" };
    await cobrarMesAvulsoNucleo(deps, { planoId: "plano3", conta, cpfCnpj: conta.cpf });
    expect(estado.chamadas).toEqual(["cancelarCobranca:pay_velha", "cobranca:50"]);
    expect(estado.canceladasLocais).toEqual(["pay_velha"]);
  });

  it("falha ao registrar a cobrança: cancela a avulsa no Asaas, solta a reserva e avisa sem cobrar", async () => {
    const { estado, deps } = criarDeps(manual({ valido_ate: "2026-12-01" }), { registrarFalha: true });
    await expect(cobrarMesAvulsoNucleo(deps, { planoId: "plano1", conta, cpfCnpj: conta.cpf })).rejects.toThrow("ASSINATURA_NAO_SALVA");
    expect(estado.chamadas).toEqual(["cobranca:30", "cancelarCobranca:pay_t"]);
    expect(estado.liberou).toBe(true);
  });

  it("com renovação automática (assinatura no Asaas) não cria cobrança avulsa", async () => {
    const { estado, deps } = criarDeps(ativa());
    await expect(cobrarMesAvulsoNucleo(deps, { planoId: "plano1", conta, cpfCnpj: conta.cpf })).rejects.toThrow("ASSINATURA_EXISTENTE");
    expect(estado.chamadas).toEqual([]);
  });
});

describe("renovarNucleo (botão Renovar por 1 mês)", () => {
  it("manual: cobra o plano atual pelo preço atual, reaproveitando o cliente", async () => {
    const { estado, deps } = criarDeps(manual({ valido_ate: "2026-12-01" }));
    const r = await renovarNucleo(deps, conta);
    expect(r.fatura).toBe("https://fatura.test/t");
    expect(estado.chamadas).toEqual(["cobranca:30"]);
    expect(estado.cobrancas[0]).toMatchObject({ tipo: "renovacao", plano_id: "plano1", ciclo_valido_ate: "2026-12-01" });
  });

  it("manual com descida agendada: renova já no plano novo", async () => {
    const { estado, deps } = criarDeps(manual({ plano_id: "plano3", preco_contratado: 50, plano_proximo: "plano1", preco_proximo: 30 }));
    await renovarNucleo(deps, conta);
    expect(estado.avulsas[0]).toMatchObject({ valor: 30, externalReference: "renovacao:u1:plano1" });
  });

  it("automática: abre a fatura em aberto da assinatura (ou a atrasada), sem criar outra cobrança", async () => {
    const c1 = criarDeps(ativa({ valido_ate: "2026-12-01" }));
    expect((await renovarNucleo(c1.deps, conta)).fatura).toBe("https://fatura.test/1");
    const c2 = criarDeps(ativa({ valido_ate: "2026-12-01" }));
    c2.estado.pendentes = { PENDING: null, OVERDUE: { id: "pay_atrasada", invoiceUrl: "https://fatura.test/atrasada" } };
    expect((await renovarNucleo(c2.deps, conta)).fatura).toBe("https://fatura.test/atrasada");
    expect(c2.estado.chamadas).toEqual([]);
    const c3 = criarDeps(ativa({ valido_ate: "2026-12-01" }));
    c3.estado.pendentes = { PENDING: null, OVERDUE: null };
    await expect(renovarNucleo(c3.deps, conta)).rejects.toThrow("FATURA_INDISPONIVEL");
  });

  it("sem plano contratado: erro com código", async () => {
    await expect(renovarNucleo(criarDeps(null).deps, conta)).rejects.toThrow("RENOVAR_SEM_PLANO");
  });
});

describe("ligarRenovacaoAutomaticaNucleo", () => {
  it("plano valendo: cria a assinatura com a primeira fatura no fim do mês pago e cancela a renovação manual em aberto", async () => {
    const { estado, deps } = criarDeps(manual({ valido_ate: "2026-12-20" }));
    estado.aberta = { id: "pay_ren", plano_id: "plano1", valor: 30, fatura_url: "https://fatura.test/ren" };
    const r = await ligarRenovacaoAutomaticaNucleo(deps, conta);
    expect(r).toMatchObject({ vigente: true, proximoVencimento: "2026-12-20" });
    expect(estado.assinaturasCriadas[0]).toMatchObject({ customer: "cus_1", valor: 30, proximoVencimento: "2026-12-20" });
    expect(estado.ass).toMatchObject({ plano_id: "plano1", valido_ate: "2026-12-20", asaas_subscription_id: "sub_novo" });
    expect(estado.chamadas).toContain("cancelarCobranca:pay_ren");
    expect(estado.canceladasLocais).toEqual(["pay_ren"]);
    // Com o plano valendo não é uma contratação nova: não abre prazo de arrependimento.
    expect(estado.ass!.arrependimento_desde ?? null).toBeNull();
  });

  it("plano vencido: assinatura nova, com a primeira fatura hoje", async () => {
    const { estado, deps } = criarDeps(manual({ valido_ate: "2026-12-01" }));
    const r = await ligarRenovacaoAutomaticaNucleo(deps, conta);
    expect(r).toMatchObject({ vigente: false, fatura: "https://fatura.test/1" });
    expect(estado.assinaturasCriadas[0]).toMatchObject({ proximoVencimento: "2026-12-12" });
    // Contratação nova (nada pago ainda): o prazo de arrependimento começa hoje (16e).
    expect(estado.ass!.arrependimento_desde).toBe("2026-12-12");
  });

  it("já ligada: não chama o Asaas", async () => {
    const { estado, deps } = criarDeps(ativa());
    await ligarRenovacaoAutomaticaNucleo(deps, conta);
    expect(estado.chamadas).toEqual([]);
  });
});

describe("trocarPlanoNucleo na renovação manual", () => {
  it("descida cobra a taxa de R$ 10 por cobrança avulsa; nada muda até ela ser paga", async () => {
    const { estado, deps } = criarDeps(manual({ plano_id: "plano3", preco_contratado: 50 }));
    const r = await trocarPlanoNucleo(deps, "plano1");
    expect(r.fatura).toBe("https://fatura.test/t");
    expect(estado.cobrancas[0]).toMatchObject({ tipo: "troca", plano_id: "plano1", valor: 10, ciclo_valido_ate: "2027-01-12" });
    expect(estado.gravacoes).toEqual([]);
  });

  it("subida vale na hora, sem Asaas: a próxima renovação já sai pelo preço novo", async () => {
    const { estado, deps } = criarDeps(manual());
    expect(await trocarPlanoNucleo(deps, "plano3")).toEqual({ fatura: null, tipo: "subida" });
    expect(estado.chamadas).toEqual([]);
    expect(estado.ass).toMatchObject({ plano_id: "plano3", preco_contratado: 50 });
    await renovarNucleo(deps, conta);
    expect(estado.avulsas[0]).toMatchObject({ valor: 50, externalReference: "renovacao:u1:plano3" });
  });
});

describe("correção 1 da 16j: preço, plano da renovação e troca", () => {
  it("R1: a renovação manual cobra o preço que o personal já tem, não o da tabela", async () => {
    const { estado, deps } = criarDeps(manual({ valido_ate: "2026-12-01", preco_contratado: 25 }));
    await renovarNucleo(deps, conta);
    expect(estado.avulsas[0]).toMatchObject({ valor: 25, externalReference: "renovacao:u1:plano1" });
    expect(estado.cobrancas[0]).toMatchObject({ valor: 25 });
  });

  it("R1: outro plano (plano vencido) paga o preço da tabela", async () => {
    const { estado, deps } = criarDeps(manual({ valido_ate: "2026-12-01", preco_contratado: 25 }));
    await cobrarMesAvulsoNucleo(deps, { planoId: "plano2", conta, cpfCnpj: conta.cpf });
    expect(estado.avulsas[0]).toMatchObject({ valor: 40 });
  });

  it("R3: com o plano valendo, cobrar outro plano é recusado antes de chamar o Asaas", async () => {
    const { estado, deps } = criarDeps(manual());
    await expect(cobrarMesAvulsoNucleo(deps, { planoId: "plano3", conta, cpfCnpj: conta.cpf })).rejects.toThrow("TROCA_PELO_PLANO");
    await expect(cobrarMesAvulsoNucleo(deps, { planoId: "plano1", conta, cpfCnpj: conta.cpf })).resolves.toMatchObject({ fatura: "https://fatura.test/t" });
    expect(estado.chamadas).toEqual(["cobranca:30"]);
  });

  it("R3: com descida agendada e plano valendo, só o plano da descida pode ser renovado", async () => {
    const { deps } = criarDeps(manual({ plano_id: "plano3", preco_contratado: 50, plano_proximo: "plano1", preco_proximo: 30 }));
    await expect(cobrarMesAvulsoNucleo(deps, { planoId: "plano3", conta, cpfCnpj: conta.cpf })).rejects.toThrow("TROCA_PELO_PLANO");
  });

  it("taxa de troca do ciclo em curso em aberto: renovar antes é recusado", async () => {
    const { estado, deps } = criarDeps(manual());
    estado.trocaAberta = true;
    await expect(renovarNucleo(deps, conta)).rejects.toThrow("TROCA_EM_ABERTO");
    expect(estado.chamadas).toEqual([]);
  });

  it("R3: qualquer troca cancela a renovação manual em aberto (Asaas e banco)", async () => {
    for (const novo of ["plano1", "plano3"]) {
      const { estado, deps } = criarDeps(manual({ plano_id: "plano2", preco_contratado: 40 }));
      estado.aberta = { id: "pay_ren", plano_id: "plano2", valor: 40, fatura_url: "https://fatura.test/ren" };
      await trocarPlanoNucleo(deps, novo);
      expect(estado.chamadas).toContain("cancelarCobranca:pay_ren");
      expect(estado.canceladasLocais).toEqual(["pay_ren"]);
    }
  });

  it("R3: falha ao cancelar a renovação em aberto não desfaz a troca; fica no log", async () => {
    const { estado, deps } = criarDeps(manual({ plano_id: "plano3", preco_contratado: 50 }));
    estado.aberta = { id: "pay_ren", plano_id: "plano3", valor: 50, fatura_url: null };
    deps.asaas.cancelarCobranca = async () => {
      throw new Error("fetch failed");
    };
    expect((await trocarPlanoNucleo(deps, "plano1")).tipo).toBe("descida");
    expect(estado.falhas.join(" ")).toContain("renovação manual em aberto");
  });

  it("próximo mês já pago em outro plano (plano_proximo_desde): a troca espera", async () => {
    const { estado, deps } = criarDeps(manual({ plano_id: "plano3", valido_ate: "2027-02-12", plano_proximo: "plano1", preco_proximo: 30, plano_proximo_desde: "2027-01-13" }));
    await expect(trocarPlanoNucleo(deps, "plano2")).rejects.toThrow("TROCA_COM_MES_PAGO");
    expect(estado.chamadas).toEqual([]);
  });

  it("falha ao gravar depois de registrar a renovação: cancela no Asaas e marca a linha local CANCELADA", async () => {
    const { estado, deps } = criarDeps(manual({ valido_ate: "2026-12-01" }), { gravarFalha: "asaas_customer_id" });
    await expect(renovarNucleo(deps, conta)).rejects.toThrow("ASSINATURA_NAO_SALVA");
    expect(estado.chamadas).toEqual(["cobranca:30", "cancelarCobranca:pay_t"]);
    expect(estado.canceladasLocais).toEqual(["pay_t"]);
    expect(estado.liberou).toBe(true);
  });
});

describe("desligarRenovacaoAutomaticaNucleo", () => {
  it("cancela a assinatura, limpa o id e o link, cancela as mensalidades em aberto e mantém o mês pago e a descida", async () => {
    const { estado, deps } = criarDeps(ativa({ plano_id: "plano3", preco_contratado: 50, plano_proximo: "plano1", preco_proximo: 30 }));
    const r = await desligarRenovacaoAutomaticaNucleo(deps);
    expect(r).toEqual({ validoAte: "2027-01-12", desligou: true });
    expect(estado.chamadas).toEqual(["cancelar:sub_1"]);
    expect(estado.gravacoes).toEqual([{ asaas_subscription_id: null, fatura_pendente_url: null }]);
    expect(estado.ass).toMatchObject({ valido_ate: "2027-01-12", plano_proximo: "plano1", preco_proximo: 30 });
    expect(estado.mensalidadesCanceladas).toBe(1);
  });

  it("sem assinatura: não faz nada", async () => {
    const { estado, deps } = criarDeps(manual());
    expect(await desligarRenovacaoAutomaticaNucleo(deps)).toEqual({ validoAte: "2027-01-12", desligou: false });
    expect(estado.chamadas).toEqual([]);
    expect(estado.gravacoes).toEqual([]);
  });

  it("falha no Asaas: lança e nada muda no banco", async () => {
    const { estado, deps } = criarDeps(ativa());
    deps.asaas.cancelarAssinatura = async () => {
      throw new Error("fetch failed");
    };
    await expect(desligarRenovacaoAutomaticaNucleo(deps)).rejects.toThrow();
    expect(estado.gravacoes).toEqual([]);
  });

  it("falha ao marcar as mensalidades: desliga mesmo assim e registra no log", async () => {
    const { estado, deps } = criarDeps(ativa());
    estado.mensalidadesFalham = true;
    expect((await desligarRenovacaoAutomaticaNucleo(deps)).desligou).toBe(true);
    expect(estado.falhas.join(" ")).toContain("desligar renovação automática");
  });
});

describe("desistirDaTrocaNucleo (correção 2 da 16j)", () => {
  it("taxa de descida abandonada: desistir cancela a taxa (Asaas e banco), o plano fica e Renovar volta a funcionar", async () => {
    const { estado, deps } = criarDeps(manual({ plano_id: "plano3", preco_contratado: 50 }));
    await trocarPlanoNucleo(deps, "plano1"); // cria a taxa (pay_t) e não muda o plano
    estado.trocas.set("pay_t", "PENDENTE");
    await expect(renovarNucleo(deps, conta)).rejects.toThrow("TROCA_EM_ABERTO");
    await expect(trocarPlanoNucleo(deps, "plano3")).rejects.toThrow("MESMO_PLANO"); // por isso a saída nova

    estado.chamadas = [];
    expect(await desistirDaTrocaNucleo(deps)).toEqual({ canceladas: 1 });
    expect(estado.chamadas).toEqual(["cancelarCobranca:pay_t"]);
    expect(estado.trocas.get("pay_t")).toBe("CANCELADA");
    expect(estado.ass).toMatchObject({ plano_id: "plano3", preco_contratado: 50, valido_ate: "2027-01-12", plano_proximo: null });

    const r = await renovarNucleo(deps, conta);
    expect(r.fatura).toBe("https://fatura.test/t");
  });

  it("nunca sobrescreve status final e cancela também a taxa vencida", async () => {
    const { estado, deps } = criarDeps(manual());
    estado.trocas.set("pay_paga", "PAGA");
    estado.trocas.set("pay_fora", "PAGA_FORA_DO_CICLO");
    estado.trocas.set("pay_vencida", "VENCIDA");
    expect(await desistirDaTrocaNucleo(deps)).toEqual({ canceladas: 1 });
    expect(estado.chamadas).toEqual(["cancelarCobranca:pay_vencida"]);
    expect(Object.fromEntries(estado.trocas)).toEqual({ pay_paga: "PAGA", pay_fora: "PAGA_FORA_DO_CICLO", pay_vencida: "CANCELADA" });
  });

  it("falha no Asaas: registra no log com o id e cancela a cópia local mesmo assim", async () => {
    const { estado, deps } = criarDeps(manual());
    estado.trocas.set("pay_t", "PENDENTE");
    deps.asaas.cancelarCobranca = async () => {
      throw new Error("fetch failed");
    };
    expect(await desistirDaTrocaNucleo(deps)).toEqual({ canceladas: 1 });
    expect(estado.trocas.get("pay_t")).toBe("CANCELADA");
    expect(estado.falhas.join(" ")).toContain("pay_t");
  });

  it("sem taxa em aberto: não faz nada", async () => {
    const { estado, deps } = criarDeps(manual());
    expect(await desistirDaTrocaNucleo(deps)).toEqual({ canceladas: 0 });
    expect(estado.chamadas).toEqual([]);
    expect(estado.gravacoes).toEqual([]);
  });
});

describe("mensagemFalhaPagamento", () => {
  it("mapeia CPF/CNPJ e e-mail recusados; o resto vira a mensagem genérica; nada cru", () => {
    const log = vi.fn();
    expect(mensagemFalhaPagamento(new ErroAsaas(400, "invalid_cpfCnpj", "O CPF/CNPJ 529.982.247-25 é inválido."), log)).toBe(MSG_CPF_RECUSADO);
    expect(mensagemFalhaPagamento(new ErroAsaas(400, "invalid_email", "O email ana@x é inválido."), log)).toBe(MSG_EMAIL_RECUSADO);
    expect(mensagemFalhaPagamento(new ErroAsaas(400, "invalid_value", "O valor não pode ser menor que R$ 5,00."), log)).toBe(MSG_PAGAMENTO_FORA_DO_AR);
    expect(mensagemFalhaPagamento(new ErroAsaas(500, "", ""), log)).toBe(MSG_PAGAMENTO_FORA_DO_AR);
    expect(mensagemFalhaPagamento(new TypeError("fetch failed"), log)).toBe(MSG_PAGAMENTO_FORA_DO_AR);
    expect(mensagemFalhaPagamento(new TypeError("Cannot read properties of null"), log)).toBe(MSG_PAGAMENTO_FORA_DO_AR);
    expect(mensagemFalhaPagamento("algo", log)).toBe(MSG_PAGAMENTO_FORA_DO_AR);
    // nenhum log leva CPF, e-mail nem a descrição do Asaas
    const tudo = JSON.stringify(log.mock.calls);
    expect(tudo).not.toMatch(/529|ana@|inválido/);
  });

  it("códigos do app viram as mensagens próprias", () => {
    expect(mensagemFalhaPagamento(new Error("ASSINATURA_EXISTENTE"), vi.fn())).toContain("Meu plano");
    expect(mensagemFalhaPagamento(new Error("ASSINATURA_EM_ANDAMENTO"), vi.fn())).toContain("Aguarde");
    expect(mensagemFalhaPagamento(new Error("ASSINATURA_NAO_SALVA"), vi.fn())).toContain("nada foi cobrado");
    expect(mensagemFalhaPagamento(new Error("PAGAMENTO_INDISPONIVEL"), vi.fn())).toContain("indisponíveis");
  });
});

describe("3 dias para regularizar (revisão da 16l: C1 e I1)", () => {
  // hoje = 2026-12-12; venceu em 2026-12-10 (prazo até 2026-12-13).
  const emPrazo = (a: Partial<AssinaturaAtual> = {}) => manual({ plano_id: "plano3", preco_contratado: 50, valido_ate: "2026-12-10", ...a });

  it("C1: renovar um plano menor nos dias de prazo é recusado (seria uma descida sem a taxa); o mesmo plano renova", async () => {
    const a = criarDeps(emPrazo());
    await expect(cobrarMesAvulsoNucleo(a.deps, { planoId: "plano1", conta, cpfCnpj: conta.cpf })).rejects.toThrow("TROCA_PELO_PLANO");
    expect(a.estado.chamadas).toEqual([]);
    const b = criarDeps(emPrazo());
    await cobrarMesAvulsoNucleo(b.deps, { planoId: "plano3", conta, cpfCnpj: conta.cpf });
    expect(b.estado.chamadas).toEqual(["cobranca:50"]);
  });

  it("C1: com a descida paga agendada, renovar nos dias de prazo é pelo plano menor (o da renovação)", async () => {
    const { estado, deps } = criarDeps(emPrazo({ plano_proximo: "plano1", preco_proximo: 30, plano_proximo_desde: "2026-12-11" }));
    await cobrarMesAvulsoNucleo(deps, { planoId: "plano1", conta, cpfCnpj: conta.cpf });
    expect(estado.chamadas).toEqual(["cobranca:30"]);
  });

  it("C1: passados os 3 dias, qualquer plano pode ser contratado de novo", async () => {
    const { estado, deps } = criarDeps(emPrazo({ valido_ate: "2026-12-08" }));
    await cobrarMesAvulsoNucleo(deps, { planoId: "plano1", conta, cpfCnpj: conta.cpf });
    expect(estado.chamadas).toEqual(["cobranca:30"]);
  });

  it("I1: ligar a automática (ou Assinar com a caixa) nos dias de prazo não trata o plano como vencido: pede para regularizar antes", async () => {
    const a = criarDeps(emPrazo());
    await expect(ligarRenovacaoAutomaticaNucleo(a.deps, conta)).rejects.toThrow("REGULARIZAR_ANTES");
    expect(a.estado.chamadas).toEqual([]);
    expect(a.estado.assinaturasCriadas).toEqual([]);
    expect(a.estado.ass).toMatchObject({ valido_ate: "2026-12-10", plano_id: "plano3" });
    expect(a.estado.ass!.arrependimento_desde ?? null).toBeNull();
    const b = criarDeps(emPrazo());
    await expect(assinarNucleo(b.deps, { planoId: "plano3", conta, cpfCnpj: conta.cpf })).rejects.toThrow("REGULARIZAR_ANTES");
    await expect(assinarNucleo(b.deps, { planoId: "plano1", conta, cpfCnpj: conta.cpf })).rejects.toThrow("TROCA_PELO_PLANO");
    expect(b.estado.gravacoes).toEqual([]);
  });

  it("I1: passados os 3 dias, ligar a automática volta a ser uma assinatura nova", async () => {
    const { estado, deps } = criarDeps(emPrazo({ valido_ate: "2026-12-08" }));
    await ligarRenovacaoAutomaticaNucleo(deps, conta);
    expect(estado.assinaturasCriadas[0]).toMatchObject({ proximoVencimento: "2026-12-12" });
  });

  it("troca de plano não fica disponível nos dias de prazo (primeiro regulariza)", async () => {
    const { deps } = criarDeps(emPrazo({ asaas_customer_id: "cus_1" }));
    await expect(trocarPlanoNucleo(deps, "plano1")).rejects.toThrow("SEM_ASSINATURA");
  });
});
