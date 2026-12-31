import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ErroAssinaturaAusente,
  lerReferencia,
  processarEventoAsaas,
  type AssinaturaLida,
  type DepsWebhook,
  type EventoAsaas,
} from "@/lib/asaas/webhook";
import type { NovaPendencia } from "@/lib/asaas/pendencias";

vi.mock("@/lib/supabase/admin", () => ({ criarClienteAdmin: () => ({}) }));

const PRECOS: Record<string, number> = { plano1: 30, plano2: 40, plano3: 50 };
const pausa = () => new Promise<void>((r) => setTimeout(r, 0));

type Cob = { id: string; status: string; aplicada: boolean; valor_estornado?: number; pendente?: number | null };

function criarDeps(inicial: AssinaturaLida | null = null) {
  const estado = {
    ass: inicial ? { ...inicial } : null,
    vistos: new Set<string>(),
    cobrancas: new Map<string, Cob>(),
    /** taxas de troca registradas por trocarPlano: id -> ciclo_valido_ate */
    ciclos: new Map<string, string>(),
    valorAsaas: [] as [string, number][],
    personalExiste: true,
    contaEncerrada: false,
    canceladasAsaas: [] as string[],
    assinaturasCanceladas: [] as string[],
    avisos: [] as string[],
    pendencias: [] as NovaPendencia[],
    pendenciasResolvidas: [] as string[],
    cancelamentosResolvidos: [] as string[],
  };
  /** Simula trocarPlano: cobrança `troca` PENDENTE criada no ciclo `ciclo`. */
  const semearTroca = (id: string, ciclo: string) => {
    estado.cobrancas.set(id, { id, status: "PENDENTE", aplicada: false });
    estado.ciclos.set(id, ciclo);
  };
  const deps: DepsWebhook = {
    jaProcessado: async (id) => estado.vistos.has(id),
    registrar: async (id) => void estado.vistos.add(id),
    // pausas simulam a latência do banco, para os testes de concorrência intercalarem as chamadas
    lerAssinatura: async () => {
      await pausa();
      return estado.ass ? { ...estado.ass } : null;
    },
    salvarAssinatura: async (_p, d) => {
      await pausa();
      estado.ass = { ...(estado.ass as AssinaturaLida), ...d };
    },
    lerCobranca: async (id) => {
      const c = estado.cobrancas.get(id);
      return c
        ? {
            status: c.status, aplicada: c.aplicada, ciclo_valido_ate: estado.ciclos.get(id) ?? null,
            valor_estornado: c.valor_estornado ?? 0, estorno_parcial_pendente: c.pendente ?? null,
          }
        : null;
    },
    salvarCobranca: async (c) => {
      const antes = estado.cobrancas.get(c.id);
      estado.cobrancas.set(c.id, { id: c.id, status: c.status, aplicada: (antes?.aplicada ?? false) || !!c.aplicada_em });
    },
    precoDoPlano: async (id) => PRECOS[id],
    atualizarValorAssinatura: async (sub, v) => void estado.valorAsaas.push([sub, v]),
    personalExiste: async () => estado.personalExiste,
    contaEncerrada: async () => estado.contaEncerrada,
    trocasEmAberto: async (_p, cicloNovo) =>
      [...estado.ciclos.entries()]
        .filter(([id, ciclo]) => ["PENDENTE", "VENCIDA"].includes(estado.cobrancas.get(id)?.status ?? "") && ciclo < cicloNovo)
        .map(([id]) => id),
    marcarCobrancaCancelada: async (id) => {
      const c = estado.cobrancas.get(id)!;
      estado.cobrancas.set(id, { ...c, status: "CANCELADA" });
    },
    marcarCobrancaEstornada: async (id) => {
      const c = estado.cobrancas.get(id)!;
      estado.cobrancas.set(id, { ...c, status: "ESTORNADA" });
    },
    resolverEstornoParcial: async (id) => {
      const c = estado.cobrancas.get(id)!;
      if (c.pendente == null) return;
      estado.cobrancas.set(id, { ...c, valor_estornado: (c.valor_estornado ?? 0) + c.pendente, pendente: null });
    },
    cancelarCobrancaAsaas: async (id) => void estado.canceladasAsaas.push(id),
    cancelarAssinaturaAsaas: async (id) => void estado.assinaturasCanceladas.push(id),
    avisar: (m) => void estado.avisos.push(m),
    hojeISO: () => "2026-12-12",
    agoraISO: () => "2026-12-12T12:00:00Z",
    registrarPendencia: async (p) => void estado.pendencias.push(p),
    resolverPendenciaDoPagamento: async (id) => void estado.pendenciasResolvidas.push(id),
    resolverCancelamentoDaCobrancaPaga: async (id) => void estado.cancelamentosResolvidos.push(id),
    assinaturaDaSubscription: async (sub) =>
      estado.ass?.asaas_subscription_id === sub ? { personalId: "p1", encerrada: estado.contaEncerrada } : null,
  };
  return { estado, deps, semearTroca };
}

function ev(id: string, event: string, ref: string, extra: Partial<EventoAsaas["payment"]> = {}): EventoAsaas {
  return {
    id,
    event,
    payment: { id: `pay_${id}`, externalReference: ref, value: 30, dueDate: "2026-12-12", status: "RECEIVED", ...extra },
  };
}

const base = (a: Partial<AssinaturaLida>): AssinaturaLida => ({
  plano_id: "plano1",
  valido_ate: null,
  plano_proximo: null,
  preco_proximo: null,
  preco_contratado: 30,
  asaas_subscription_id: "sub_1",
  ...a,
});

describe("processarEventoAsaas", () => {
  let c: ReturnType<typeof criarDeps>;
  beforeEach(() => {
    c = criarDeps(base({}));
  });

  it("primeiro pagamento: ciclo começa no dia do pagamento e limpa o link da fatura", async () => {
    const r = await processarEventoAsaas(ev("e1", "PAYMENT_CONFIRMED", "assinatura:p1:plano1", { paymentDate: "2026-12-12" }), c.deps);
    expect(r).toBe("processado");
    expect(c.estado.ass).toMatchObject({ plano_id: "plano1", valido_ate: "2027-01-12", fatura_pendente_url: null });
    expect(c.estado.cobrancas.get("pay_e1")).toEqual({ id: "pay_e1", status: "PAGA", aplicada: true });
  });

  it("primeiro pagamento no cartão usa clientPaymentDate, não o dia do crédito", async () => {
    await processarEventoAsaas(
      ev("e1", "PAYMENT_RECEIVED", "assinatura:p1:plano1", { clientPaymentDate: "2026-12-12", paymentDate: "2027-01-11" }),
      c.deps,
    );
    expect(c.estado.ass!.valido_ate).toBe("2027-01-12");
  });

  it("primeira fatura paga adiantada no mês livre ancora no vencimento, não no dia do pagamento", async () => {
    await processarEventoAsaas(
      ev("e1", "PAYMENT_CONFIRMED", "assinatura:p1:plano1", { dueDate: "2027-01-01", clientPaymentDate: "2026-12-12", paymentDate: "2026-12-12" }),
      c.deps,
    );
    expect(c.estado.ass).toMatchObject({ plano_id: "plano1", valido_ate: "2027-02-01" });
  });

  it("primeira fatura paga depois do vencimento segue ancorando no dia do pagamento", async () => {
    await processarEventoAsaas(
      ev("e1", "PAYMENT_CONFIRMED", "assinatura:p1:plano1", { dueDate: "2026-12-01", clientPaymentDate: "2026-12-12", paymentDate: "2026-12-12" }),
      c.deps,
    );
    expect(c.estado.ass!.valido_ate).toBe("2027-01-12");
  });

  it("o mesmo evento de novo é ignorado e não muda nada", async () => {
    const e = ev("e1", "PAYMENT_CONFIRMED", "assinatura:p1:plano1", { paymentDate: "2026-12-12" });
    await processarEventoAsaas(e, c.deps);
    expect(await processarEventoAsaas(e, c.deps)).toBe("ignorado");
    expect(c.estado.ass!.valido_ate).toBe("2027-01-12");
  });

  it("CONFIRMED e depois RECEIVED do mesmo pagamento: uma extensão e plano_proximo aplicado uma vez", async () => {
    c = criarDeps(base({ plano_id: "plano3", preco_contratado: 50, valido_ate: "2027-01-12", plano_proximo: "plano2", preco_proximo: 40 }));
    const pag = { id: "pay_r1", value: 40, dueDate: "2027-01-12", paymentDate: "2027-01-14" };
    await processarEventoAsaas(ev("e1", "PAYMENT_CONFIRMED", "assinatura:p1:plano3", pag), c.deps);
    expect(c.estado.ass).toMatchObject({ plano_id: "plano2", preco_contratado: 40, valido_ate: "2027-02-12", plano_proximo: null });
    // depois da renovação o personal agenda outra descida
    c.estado.ass = { ...c.estado.ass!, plano_proximo: "plano1", preco_proximo: 30 };
    await processarEventoAsaas(ev("e2", "PAYMENT_RECEIVED", "assinatura:p1:plano3", pag), c.deps);
    expect(c.estado.ass).toMatchObject({
      plano_id: "plano2",
      preco_contratado: 40,
      valido_ate: "2027-02-12",
      plano_proximo: "plano1",
      preco_proximo: 30,
    });
    expect(c.estado.cobrancas.get("pay_r1")).toEqual({ id: "pay_r1", status: "PAGA", aplicada: true });
  });

  it("RECEIVED atrasado não desfaz a descida paga depois da renovação", async () => {
    c = criarDeps(base({ plano_id: "plano3", preco_contratado: 50, valido_ate: "2027-01-12" }));
    const mensal = { id: "pay_m", value: 50, dueDate: "2027-01-12" };
    await processarEventoAsaas(ev("e1", "PAYMENT_CONFIRMED", "assinatura:p1:plano3", mensal), c.deps);
    c.semearTroca("pay_t", "2027-02-12"); // descida pedida já no ciclo novo
    await processarEventoAsaas(ev("e2", "PAYMENT_CONFIRMED", "troca:p1:plano1", { id: "pay_t", value: 10 }), c.deps);
    await processarEventoAsaas(ev("e3", "PAYMENT_RECEIVED", "assinatura:p1:plano3", mensal), c.deps);
    expect(c.estado.ass).toMatchObject({
      plano_id: "plano3", preco_contratado: 50, valido_ate: "2027-02-12", plano_proximo: "plano1", preco_proximo: 30, plano_proximo_desde: "2027-02-13",
    });
  });

  it("dois eventos do mesmo pagamento em paralelo ou em ordem inversa chegam ao mesmo estado", async () => {
    const inicial = base({ plano_id: "plano3", preco_contratado: 50, valido_ate: "2027-01-12", plano_proximo: "plano1", preco_proximo: 30 });
    const pag = { id: "pay_x", value: 30, dueDate: "2027-01-12", paymentDate: "2027-01-13" };
    const conf = ev("eA", "PAYMENT_CONFIRMED", "assinatura:p1:plano3", pag);
    const rec = ev("eB", "PAYMENT_RECEIVED", "assinatura:p1:plano3", pag);

    const paralelo = criarDeps(inicial);
    await Promise.all([processarEventoAsaas(conf, paralelo.deps), processarEventoAsaas(rec, paralelo.deps)]);
    const inverso = criarDeps(inicial);
    await processarEventoAsaas(rec, inverso.deps);
    await processarEventoAsaas(conf, inverso.deps);
    const direto = criarDeps(inicial);
    await processarEventoAsaas(conf, direto.deps);
    await processarEventoAsaas(rec, direto.deps);

    const esperado = { plano_id: "plano1", preco_contratado: 30, valido_ate: "2027-02-12", plano_proximo: null, preco_proximo: null };
    expect(paralelo.estado.ass).toMatchObject(esperado);
    expect(inverso.estado.ass).toEqual(direto.estado.ass);
    expect(paralelo.estado.ass).toEqual(direto.estado.ass);
  });

  it("renovação ancora no vencimento", async () => {
    c = criarDeps(base({ valido_ate: "2027-01-12" }));
    await processarEventoAsaas(ev("e2", "PAYMENT_RECEIVED", "assinatura:p1:plano1", { dueDate: "2027-01-12", paymentDate: "2027-01-14" }), c.deps);
    expect(c.estado.ass!.valido_ate).toBe("2027-02-12");
  });

  it("descida agendada paga depois do fim do ciclo: valor = preço do plano_proximo aplica o plano novo já", async () => {
    c = criarDeps(base({ plano_id: "plano2", preco_contratado: 40, valido_ate: "2027-01-12", plano_proximo: "plano1", preco_proximo: 30 }));
    await processarEventoAsaas(ev("e5", "PAYMENT_RECEIVED", "assinatura:p1:plano2", { dueDate: "2027-01-12", value: 30, paymentDate: "2027-01-13" }), c.deps);
    expect(c.estado.ass).toMatchObject({ plano_id: "plano1", preco_contratado: 30, valido_ate: "2027-02-12", plano_proximo: null, preco_proximo: null });
  });

  it("I2: descida agendada e fatura automática paga adiantada mantém o plano maior até o fim do ciclo pago", async () => {
    c = criarDeps(base({ plano_id: "plano2", preco_contratado: 40, valido_ate: "2027-01-12", plano_proximo: "plano1", preco_proximo: 30 }));
    await processarEventoAsaas(ev("e5", "PAYMENT_CONFIRMED", "assinatura:p1:plano2", { dueDate: "2027-01-12", value: 30, paymentDate: "2026-12-20" }), c.deps);
    expect(c.estado.ass).toMatchObject({
      plano_id: "plano2", preco_contratado: 40, valido_ate: "2027-02-12",
      plano_proximo: "plano1", preco_proximo: 30, plano_proximo_desde: "2027-01-13",
    });
    // Repetir o evento (RECEIVED) não muda nada; nem a data da troca.
    await processarEventoAsaas(ev("e6", "PAYMENT_RECEIVED", "assinatura:p1:plano2", { dueDate: "2027-01-12", value: 30, paymentDate: "2026-12-20" }), c.deps);
    expect(c.estado.ass).toMatchObject({ plano_id: "plano2", valido_ate: "2027-02-12", plano_proximo_desde: "2027-01-13" });
  });

  it("I2: paga no próprio dia do vencimento, o plano maior vale até esse dia e o agendado a partir do dia seguinte", async () => {
    c = criarDeps(base({ plano_id: "plano3", preco_contratado: 50, valido_ate: "2027-01-31", plano_proximo: "plano1", preco_proximo: 30 }));
    await processarEventoAsaas(ev("e5", "PAYMENT_CONFIRMED", "assinatura:p1:plano3", { dueDate: "2027-01-31", value: 30, paymentDate: "2027-01-31" }), c.deps);
    expect(c.estado.ass).toMatchObject({ plano_id: "plano3", plano_proximo: "plano1", plano_proximo_desde: "2027-02-01", valido_ate: "2027-02-28" });
  });

  it("descida agendada: fatura já gerada pelo preço antigo mantém o plano atual e deixa a descida pendente", async () => {
    c = criarDeps(base({ plano_id: "plano2", preco_contratado: 40, valido_ate: "2027-01-12", plano_proximo: "plano1", preco_proximo: 30 }));
    await processarEventoAsaas(ev("e5", "PAYMENT_RECEIVED", "assinatura:p1:plano2", { dueDate: "2027-01-12", value: 40 }), c.deps);
    expect(c.estado.ass).toMatchObject({ plano_id: "plano2", preco_contratado: 40, valido_ate: "2027-02-12", plano_proximo: "plano1", preco_proximo: 30 });
  });

  it("PAYMENT_OVERDUE antigo depois da renovação não derruba valido_ate nem a cobrança paga", async () => {
    c = criarDeps(base({ valido_ate: "2027-02-12" }));
    await processarEventoAsaas(ev("e3", "PAYMENT_OVERDUE", "assinatura:p1:plano1", { dueDate: "2027-01-12", status: "OVERDUE" }), c.deps);
    expect(c.estado.ass!.valido_ate).toBe("2027-02-12");
    expect(c.estado.cobrancas.get("pay_e3")).toEqual({ id: "pay_e3", status: "VENCIDA", aplicada: false });
    await processarEventoAsaas(ev("e4", "PAYMENT_CONFIRMED", "assinatura:p1:plano1", { id: "pay_e3", dueDate: "2027-01-12" }), c.deps);
    await processarEventoAsaas(ev("e5", "PAYMENT_OVERDUE", "assinatura:p1:plano1", { id: "pay_e3", dueDate: "2027-01-12" }), c.deps);
    expect(c.estado.cobrancas.get("pay_e3")!.status).toBe("PAGA");
  });

  it("PAYMENT_DELETED marca a cobrança em aberto como CANCELADA, sem mexer na assinatura", async () => {
    c = criarDeps(base({ valido_ate: "2027-01-12" }));
    await processarEventoAsaas(ev("e6", "PAYMENT_OVERDUE", "assinatura:p1:plano1", { dueDate: "2026-12-01" }), c.deps);
    expect(c.estado.cobrancas.get("pay_e6")!.status).toBe("VENCIDA");
    const r = await processarEventoAsaas(ev("e7", "PAYMENT_DELETED", "assinatura:p1:plano1", { id: "pay_e6", status: "DELETED" }), c.deps);
    expect(r).toBe("processado");
    expect(c.estado.cobrancas.get("pay_e6")!.status).toBe("CANCELADA");
    expect(c.estado.ass!.valido_ate).toBe("2027-01-12");
  });

  it("PAYMENT_DELETED nunca sobrescreve PAGA e é idempotente", async () => {
    await processarEventoAsaas(ev("e1", "PAYMENT_CONFIRMED", "assinatura:p1:plano1", { paymentDate: "2026-12-12" }), c.deps);
    await processarEventoAsaas(ev("e8", "PAYMENT_DELETED", "assinatura:p1:plano1", { id: "pay_e1", status: "DELETED" }), c.deps);
    expect(c.estado.cobrancas.get("pay_e1")!.status).toBe("PAGA");
    // mesmo evento repetido (mesmo id): ignorado
    expect(await processarEventoAsaas(ev("e8", "PAYMENT_DELETED", "assinatura:p1:plano1", { id: "pay_e1" }), c.deps)).toBe("ignorado");
    // cancelar duas vezes (eventos distintos) mantém CANCELADA
    c.estado.cobrancas.set("pay_x", { id: "pay_x", status: "VENCIDA", aplicada: false });
    await processarEventoAsaas(ev("e9", "PAYMENT_DELETED", "x", { id: "pay_x" }), c.deps);
    await processarEventoAsaas(ev("e10", "PAYMENT_DELETED", "x", { id: "pay_x" }), c.deps);
    expect(c.estado.cobrancas.get("pay_x")!.status).toBe("CANCELADA");
  });

  it("PAYMENT_DELETED de cobrança desconhecida é só registrado", async () => {
    expect(await processarEventoAsaas(ev("e11", "PAYMENT_DELETED", "assinatura:p1:plano1", { id: "pay_zzz" }), c.deps)).toBe("processado");
    expect(c.estado.cobrancas.size).toBe(0);
  });

  it("taxa de descida paga: agenda o plano menor para o próximo ciclo e baixa o valor da assinatura no Asaas", async () => {
    c = criarDeps(base({ plano_id: "plano3", preco_contratado: 50, valido_ate: "2027-01-12", plano_proximo: null }));
    c.semearTroca("pay_e4", "2027-01-12");
    await processarEventoAsaas(ev("e4", "PAYMENT_CONFIRMED", "troca:p1:plano1", { value: 10, paymentDate: "2026-12-20" }), c.deps);
    expect(c.estado.ass).toMatchObject({
      plano_id: "plano3", preco_contratado: 50, valido_ate: "2027-01-12", plano_proximo: "plano1", preco_proximo: 30, plano_proximo_desde: "2027-01-13",
    });
    expect(c.estado.valorAsaas).toEqual([["sub_1", 30]]);
    expect(c.estado.cobrancas.get("pay_e4")).toEqual({ id: "pay_e4", status: "PAGA", aplicada: true });
  });

  it("taxa de descida paga depois do vencimento, paga duas vezes ou que não é descida: PAGA_FORA_DO_CICLO", async () => {
    // Depois do vencimento (mesmo nos dias para regularizar).
    c = criarDeps(base({ plano_id: "plano3", preco_contratado: 50, valido_ate: "2026-12-10" }));
    c.semearTroca("pay_a", "2026-12-10");
    await processarEventoAsaas(ev("f1", "PAYMENT_CONFIRMED", "troca:p1:plano1", { id: "pay_a", value: 10, clientPaymentDate: "2026-12-11" }), c.deps);
    expect(c.estado.cobrancas.get("pay_a")!.status).toBe("PAGA_FORA_DO_CICLO");
    expect(c.estado.ass!.plano_proximo).toBeNull();
    // A mesma descida já paga e agendada (segunda taxa paga).
    c = criarDeps(base({ plano_id: "plano3", preco_contratado: 50, valido_ate: "2027-01-12", plano_proximo: "plano1", preco_proximo: 30, plano_proximo_desde: "2027-01-13" }));
    c.semearTroca("pay_b", "2027-01-12");
    await processarEventoAsaas(ev("f2", "PAYMENT_CONFIRMED", "troca:p1:plano1", { id: "pay_b", value: 10 }), c.deps);
    expect(c.estado.cobrancas.get("pay_b")!.status).toBe("PAGA_FORA_DO_CICLO");
    expect(c.estado.valorAsaas).toEqual([]);
    // Taxa antiga de subida: não muda nada.
    c = criarDeps(base({ valido_ate: "2027-01-12" }));
    c.semearTroca("pay_c", "2027-01-12");
    await processarEventoAsaas(ev("f3", "PAYMENT_CONFIRMED", "troca:p1:plano3", { id: "pay_c", value: 6.67 }), c.deps);
    expect(c.estado.cobrancas.get("pay_c")!.status).toBe("PAGA_FORA_DO_CICLO");
    expect(c.estado.ass).toMatchObject({ plano_id: "plano1", plano_proximo: null });
    expect(c.estado.avisos.join(" ")).not.toContain("p1");
  });

  it("descida paga agendada e mensalidade paga pelo preço do plano maior: o ciclo fica no maior e a descida passa para o seguinte", async () => {
    c = criarDeps(base({ plano_id: "plano3", preco_contratado: 50, valido_ate: "2027-01-12", plano_proximo: "plano1", preco_proximo: 30, plano_proximo_desde: "2027-01-13" }));
    await processarEventoAsaas(ev("g1", "PAYMENT_RECEIVED", "assinatura:p1:plano3", { value: 50, dueDate: "2027-01-12", clientPaymentDate: "2027-01-10" }), c.deps);
    expect(c.estado.ass).toMatchObject({ plano_id: "plano3", valido_ate: "2027-02-12", plano_proximo: "plano1", plano_proximo_desde: "2027-02-13" });
  });

  it("mensalidade paga nos 3 dias para regularizar: ancora no vencimento e não é contratação nova", async () => {
    c = criarDeps(base({ valido_ate: "2026-12-10", arrependimento_desde: null }));
    await processarEventoAsaas(ev("h1", "PAYMENT_RECEIVED", "assinatura:p1:plano1", { dueDate: "2026-12-10", clientPaymentDate: "2026-12-12" }), c.deps);
    expect(c.estado.ass).toMatchObject({ valido_ate: "2027-01-10" });
    expect(c.estado.ass!.arrependimento_desde ?? null).toBeNull();
  });

  it("rr1: mês avulso antigo do plano atual pago com a descida paga agendada: o ciclo fica no plano atual e a descida passa para o seguinte", async () => {
    c = criarDeps(base({
      plano_id: "plano3", preco_contratado: 50, valido_ate: "2027-01-12", asaas_subscription_id: null,
      plano_proximo: "plano1", preco_proximo: 30, plano_proximo_desde: "2027-01-13",
    }));
    await processarEventoAsaas(
      ev("rr1", "PAYMENT_CONFIRMED", "renovacao:p1:plano3", { id: "pay_rr1", value: 50, dueDate: "2026-12-12", clientPaymentDate: "2026-12-12" }),
      c.deps,
    );
    expect(c.estado.cobrancas.get("pay_rr1")!.status).toBe("PAGA");
    expect(c.estado.ass).toMatchObject({ plano_id: "plano3", valido_ate: "2027-02-12", plano_proximo: "plano1", plano_proximo_desde: "2027-02-13" });
  });

  it("C1: mês avulso de um plano menor pago nos 3 dias para regularizar não troca o plano: PAGA_FORA_DO_CICLO", async () => {
    c = criarDeps(base({ plano_id: "plano3", preco_contratado: 50, valido_ate: "2026-12-10", asaas_subscription_id: null }));
    await processarEventoAsaas(
      ev("c1", "PAYMENT_CONFIRMED", "renovacao:p1:plano1", { id: "pay_c1", value: 30, dueDate: "2026-12-12", clientPaymentDate: "2026-12-12" }),
      c.deps,
    );
    expect(c.estado.cobrancas.get("pay_c1")!.status).toBe("PAGA_FORA_DO_CICLO");
    expect(c.estado.ass).toMatchObject({ plano_id: "plano3", preco_contratado: 50, valido_ate: "2026-12-10", plano_proximo: null });
    // O plano da renovação, pago nos dias de prazo, ancora no vencimento antigo.
    c = criarDeps(base({ plano_id: "plano3", preco_contratado: 50, valido_ate: "2026-12-10", asaas_subscription_id: null }));
    await processarEventoAsaas(
      ev("c2", "PAYMENT_CONFIRMED", "renovacao:p1:plano3", { id: "pay_c2", value: 50, dueDate: "2026-12-12", clientPaymentDate: "2026-12-12" }),
      c.deps,
    );
    expect(c.estado.ass).toMatchObject({ plano_id: "plano3", valido_ate: "2027-01-10" });
  });

  it("m1: pagamento recebido resolve a pendência de cancelamento da cobrança", async () => {
    c = criarDeps(base({ valido_ate: "2027-01-12" }));
    await processarEventoAsaas(ev("m1", "PAYMENT_CONFIRMED", "renovacao:p1:plano1", { id: "pay_m1" }), c.deps);
    expect(c.estado.cancelamentosResolvidos).toEqual(["pay_m1"]);
    await processarEventoAsaas(ev("m2", "PAYMENT_OVERDUE", "renovacao:p1:plano1", { id: "pay_m2" }), c.deps);
    expect(c.estado.cancelamentosResolvidos).toEqual(["pay_m1"]);
  });

  it("subida com taxa não paga: a renovação pelo preço antigo mantém o plano antigo", async () => {
    // trocarPlano só criou a cobrança avulsa; a assinatura segue em R$ 30
    c = criarDeps(base({ valido_ate: "2027-01-12" }));
    await processarEventoAsaas(ev("e1", "PAYMENT_RECEIVED", "assinatura:p1:plano1", { dueDate: "2027-01-12", value: 30 }), c.deps);
    expect(c.estado.ass).toMatchObject({ plano_id: "plano1", preco_contratado: 30, valido_ate: "2027-02-12" });
    expect(c.estado.valorAsaas).toEqual([]);
  });

  it("taxa paga com falha no Asaas: lança (rota responde 500) e não marca o pagamento como aplicado", async () => {
    c = criarDeps(base({ plano_id: "plano3", preco_contratado: 50, valido_ate: "2027-01-12" }));
    c.semearTroca("pay_e4", "2027-01-12");
    c.deps.atualizarValorAssinatura = async () => {
      throw new Error("fetch failed");
    };
    await expect(processarEventoAsaas(ev("e4", "PAYMENT_CONFIRMED", "troca:p1:plano1", { value: 10 }), c.deps)).rejects.toThrow();
    expect(c.estado.ass!.plano_proximo).toBeNull();
    expect(c.estado.cobrancas.get("pay_e4")).toEqual({ id: "pay_e4", status: "PENDENTE", aplicada: false });
    expect(c.estado.vistos.has("e4")).toBe(false);
  });

  it("personal existe mas sem linha em assinaturas: lança ErroAssinaturaAusente (a rota responde 200 com pendência, Task H2)", async () => {
    c = criarDeps(null);
    await expect(processarEventoAsaas(ev("e7", "PAYMENT_CONFIRMED", "assinatura:p1:plano1"), c.deps)).rejects.toBeInstanceOf(ErroAssinaturaAusente);
    expect(c.estado.vistos.has("e7")).toBe(false);
    expect(c.estado.assinaturasCanceladas).toEqual([]);
  });

  it("conta apagada: registra o evento, cancela a assinatura no Asaas e responde sem erro (200)", async () => {
    c = criarDeps(null);
    c.estado.personalExiste = false;
    const r = await processarEventoAsaas(
      ev("e8", "PAYMENT_CONFIRMED", "assinatura:p-apagado:plano1", { subscription: "sub_orfa" }),
      c.deps,
    );
    expect(r).toBe("conta_apagada");
    expect(c.estado.vistos.has("e8")).toBe(true);
    expect(c.estado.assinaturasCanceladas).toEqual(["sub_orfa"]);
    expect(c.estado.cobrancas.size).toBe(0);
    expect(c.estado.avisos.join(" ")).not.toContain("p-apagado");
    // I3: o pagamento recebido fica para o admin devolver.
    expect(c.estado.pendencias).toEqual([
      { tipo: "estornar_pagamento", asaasId: "pay_e8", personalId: "p-apagado", valor: 30, erro: "CONTA_APAGADA" },
    ]);
    // OVERDUE da mesma conta também não trava a fila
    expect(await processarEventoAsaas(ev("e9", "PAYMENT_OVERDUE", "assinatura:p-apagado:plano1"), c.deps)).toBe("conta_apagada");
  });

  it("conta apagada com falha ao cancelar no Asaas: ainda registra e responde sem erro", async () => {
    c = criarDeps(null);
    c.estado.personalExiste = false;
    c.deps.cancelarAssinaturaAsaas = async () => {
      throw new Error("fetch failed");
    };
    const r = await processarEventoAsaas(ev("e8", "PAYMENT_RECEIVED", "assinatura:p-apagado:plano1", { subscription: "sub_orfa" }), c.deps);
    expect(r).toBe("conta_apagada");
    expect(c.estado.vistos.has("e8")).toBe(true);
    expect(c.estado.pendencias.map((p) => p.tipo)).toEqual(["estornar_pagamento", "cancelar_assinatura"]);
    expect(c.estado.pendencias[1]).toMatchObject({ asaasId: "sub_orfa", erro: "FALHA" });
  });

  it("conta apagada: sem conseguir gravar a pendência do pagamento, lança (o Asaas tenta de novo)", async () => {
    c = criarDeps(null);
    c.estado.personalExiste = false;
    c.deps.registrarPendencia = async () => {
      throw new Error("banco fora");
    };
    await expect(processarEventoAsaas(ev("e8", "PAYMENT_RECEIVED", "assinatura:p-apagado:plano1"), c.deps)).rejects.toThrow();
    expect(c.estado.vistos.has("e8")).toBe(false);
  });

  it("estorno de pagamento sem cobrança local (conta apagada) resolve a pendência", async () => {
    c = criarDeps(base({}));
    await processarEventoAsaas(ev("r1", "PAYMENT_REFUNDED", "assinatura:p-apagado:plano1", { id: "pay_x9", status: "REFUNDED" }), c.deps);
    expect(c.estado.pendenciasResolvidas).toEqual(["pay_x9"]);
  });

  it("conta encerrada (16f): pagamento não renova, cancela a assinatura no Asaas e guarda a cobrança para estorno", async () => {
    c = criarDeps(base({ valido_ate: "2027-01-12" }));
    c.estado.contaEncerrada = true;
    const r = await processarEventoAsaas(
      ev("e10", "PAYMENT_RECEIVED", "assinatura:p1:plano1", { dueDate: "2027-01-12", value: 30, subscription: "sub_1" }),
      c.deps,
    );
    expect(r).toBe("conta_encerrada");
    expect(c.estado.ass).toMatchObject({ valido_ate: "2027-01-12", asaas_subscription_id: null });
    expect(c.estado.assinaturasCanceladas).toEqual(["sub_1"]);
    expect(c.estado.cobrancas.get("pay_e10")).toMatchObject({ status: "PAGA_FORA_DO_CICLO", aplicada: false });
    expect(c.estado.vistos.has("e10")).toBe(true);
    expect(c.estado.avisos.join(" ")).toContain("pay_e10");
    expect(c.estado.avisos.join(" ")).not.toContain("p1:");
  });

  it("conta encerrada sem subscription no evento: cancela a assinatura gravada; OVERDUE fica VENCIDA", async () => {
    c = criarDeps(base({ valido_ate: "2027-01-12" }));
    c.estado.contaEncerrada = true;
    const r = await processarEventoAsaas(ev("e11", "PAYMENT_OVERDUE", "assinatura:p1:plano1", { dueDate: "2027-01-12" }), c.deps);
    expect(r).toBe("conta_encerrada");
    expect(c.estado.assinaturasCanceladas).toEqual(["sub_1"]);
    expect(c.estado.cobrancas.get("pay_e11")!.status).toBe("VENCIDA");
    expect(c.estado.ass!.valido_ate).toBe("2027-01-12");
  });

  it("conta encerrada com falha ao cancelar no Asaas: não renova, registra, avisa com o id e mantém o id local", async () => {
    c = criarDeps(base({ valido_ate: "2027-01-12" }));
    c.estado.contaEncerrada = true;
    c.deps.cancelarAssinaturaAsaas = async () => {
      throw new Error("fetch failed");
    };
    const r = await processarEventoAsaas(
      ev("e12", "PAYMENT_CONFIRMED", "assinatura:p1:plano1", { dueDate: "2027-01-12", subscription: "sub_1" }),
      c.deps,
    );
    expect(r).toBe("conta_encerrada");
    expect(c.estado.ass).toMatchObject({ valido_ate: "2027-01-12", asaas_subscription_id: "sub_1" });
    expect(c.estado.vistos.has("e12")).toBe(true);
    // I3: fica pendente para a rotina diária refazer e o admin ver.
    expect(c.estado.pendencias).toEqual([{ tipo: "cancelar_assinatura", asaasId: "sub_1", personalId: "p1", erro: "FALHA" }]);
    expect(c.estado.avisos.join(" ")).toContain("sub_1");
  });

  it("falha no banco ao conferir o personal lança (rota responde 500)", async () => {
    c = criarDeps(null);
    c.deps.personalExiste = async () => {
      throw new Error("Falha ao consultar o personal.");
    };
    await expect(processarEventoAsaas(ev("e8", "PAYMENT_CONFIRMED", "assinatura:p1:plano1"), c.deps)).rejects.toThrow();
    expect(c.estado.vistos.has("e8")).toBe(false);
  });

  it("renovação cancela a taxa de troca em aberto do ciclo anterior (Asaas e cobrancas)", async () => {
    c = criarDeps(base({ valido_ate: "2027-01-12" }));
    c.semearTroca("pay_t", "2027-01-12");
    await processarEventoAsaas(ev("e1", "PAYMENT_RECEIVED", "assinatura:p1:plano1", { dueDate: "2027-01-12", value: 30 }), c.deps);
    expect(c.estado.ass).toMatchObject({ plano_id: "plano1", valido_ate: "2027-02-12" });
    expect(c.estado.canceladasAsaas).toEqual(["pay_t"]);
    expect(c.estado.cobrancas.get("pay_t")!.status).toBe("CANCELADA");
  });

  it("renovação com falha ao cancelar a taxa: a renovação vale e a taxa segue em aberto", async () => {
    c = criarDeps(base({ valido_ate: "2027-01-12" }));
    c.semearTroca("pay_t", "2027-01-12");
    c.deps.cancelarCobrancaAsaas = async () => {
      throw new Error("fetch failed");
    };
    await processarEventoAsaas(ev("e1", "PAYMENT_RECEIVED", "assinatura:p1:plano1", { dueDate: "2027-01-12", value: 30 }), c.deps);
    expect(c.estado.ass!.valido_ate).toBe("2027-02-12");
    expect(c.estado.cobrancas.get("pay_t")!.status).toBe("PENDENTE");
    expect(c.estado.avisos.some((a) => a.includes("pay_t"))).toBe(true);
  });

  it("taxa de troca paga depois da renovação (fora do ciclo) não muda plano nem preço", async () => {
    c = criarDeps(base({ valido_ate: "2027-01-12" }));
    c.semearTroca("pay_t", "2027-01-12");
    c.deps.cancelarCobrancaAsaas = async () => {
      throw new Error("fetch failed"); // o cancelamento falhou e o personal pagou mesmo assim
    };
    await processarEventoAsaas(ev("e1", "PAYMENT_RECEIVED", "assinatura:p1:plano1", { dueDate: "2027-01-12", value: 30 }), c.deps);
    await processarEventoAsaas(ev("e2", "PAYMENT_CONFIRMED", "troca:p1:plano3", { id: "pay_t", value: 5.33 }), c.deps);
    expect(c.estado.ass).toMatchObject({ plano_id: "plano1", preco_contratado: 30, valido_ate: "2027-02-12" });
    expect(c.estado.valorAsaas).toEqual([]);
    expect(c.estado.cobrancas.get("pay_t")).toEqual({ id: "pay_t", status: "PAGA_FORA_DO_CICLO", aplicada: false });
    expect(c.estado.avisos.join(" ")).not.toContain("p1");
    // RECEIVED do mesmo pagamento e um OVERDUE atrasado não mudam nada
    await processarEventoAsaas(ev("e3", "PAYMENT_RECEIVED", "troca:p1:plano3", { id: "pay_t", value: 5.33 }), c.deps);
    await processarEventoAsaas(ev("e4", "PAYMENT_OVERDUE", "troca:p1:plano3", { id: "pay_t", value: 5.33 }), c.deps);
    expect(c.estado.ass!.plano_id).toBe("plano1");
    expect(c.estado.cobrancas.get("pay_t")!.status).toBe("PAGA_FORA_DO_CICLO");
  });

  it("taxa de troca sem ciclo registrado é tratada como fora do ciclo", async () => {
    c = criarDeps(base({ valido_ate: "2027-01-12" }));
    await processarEventoAsaas(ev("e2", "PAYMENT_CONFIRMED", "troca:p1:plano2", { id: "pay_t", value: 5 }), c.deps);
    expect(c.estado.ass!.plano_id).toBe("plano1");
    expect(c.estado.cobrancas.get("pay_t")!.status).toBe("PAGA_FORA_DO_CICLO");
  });

  it("taxa de descida paga dentro do ciclo agenda o plano menor", async () => {
    c = criarDeps(base({ plano_id: "plano2", preco_contratado: 40, valido_ate: "2027-01-12" }));
    c.semearTroca("pay_t", "2027-01-12");
    await processarEventoAsaas(ev("e2", "PAYMENT_CONFIRMED", "troca:p1:plano1", { id: "pay_t", value: 10 }), c.deps);
    expect(c.estado.ass).toMatchObject({ plano_id: "plano2", preco_contratado: 40, valido_ate: "2027-01-12", plano_proximo: "plano1", plano_proximo_desde: "2027-01-13" });
    expect(c.estado.valorAsaas).toEqual([["sub_1", 30]]);
    expect(c.estado.cobrancas.get("pay_t")).toEqual({ id: "pay_t", status: "PAGA", aplicada: true });
  });

  it("evento sem referência conhecida só é registrado", async () => {
    const r = await processarEventoAsaas(ev("e6", "PAYMENT_CONFIRMED", "outra-coisa"), c.deps);
    expect(r).toBe("processado");
    expect(c.estado.ass!.valido_ate).toBeNull();
    expect(c.estado.cobrancas.size).toBe(0);
  });

  describe("renovação manual (cobrança avulsa de 1 mês, 16j)", () => {
    const manual = (a: Partial<AssinaturaLida> = {}) => base({ asaas_subscription_id: null, ...a });

    it("paga antes do vencimento: estende a partir do valido_ate atual, no mesmo plano", async () => {
      c = criarDeps(manual({ valido_ate: "2026-12-20" }));
      const r = await processarEventoAsaas(
        ev("r1", "PAYMENT_CONFIRMED", "renovacao:p1:plano1", { id: "pay_ren", value: 30, dueDate: "2026-12-12", clientPaymentDate: "2026-12-12" }),
        c.deps,
      );
      expect(r).toBe("processado");
      expect(c.estado.ass).toMatchObject({ plano_id: "plano1", preco_contratado: 30, valido_ate: "2027-01-20", fatura_pendente_url: null });
      expect(c.estado.cobrancas.get("pay_ren")).toEqual({ id: "pay_ren", status: "PAGA", aplicada: true });
      expect(c.estado.valorAsaas).toEqual([]);
    });

    it("paga depois do vencimento: o ciclo conta a partir do dia do pagamento", async () => {
      c = criarDeps(manual({ valido_ate: "2026-12-01" }));
      await processarEventoAsaas(
        ev("r1", "PAYMENT_RECEIVED", "renovacao:p1:plano1", { id: "pay_ren", value: 30, dueDate: "2026-12-05", clientPaymentDate: "2026-12-12" }),
        c.deps,
      );
      expect(c.estado.ass!.valido_ate).toBe("2027-01-12");
    });

    it("CONFIRMED, RECEIVED e o mesmo evento de novo: estende uma vez só", async () => {
      c = criarDeps(manual({ valido_ate: "2026-12-01" }));
      const pag = { id: "pay_ren", value: 30, dueDate: "2026-12-12", clientPaymentDate: "2026-12-12" };
      await processarEventoAsaas(ev("r1", "PAYMENT_CONFIRMED", "renovacao:p1:plano1", pag), c.deps);
      await processarEventoAsaas(ev("r2", "PAYMENT_RECEIVED", "renovacao:p1:plano1", pag), c.deps);
      expect(await processarEventoAsaas(ev("r1", "PAYMENT_CONFIRMED", "renovacao:p1:plano1", pag), c.deps)).toBe("ignorado");
      expect(c.estado.ass!.valido_ate).toBe("2027-01-12");
      // OVERDUE atrasado não desfaz
      await processarEventoAsaas(ev("r3", "PAYMENT_OVERDUE", "renovacao:p1:plano1", pag), c.deps);
      expect(c.estado.cobrancas.get("pay_ren")!.status).toBe("PAGA");
    });

    it("descida agendada paga antes do vencimento: o plano maior segue até o fim do ciclo; a taxa do ciclo em curso fica", async () => {
      c = criarDeps(manual({ plano_id: "plano3", preco_contratado: 50, valido_ate: "2026-12-20", plano_proximo: "plano1", preco_proximo: 30 }));
      c.semearTroca("pay_t_atual", "2026-12-20");
      c.semearTroca("pay_t_velha", "2026-11-20");
      await processarEventoAsaas(
        ev("r1", "PAYMENT_CONFIRMED", "renovacao:p1:plano1", { id: "pay_ren", value: 30, clientPaymentDate: "2026-12-12" }),
        c.deps,
      );
      expect(c.estado.ass).toMatchObject({
        plano_id: "plano3", preco_contratado: 50, valido_ate: "2027-01-20",
        plano_proximo: "plano1", preco_proximo: 30, plano_proximo_desde: "2026-12-21",
      });
      expect(c.estado.canceladasAsaas).toEqual(["pay_t_velha"]);
      expect(c.estado.cobrancas.get("pay_t_atual")!.status).toBe("PENDENTE");
    });

    it("descida agendada paga depois do vencimento: o plano menor vale já e as taxas antigas saem", async () => {
      c = criarDeps(manual({ plano_id: "plano3", preco_contratado: 50, valido_ate: "2026-12-01", plano_proximo: "plano1", preco_proximo: 30 }));
      c.semearTroca("pay_t", "2026-12-01");
      await processarEventoAsaas(
        ev("r1", "PAYMENT_CONFIRMED", "renovacao:p1:plano1", { id: "pay_ren", value: 30, clientPaymentDate: "2026-12-12" }),
        c.deps,
      );
      expect(c.estado.ass).toMatchObject({
        plano_id: "plano1", preco_contratado: 30, valido_ate: "2027-01-12", plano_proximo: null, plano_proximo_desde: null,
      });
      expect(c.estado.canceladasAsaas).toEqual(["pay_t"]);
    });

    it("conta encerrada: não renova e a cobrança fica PAGA_FORA_DO_CICLO", async () => {
      c = criarDeps(manual({ valido_ate: "2026-12-01" }));
      c.estado.contaEncerrada = true;
      const r = await processarEventoAsaas(
        ev("r1", "PAYMENT_CONFIRMED", "renovacao:p1:plano1", { id: "pay_ren", clientPaymentDate: "2026-12-12" }),
        c.deps,
      );
      expect(r).toBe("conta_encerrada");
      expect(c.estado.ass!.valido_ate).toBe("2026-12-01");
      expect(c.estado.cobrancas.get("pay_ren")).toMatchObject({ status: "PAGA_FORA_DO_CICLO", aplicada: false });
      expect(c.estado.assinaturasCanceladas).toEqual([]);
    });
  });

  describe("arrependimento e estorno (16e)", () => {
    it("pagamento que contrata abre o prazo de arrependimento; renovação não", async () => {
      await processarEventoAsaas(ev("a1", "PAYMENT_CONFIRMED", "assinatura:p1:plano1", { clientPaymentDate: "2026-12-12" }), c.deps);
      expect(c.estado.ass!.arrependimento_desde).toBe("2026-12-12");
      c.estado.ass!.arrependimento_desde = null;
      await processarEventoAsaas(ev("a2", "PAYMENT_CONFIRMED", "assinatura:p1:plano1", { dueDate: "2027-01-12", clientPaymentDate: "2027-01-12" }), c.deps);
      expect(c.estado.ass!.valido_ate).toBe("2027-02-12");
      expect(c.estado.ass!.arrependimento_desde ?? null).toBeNull();
    });

    it("mês avulso com o plano vencido (ou nunca pago) abre o prazo; com o plano valendo, não", async () => {
      c = criarDeps(base({ asaas_subscription_id: null, valido_ate: "2026-12-01" }));
      await processarEventoAsaas(ev("a1", "PAYMENT_CONFIRMED", "renovacao:p1:plano1", { id: "pay_m1", clientPaymentDate: "2026-12-12" }), c.deps);
      expect(c.estado.ass!.arrependimento_desde).toBe("2026-12-12");
      c = criarDeps(base({ asaas_subscription_id: null, valido_ate: "2026-12-20" }));
      await processarEventoAsaas(ev("a2", "PAYMENT_CONFIRMED", "renovacao:p1:plano1", { id: "pay_m2", clientPaymentDate: "2026-12-12" }), c.deps);
      expect(c.estado.ass!.arrependimento_desde ?? null).toBeNull();
    });

    it("taxa de descida paga abre o prazo da troca (não o da contratação) e guarda o plano e o preço atuais", async () => {
      c = criarDeps(base({ plano_id: "plano2", preco_contratado: 40, valido_ate: "2027-01-12", arrependimento_desde: null }));
      c.semearTroca("pay_t", "2027-01-12");
      await processarEventoAsaas(ev("a1", "PAYMENT_CONFIRMED", "troca:p1:plano1", { id: "pay_t", value: 10, clientPaymentDate: "2026-12-14" }), c.deps);
      expect(c.estado.ass).toMatchObject({
        plano_id: "plano2", preco_contratado: 40, valido_ate: "2027-01-12", arrependimento_desde: null, plano_proximo: "plano1",
        troca_arrependimento_desde: "2026-12-14", troca_plano_anterior: "plano2", troca_preco_anterior: 40, troca_cobranca: "pay_t",
      });
    });

    it("renovação automática com o plano vencido: o pagamento contrata de novo e abre o prazo no dia do pagamento", async () => {
      c = criarDeps(base({ valido_ate: "2026-12-01", arrependimento_desde: "2026-11-20", troca_arrependimento_desde: "2026-11-25", troca_plano_anterior: "plano1" }));
      await processarEventoAsaas(
        ev("a1", "PAYMENT_RECEIVED", "assinatura:p1:plano1", { dueDate: "2026-12-01", clientPaymentDate: "2026-12-12" }),
        c.deps,
      );
      expect(c.estado.ass).toMatchObject({ arrependimento_desde: "2026-12-12", troca_arrependimento_desde: null, troca_plano_anterior: null });
      // Com o plano ainda valendo no dia do pagamento, é renovação: o prazo não muda.
      c = criarDeps(base({ valido_ate: "2026-12-12", arrependimento_desde: null }));
      await processarEventoAsaas(ev("a2", "PAYMENT_RECEIVED", "assinatura:p1:plano1", { dueDate: "2026-12-12", clientPaymentDate: "2026-12-12" }), c.deps);
      expect(c.estado.ass!.arrependimento_desde).toBeNull();
    });

    it("PAYMENT_REFUNDED marca ESTORNADA (de PAGA, ESTORNO_FALHOU ou PAGA_FORA_DO_CICLO) sem mexer na assinatura", async () => {
      c = criarDeps(base({ valido_ate: "2027-01-12" }));
      for (const [id, st] of [["pay_a", "PAGA"], ["pay_b", "ESTORNO_FALHOU"], ["pay_c", "PAGA_FORA_DO_CICLO"]] as const) {
        c.estado.cobrancas.set(id, { id, status: st, aplicada: true });
      }
      const antes = { ...c.estado.ass };
      for (const id of ["pay_a", "pay_b", "pay_c"]) {
        expect(await processarEventoAsaas(ev(`r_${id}`, "PAYMENT_REFUNDED", "assinatura:p1:plano1", { id, status: "REFUNDED" }), c.deps)).toBe("processado");
        expect(c.estado.cobrancas.get(id)!.status).toBe("ESTORNADA");
      }
      expect(c.estado.ass).toEqual(antes);
      // Desconhecida: só registra.
      expect(await processarEventoAsaas(ev("r_z", "PAYMENT_REFUNDED", "assinatura:p1:plano1", { id: "pay_z" }), c.deps)).toBe("processado");
      expect(c.estado.cobrancas.has("pay_z")).toBe(false);
    });

    it("estorno parcial (desistir da troca): a cobrança segue PAGA; o pendente feito pelo admin passa a valor_estornado", async () => {
      c = criarDeps(base({ valido_ate: "2027-01-12" }));
      c.estado.cobrancas.set("pay_p", { id: "pay_p", status: "PAGA", aplicada: true, pendente: 10 });
      c.estado.cobrancas.set("pay_q", { id: "pay_q", status: "PAGA", aplicada: true, valor_estornado: 10 });
      // O admin devolveu pelo Asaas: PAYMENT_PARTIALLY_REFUNDED.
      await processarEventoAsaas(ev("pp1", "PAYMENT_PARTIALLY_REFUNDED", "assinatura:p1:plano2", { id: "pay_p" }), c.deps);
      expect(c.estado.cobrancas.get("pay_p")).toMatchObject({ status: "PAGA", valor_estornado: 10, pendente: null });
      // Aviso do parcial que nós mesmos pedimos (já registrado): nada muda; repetir também não soma.
      await processarEventoAsaas(ev("pp2", "PAYMENT_PARTIALLY_REFUNDED", "assinatura:p1:plano2", { id: "pay_q" }), c.deps);
      await processarEventoAsaas(ev("pp3", "PAYMENT_PARTIALLY_REFUNDED", "assinatura:p1:plano2", { id: "pay_p" }), c.deps);
      expect(c.estado.cobrancas.get("pay_q")).toMatchObject({ status: "PAGA", valor_estornado: 10 });
      expect(c.estado.cobrancas.get("pay_p")).toMatchObject({ status: "PAGA", valor_estornado: 10 });
      // PAYMENT_REFUNDED com a cobrança ainda recebida no Asaas, numa cobrança com estorno parcial: parcial.
      await processarEventoAsaas(ev("pp4", "PAYMENT_REFUNDED", "assinatura:p1:plano2", { id: "pay_q", status: "RECEIVED" }), c.deps);
      expect(c.estado.cobrancas.get("pay_q")!.status).toBe("PAGA");
      // Estorno total depois (status REFUNDED): aí sim, ESTORNADA.
      await processarEventoAsaas(ev("pp5", "PAYMENT_REFUNDED", "assinatura:p1:plano2", { id: "pay_q", status: "REFUNDED" }), c.deps);
      expect(c.estado.cobrancas.get("pay_q")!.status).toBe("ESTORNADA");
    });

    it("eventos atrasados nunca desfazem o estorno (RECEIVED, CONFIRMED, OVERDUE, DELETED)", async () => {
      c = criarDeps(base({ valido_ate: null }));
      for (const [id, st] of [["pay_e", "ESTORNADA"], ["pay_f", "ESTORNO_FALHOU"]] as const) {
        c.estado.cobrancas.set(id, { id, status: st, aplicada: true });
        for (const evento of ["PAYMENT_RECEIVED", "PAYMENT_CONFIRMED", "PAYMENT_OVERDUE", "PAYMENT_DELETED"]) {
          await processarEventoAsaas(ev(`${id}_${evento}`, evento, "assinatura:p1:plano1", { id, clientPaymentDate: "2026-12-12" }), c.deps);
          expect(c.estado.cobrancas.get(id)!.status).toBe(st);
        }
      }
      // Nada voltou a valer: o plano segue na regra sem assinatura.
      expect(c.estado.ass!.valido_ate).toBeNull();
      // Pagamento estornado ainda não aplicado (CONFIRMED chegou depois do estorno): também não aplica.
      c.estado.cobrancas.set("pay_g", { id: "pay_g", status: "ESTORNADA", aplicada: false });
      await processarEventoAsaas(ev("g1", "PAYMENT_CONFIRMED", "assinatura:p1:plano1", { id: "pay_g", clientPaymentDate: "2026-12-12" }), c.deps);
      expect(c.estado.ass!.valido_ate).toBeNull();
      expect(c.estado.cobrancas.get("pay_g")!.status).toBe("ESTORNADA");
    });
  });

  describe("eventos sem regra automática: estorno, contestação, fatura e assinatura apagadas (Task H)", () => {
    beforeEach(() => {
      c = criarDeps(base({ valido_ate: "2027-01-12" }));
    });

    it("estorno de uma cobrança PAGA feito direto no Asaas: ESTORNADA, plano igual e pendência para o admin conferir", async () => {
      c.estado.cobrancas.set("pay_a", { id: "pay_a", status: "PAGA", aplicada: true });
      const antes = { ...c.estado.ass };
      await processarEventoAsaas(ev("r1", "PAYMENT_REFUNDED", "assinatura:p1:plano1", { id: "pay_a", status: "REFUNDED", value: 30 }), c.deps);
      expect(c.estado.cobrancas.get("pay_a")!.status).toBe("ESTORNADA");
      expect(c.estado.ass).toEqual(antes);
      expect(c.estado.pendencias).toEqual([{ tipo: "estorno_no_asaas", asaasId: "pay_a", personalId: "p1", valor: 30, erro: "CONFERIR" }]);
      // Mesmo evento de novo: nada muda (idempotente pelo id do evento).
      expect(await processarEventoAsaas(ev("r1", "PAYMENT_REFUNDED", "assinatura:p1:plano1", { id: "pay_a", status: "REFUNDED" }), c.deps)).toBe("ignorado");
      expect(c.estado.pendencias).toHaveLength(1);
    });

    it("estorno esperado (Pago fora do ciclo, estorno que falhou) vira ESTORNADA sem pendência nova", async () => {
      for (const [id, st] of [["pay_b", "ESTORNO_FALHOU"], ["pay_c", "PAGA_FORA_DO_CICLO"]] as const) {
        c.estado.cobrancas.set(id, { id, status: st, aplicada: true });
        await processarEventoAsaas(ev(`r_${id}`, "PAYMENT_REFUNDED", "assinatura:p1:plano1", { id, status: "REFUNDED" }), c.deps);
        expect(c.estado.cobrancas.get(id)!.status).toBe("ESTORNADA");
      }
      expect(c.estado.pendencias).toEqual([]);
    });

    it("estorno de uma cobrança CANCELADA: o status final não muda; o admin confere", async () => {
      c.estado.cobrancas.set("pay_d", { id: "pay_d", status: "CANCELADA", aplicada: false });
      await processarEventoAsaas(ev("r2", "PAYMENT_REFUNDED", "assinatura:p1:plano1", { id: "pay_d", status: "REFUNDED" }), c.deps);
      expect(c.estado.cobrancas.get("pay_d")!.status).toBe("CANCELADA");
      expect(c.estado.pendencias.map((p) => p.tipo)).toEqual(["estorno_no_asaas"]);
    });

    it("contestação (chargeback): a cobrança e o plano não mudam; cada evento novo vira pendência; repetir não", async () => {
      c.estado.cobrancas.set("pay_e", { id: "pay_e", status: "PAGA", aplicada: true });
      const antes = { ...c.estado.ass };
      for (const [id, evento] of [["k1", "PAYMENT_CHARGEBACK_REQUESTED"], ["k2", "PAYMENT_CHARGEBACK_DISPUTE"], ["k3", "PAYMENT_AWAITING_CHARGEBACK_REVERSAL"]]) {
        expect(await processarEventoAsaas(ev(id, evento, "assinatura:p1:plano1", { id: "pay_e", status: "CHARGEBACK_REQUESTED" }), c.deps)).toBe("processado");
      }
      expect(await processarEventoAsaas(ev("k1", "PAYMENT_CHARGEBACK_REQUESTED", "assinatura:p1:plano1", { id: "pay_e" }), c.deps)).toBe("ignorado");
      expect(c.estado.cobrancas.get("pay_e")!.status).toBe("PAGA");
      expect(c.estado.ass).toEqual(antes);
      expect(c.estado.pendencias).toHaveLength(3);
      expect(c.estado.pendencias[0]).toEqual({ tipo: "contestacao", asaasId: "pay_e", personalId: "p1", valor: 30, erro: "PAYMENT_CHARGEBACK_REQUESTED" });
      expect(c.estado.vistos.has("k3")).toBe(true);
    });

    it("contestação sem gravar a pendência: lança (o Asaas tenta de novo) e não marca o evento como visto", async () => {
      c.deps.registrarPendencia = async () => {
        throw new Error("banco fora");
      };
      await expect(processarEventoAsaas(ev("k9", "PAYMENT_CHARGEBACK_REQUESTED", "assinatura:p1:plano1", { id: "pay_e" }), c.deps)).rejects.toThrow();
      expect(c.estado.vistos.has("k9")).toBe(false);
    });

    it("PAYMENT_DELETED de uma fatura PENDENTE: CANCELADA, sem pendência", async () => {
      c.estado.cobrancas.set("pay_f", { id: "pay_f", status: "PENDENTE", aplicada: false });
      await processarEventoAsaas(ev("d1", "PAYMENT_DELETED", "assinatura:p1:plano1", { id: "pay_f", status: "DELETED" }), c.deps);
      expect(c.estado.cobrancas.get("pay_f")!.status).toBe("CANCELADA");
      expect(c.estado.pendencias).toEqual([]);
    });

    const subApagada = (id: string, sub: string): EventoAsaas => ({ id, event: "SUBSCRIPTION_DELETED", subscription: { id: sub } });

    it("SUBSCRIPTION_DELETED com a renovação automática ainda ligada aqui: pendência para o admin, acesso igual", async () => {
      const antes = { ...c.estado.ass };
      expect(await processarEventoAsaas(subApagada("s1", "sub_1"), c.deps)).toBe("processado");
      expect(c.estado.ass).toEqual(antes);
      expect(c.estado.pendencias).toEqual([{ tipo: "assinatura_apagada", asaasId: "sub_1", personalId: "p1", erro: "CONFERIR" }]);
      expect(c.estado.vistos.has("s1")).toBe(true);
      expect(await processarEventoAsaas(subApagada("s1", "sub_1"), c.deps)).toBe("ignorado");
      expect(c.estado.pendencias).toHaveLength(1);
    });

    it("SUBSCRIPTION_DELETED de uma assinatura que não é mais a da conta (cancelada por nós) ou de conta encerrada: só registra", async () => {
      expect(await processarEventoAsaas(subApagada("s2", "sub_velha"), c.deps)).toBe("processado");
      c.estado.contaEncerrada = true;
      expect(await processarEventoAsaas(subApagada("s3", "sub_1"), c.deps)).toBe("processado");
      expect(c.estado.pendencias).toEqual([]);
      expect(c.estado.vistos.has("s2") && c.estado.vistos.has("s3")).toBe(true);
    });

    it("evento sem pagamento e sem assinatura: ignorado", async () => {
      expect(await processarEventoAsaas({ id: "x1", event: "SUBSCRIPTION_DELETED" } as EventoAsaas, c.deps)).toBe("ignorado");
    });
  });

  it("lerReferencia", () => {
    expect(lerReferencia("renovacao:abc-1:plano1")).toEqual({ tipo: "renovacao", personalId: "abc-1", planoId: "plano1" });
    expect(lerReferencia("troca:abc-1:plano2")).toEqual({ tipo: "troca", personalId: "abc-1", planoId: "plano2" });
    expect(lerReferencia("x:abc:plano2")).toBeNull();
  });
});

describe("rota /api/asaas/webhook", () => {
  const original = process.env.ASAAS_WEBHOOK_TOKEN;
  afterEach(() => {
    process.env.ASAAS_WEBHOOK_TOKEN = original;
  });

  it("sem o token certo responde 401", async () => {
    process.env.ASAAS_WEBHOOK_TOKEN = "segredo-de-teste";
    const { POST } = await import("@/app/api/asaas/webhook/route");
    const semToken = await POST(new Request("http://x/api/asaas/webhook", { method: "POST", body: "{}" }));
    expect(semToken.status).toBe(401);
    const errado = await POST(new Request("http://x/api/asaas/webhook", { method: "POST", body: "{}", headers: { "asaas-access-token": "outro" } }));
    expect(errado.status).toBe(401);
  });

  it("com o token do servidor vazio, header vazio também é recusado", async () => {
    process.env.ASAAS_WEBHOOK_TOKEN = "";
    const { POST } = await import("@/app/api/asaas/webhook/route");
    const r = await POST(new Request("http://x/api/asaas/webhook", { method: "POST", body: "{}", headers: { "asaas-access-token": "" } }));
    expect(r.status).toBe(401);
  });
});
