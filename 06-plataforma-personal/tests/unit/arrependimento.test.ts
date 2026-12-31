import { describe, expect, it } from "vitest";
import {
  arrependerNucleo,
  codigoFalhaEstorno,
  fimDoArrependimento,
  podeArrepender,
  textoArrependimento,
  type DepsArrependimento,
} from "@/lib/asaas/arrependimento";
import { ErroAsaas } from "@/lib/asaas/cliente";

type Cob = {
  id: string; tipo: string; status: string; valor: number; pago_em: string | null; falha?: string;
  valor_estornado?: number; pendente?: number | null;
};

function criarDeps(opc: {
  desde?: string | null;
  sub?: string | null;
  hoje?: string;
  cobrancas?: Cob[];
  cancelarSubFalha?: boolean;
  estornoFalha?: Set<string>;
  voltarFalha?: boolean;
  lerPagasFalha?: boolean;
  troca?: { desde: string; anterior: string; preco: number; cobranca: string; planoProximo?: string; precoProximo?: number; proximoDesde?: string };
  valorFalha?: boolean;
} = {}) {
  const estado = {
    ass: {
      arrependimento_desde: opc.desde === undefined ? "2026-12-10" : opc.desde,
      asaas_subscription_id: opc.sub === undefined ? "sub_1" : opc.sub,
      valido_ate: "2027-01-10" as string | null,
      plano_id: "plano2",
      preco_contratado: 40,
      troca_arrependimento_desde: opc.troca?.desde ?? null,
      troca_plano_anterior: opc.troca?.anterior ?? null,
      troca_preco_anterior: opc.troca?.preco ?? null,
      troca_cobranca: opc.troca?.cobranca ?? null,
      plano_proximo: opc.troca?.planoProximo ?? null,
      preco_proximo: opc.troca?.precoProximo ?? null,
      plano_proximo_desde: opc.troca?.planoProximo ? (opc.troca.proximoDesde ?? "2027-01-11") : null,
    } as Record<string, unknown>,
    cobrancas: new Map((opc.cobrancas ?? []).map((c) => [c.id, { ...c }])),
    chamadas: [] as string[],
    eventos: [] as Record<string, unknown>[],
    pendencias: [] as { sub: string; valor: number; erro: string }[],
    falhas: [] as string[],
    voltou: 0,
  };
  const deps: DepsArrependimento = {
    uid: "u1",
    hoje: () => opc.hoje ?? "2026-12-12",
    lerAssinatura: async () => ({ ...estado.ass }) as never,
    cancelarAssinaturaAsaas: async (id) => {
      estado.chamadas.push(`cancelarSub:${id}`);
      if (opc.cancelarSubFalha) throw new ErroAsaas(500, "", "");
    },
    voltarSemAssinatura: async (desde) => {
      if (opc.voltarFalha) throw new Error("Falha ao salvar a assinatura.");
      if (estado.ass.arrependimento_desde !== desde) return false;
      estado.voltou++;
      estado.ass = { arrependimento_desde: null, asaas_subscription_id: null, valido_ate: null };
      return true;
    },
    desfazerDescida: async (desde, cancelarAgendada) => {
      if (opc.voltarFalha) throw new Error("Falha ao salvar a assinatura.");
      if (estado.ass.troca_arrependimento_desde !== desde) return false;
      // Mesma trava da gravação real: com a descida a cancelar, o valido_ate tem de ser o lido.
      if (cancelarAgendada && estado.ass.valido_ate !== cancelarAgendada.validoAte) return false;
      estado.voltou++;
      estado.ass = {
        ...estado.ass,
        troca_arrependimento_desde: null,
        troca_plano_anterior: null,
        troca_preco_anterior: null,
        troca_cobranca: null,
        ...(cancelarAgendada ? { plano_proximo: null, preco_proximo: null, plano_proximo_desde: null } : {}),
      };
      return true;
    },
    cobrancaPaga: async (id) => {
      const c = estado.cobrancas.get(id);
      return c && ["PAGA", "PAGA_FORA_DO_CICLO"].includes(c.status) ? { id: c.id, valor: c.valor } : null;
    },
    renovacoesAbertas: async () =>
      [...estado.cobrancas.values()].filter((c) => c.tipo === "renovacao" && ["PENDENTE", "VENCIDA"].includes(c.status)).map((c) => c.id),
    atualizarValorAssinaturaAsaas: async (id, v) => {
      estado.chamadas.push(`valor:${id}:${v}`);
      if (opc.valorFalha) throw new ErroAsaas(500, "", "");
    },
    cancelarMensalidadesAbertas: async () => {
      for (const c of estado.cobrancas.values()) if (c.tipo === "assinatura" && ["PENDENTE", "VENCIDA"].includes(c.status)) c.status = "CANCELADA";
      return true;
    },
    cobrancasAbertas: async () =>
      [...estado.cobrancas.values()].filter((c) => c.tipo !== "assinatura" && ["PENDENTE", "VENCIDA"].includes(c.status)).map((c) => c.id),
    cancelarCobrancaAsaas: async (id) => void estado.chamadas.push(`cancelarCob:${id}`),
    marcarCobrancaCancelada: async (id) => {
      const c = estado.cobrancas.get(id)!;
      if (["PENDENTE", "VENCIDA"].includes(c.status)) c.status = "CANCELADA";
    },
    cobrancasPagasDesde: async (desde) => {
      if (opc.lerPagasFalha) throw new Error("Falha ao ler as cobranças.");
      return [...estado.cobrancas.values()]
        .filter((c) => ["PAGA", "PAGA_FORA_DO_CICLO"].includes(c.status) && c.pago_em !== null && c.pago_em >= desde)
        .map((c) => ({ id: c.id, valor: c.valor }));
    },
    estornarAsaas: async (id, valor) => {
      estado.chamadas.push(valor === undefined ? `estornar:${id}` : `estornar:${id}:${valor}`);
      if (opc.estornoFalha?.has(id)) throw new ErroAsaas(400, "invalid_action", "Saldo insuficiente para o estorno de Fulana");
    },
    marcarEstorno: async (id, r) => {
      const c = estado.cobrancas.get(id)!;
      if (!["PAGA", "PAGA_FORA_DO_CICLO"].includes(c.status)) return;
      c.status = r.ok ? "ESTORNADA" : "ESTORNO_FALHOU";
      if (!r.ok) c.falha = r.falha;
    },
    registrarEvento: async (p) => void estado.eventos.push(p),
    registrarPendenciaValor: async (sub, valor, erro) => void estado.pendencias.push({ sub, valor, erro }),
    registrarFalha: (m) => void estado.falhas.push(m),
  };
  return { estado, deps };
}

describe("prazo do arrependimento (CDC art. 49)", () => {
  it("vale do dia da contratação até 7 dias depois", () => {
    expect(fimDoArrependimento("2026-12-10")).toBe("2026-12-17");
    expect(fimDoArrependimento("2026-12-28")).toBe("2027-01-04");
    expect(podeArrepender("2026-12-10", "2026-12-10")).toBe(true);
    expect(podeArrepender("2026-12-10", "2026-12-17")).toBe(true);
    expect(podeArrepender("2026-12-10", "2026-12-18")).toBe(false);
    expect(podeArrepender(null, "2026-12-12")).toBe(false);
  });

  it("código da falha nunca leva o texto do Asaas", () => {
    expect(codigoFalhaEstorno(new ErroAsaas(400, "x", "Saldo de Fulana"))).toBe("ASAAS_HTTP_400");
    const tempo = new Error("tempo");
    tempo.name = "TimeoutError";
    expect(codigoFalhaEstorno(tempo)).toBe("SEM_RESPOSTA");
    expect(codigoFalhaEstorno(new Error("CPF 123 de Fulana"))).toBe("FALHA");
  });
});

describe("arrependerNucleo", () => {
  const paga = (id: string, pago_em: string, valor = 30, tipo = "assinatura"): Cob => ({ id, tipo, status: "PAGA", valor, pago_em });

  it("fora do prazo ou sem contratação: recusa sem chamar o Asaas", async () => {
    const fora = criarDeps({ desde: "2026-12-01" });
    await expect(arrependerNucleo(fora.deps)).rejects.toThrow("ARREPENDIMENTO_FORA_DO_PRAZO");
    expect(fora.estado.chamadas).toEqual([]);
    const sem = criarDeps({ desde: null });
    await expect(arrependerNucleo(sem.deps)).rejects.toThrow("ARREPENDIMENTO_FORA_DO_PRAZO");
  });

  it("renovação automática: cancela a recorrência, estorna o que foi pago no prazo e volta à regra sem assinatura", async () => {
    const { estado, deps } = criarDeps({
      cobrancas: [
        paga("pay_antiga", "2026-11-10"), // antes do prazo: não é estornada
        paga("pay_1", "2026-12-10"),
        { id: "pay_troca", tipo: "troca", status: "PAGA", valor: 7.5, pago_em: "2026-12-11" },
        { id: "pay_aberta", tipo: "troca", status: "PENDENTE", valor: 5, pago_em: null },
      ],
    });
    const r = await arrependerNucleo(deps);
    expect(r).toEqual({ tipo: "contratacao", jaFeito: false, estornadas: 2, falhas: 0, valorEstornado: 37.5, valorPendente: 0 });
    expect(estado.chamadas.slice(0, 1)).toEqual(["cancelarSub:sub_1"]);
    expect(estado.chamadas).toContain("estornar:pay_1");
    expect(estado.chamadas).toContain("estornar:pay_troca");
    expect(estado.chamadas).not.toContain("estornar:pay_antiga");
    expect(estado.chamadas).toContain("cancelarCob:pay_aberta");
    expect(estado.cobrancas.get("pay_1")!.status).toBe("ESTORNADA");
    expect(estado.cobrancas.get("pay_troca")!.status).toBe("ESTORNADA");
    expect(estado.cobrancas.get("pay_antiga")!.status).toBe("PAGA");
    expect(estado.cobrancas.get("pay_aberta")!.status).toBe("CANCELADA");
    expect(estado.ass).toEqual({ arrependimento_desde: null, asaas_subscription_id: null, valido_ate: null });
    expect(estado.eventos).toHaveLength(1);
    expect(estado.eventos[0]).toMatchObject({
      assinatura_cancelada: "sub_1",
      estornos: [
        { id: "pay_1", ok: true },
        { id: "pay_troca", ok: true },
      ],
    });
  });

  it("renovação manual (sem recorrência): não chama cancelar assinatura e estorna o mês avulso", async () => {
    const { estado, deps } = criarDeps({ sub: null, cobrancas: [{ ...paga("pay_mes", "2026-12-12"), tipo: "renovacao" }] });
    const r = await arrependerNucleo(deps);
    expect(r.estornadas).toBe(1);
    expect(estado.chamadas).toEqual(["estornar:pay_mes"]);
    expect(estado.cobrancas.get("pay_mes")!.status).toBe("ESTORNADA");
  });

  it("mês livre sem pagamento: só cancela", async () => {
    const { estado, deps } = criarDeps({ cobrancas: [] });
    const r = await arrependerNucleo(deps);
    expect(r).toEqual({ tipo: "contratacao", jaFeito: false, estornadas: 0, falhas: 0, valorEstornado: 0, valorPendente: 0 });
    expect(estado.chamadas).toEqual(["cancelarSub:sub_1"]);
    expect(estado.voltou).toBe(1);
  });

  it("estorno recusado: segue com os outros, marca ESTORNO_FALHOU com código técnico e registra a falha", async () => {
    const { estado, deps } = criarDeps({
      cobrancas: [paga("pay_1", "2026-12-10"), paga("pay_2", "2026-12-11", 7)],
      estornoFalha: new Set(["pay_1"]),
    });
    const r = await arrependerNucleo(deps);
    expect(r).toEqual({ tipo: "contratacao", jaFeito: false, estornadas: 1, falhas: 1, valorEstornado: 7, valorPendente: 30 });
    expect(estado.cobrancas.get("pay_1")).toMatchObject({ status: "ESTORNO_FALHOU", falha: "ASAAS_HTTP_400" });
    expect(estado.cobrancas.get("pay_2")!.status).toBe("ESTORNADA");
    expect(estado.falhas.join(" ")).toContain("pay_1");
    expect(estado.falhas.join(" ")).not.toContain("Fulana");
    expect(estado.eventos[0]).toMatchObject({ estornos: [{ id: "pay_1", ok: false, falha: "ASAAS_HTTP_400" }, { id: "pay_2", ok: true }] });
  });

  it("falha ao cancelar a recorrência no Asaas: nada muda (a pessoa tenta de novo)", async () => {
    const { estado, deps } = criarDeps({ cobrancas: [paga("pay_1", "2026-12-10")], cancelarSubFalha: true });
    await expect(arrependerNucleo(deps)).rejects.toThrow();
    expect(estado.voltou).toBe(0);
    expect(estado.chamadas).not.toContain("estornar:pay_1");
    expect(estado.cobrancas.get("pay_1")!.status).toBe("PAGA");
  });

  it("falha ao ler as cobranças pagas: nada muda e nada é cancelado", async () => {
    const { estado, deps } = criarDeps({ cobrancas: [paga("pay_1", "2026-12-10")], lerPagasFalha: true });
    await expect(arrependerNucleo(deps)).rejects.toThrow();
    expect(estado.chamadas).toEqual([]);
    expect(estado.voltou).toBe(0);
  });

  it("falha ao gravar a volta sem assinatura: não estorna (o plano ainda vale) e lança", async () => {
    const { estado, deps } = criarDeps({ cobrancas: [paga("pay_1", "2026-12-10")], voltarFalha: true });
    await expect(arrependerNucleo(deps)).rejects.toThrow();
    expect(estado.chamadas).not.toContain("estornar:pay_1");
  });

  it("clique duplo: a segunda chamada não estorna de novo", async () => {
    const { estado, deps } = criarDeps({ cobrancas: [paga("pay_1", "2026-12-10")] });
    const [a, b] = await Promise.all([arrependerNucleo(deps), arrependerNucleo(deps)]);
    expect([a.jaFeito, b.jaFeito].sort()).toEqual([false, true]);
    expect(estado.chamadas.filter((c) => c === "estornar:pay_1")).toHaveLength(1);
    expect(estado.voltou).toBe(1);
  });
});

describe("desistir da descida paga (spec 6.18: só a taxa de descida tem prazo)", () => {
  // Plano atual: plano2 por R$ 40. Descida paga para o plano1 (R$ 30), agendada para 11/01.
  const troca = { desde: "2026-12-11", anterior: "plano2", preco: 40, cobranca: "pay_troca" };
  const agendada = { ...troca, planoProximo: "plano1", precoProximo: 30 };
  const cobrancas: Cob[] = [
    { id: "pay_mes", tipo: "assinatura", status: "PAGA", valor: 40, pago_em: "2026-11-20" },
    { id: "pay_troca", tipo: "troca", status: "PAGA", valor: 10, pago_em: "2026-12-11" },
    { id: "pay_ren", tipo: "renovacao", status: "PENDENTE", valor: 30, pago_em: null },
  ];

  it("descida agendada: devolve a taxa, cancela a descida, a assinatura volta ao preço atual; plano e validade ficam", async () => {
    const { estado, deps } = criarDeps({ desde: "2026-11-20", troca: agendada, cobrancas });
    const r = await arrependerNucleo(deps);
    expect(r).toEqual({
      tipo: "troca", jaFeito: false, estornadas: 1, falhas: 0, valorEstornado: 10, valorPendente: 0,
      planoAnterior: "plano2", precoAnterior: 40, descidaDesfeita: true, planoDescida: "plano1",
    });
    expect(estado.ass).toMatchObject({
      plano_id: "plano2", preco_contratado: 40, valido_ate: "2027-01-10", asaas_subscription_id: "sub_1",
      plano_proximo: null, preco_proximo: null, plano_proximo_desde: null,
      arrependimento_desde: "2026-11-20", troca_arrependimento_desde: null, troca_cobranca: null,
    });
    expect(estado.chamadas).toEqual(["valor:sub_1:40", "cancelarCob:pay_ren", "estornar:pay_troca"]);
    expect(estado.cobrancas.get("pay_troca")!.status).toBe("ESTORNADA");
    expect(estado.cobrancas.get("pay_mes")!.status).toBe("PAGA");
    expect(estado.cobrancas.get("pay_ren")!.status).toBe("CANCELADA");
    expect(estado.eventos[0]).toMatchObject({ tipo: "troca", plano_atual: "plano2", descida_desfeita: true, estornos: [{ id: "pay_troca", ok: true }] });
  });

  it("descida que já começou: só devolve a taxa (não mexe no plano, no Asaas nem nas renovações)", async () => {
    const { estado, deps } = criarDeps({ desde: null, troca, cobrancas });
    const r = await arrependerNucleo(deps);
    expect(r).toMatchObject({ tipo: "troca", estornadas: 1, valorEstornado: 10, descidaDesfeita: false });
    expect(estado.chamadas).toEqual(["estornar:pay_troca"]);
    expect(estado.cobrancas.get("pay_ren")!.status).toBe("PENDENTE");
    expect(estado.ass).toMatchObject({ plano_id: "plano2", troca_arrependimento_desde: null });
  });

  it("C2: mês no plano menor já pago (desde <= valido_ate): só devolve a taxa e a descida continua", async () => {
    // Pagou a taxa, depois pagou adiantado o mês seguinte pelo preço menor: valido_ate passou de 10/01 para 10/02.
    const { estado, deps } = criarDeps({ desde: null, troca: agendada, cobrancas });
    estado.ass.valido_ate = "2027-02-10";
    const r = await arrependerNucleo(deps);
    expect(r).toMatchObject({ tipo: "troca", estornadas: 1, valorEstornado: 10, descidaDesfeita: false });
    expect(estado.chamadas).toEqual(["estornar:pay_troca"]); // sem voltar o valor no Asaas, sem cancelar renovações
    expect(estado.ass).toMatchObject({ plano_id: "plano2", plano_proximo: "plano1", preco_proximo: 30, plano_proximo_desde: "2027-01-11", troca_arrependimento_desde: null });
    expect(estado.cobrancas.get("pay_ren")!.status).toBe("PENDENTE");
  });

  it("rr2: mês no plano menor pago entre a leitura e a gravação: não desfaz a descida, só devolve a taxa", async () => {
    const { estado, deps } = criarDeps({ desde: null, troca: agendada, cobrancas });
    const ler = deps.lerAssinatura;
    deps.lerAssinatura = async () => {
      const lida = await ler();
      estado.ass.valido_ate = "2027-02-10"; // o webhook do mês menor chega logo depois da leitura
      return lida;
    };
    const r = await arrependerNucleo(deps);
    expect(r).toMatchObject({ tipo: "troca", jaFeito: false, estornadas: 1, descidaDesfeita: false });
    expect(estado.chamadas).toEqual(["estornar:pay_troca"]);
    expect(estado.ass).toMatchObject({ plano_proximo: "plano1", plano_proximo_desde: "2027-01-11", troca_arrependimento_desde: null });
    expect(estado.cobrancas.get("pay_ren")!.status).toBe("PENDENTE");
  });

  it("falha ao voltar o valor no Asaas vira pendência para o admin, com o valor certo e só o código", async () => {
    const falha = criarDeps({ desde: null, troca: agendada, cobrancas, valorFalha: true });
    const r = await arrependerNucleo(falha.deps);
    expect(r.tipo).toBe("troca");
    expect(falha.estado.pendencias).toEqual([{ sub: "sub_1", valor: 40, erro: "ASAAS_HTTP_500" }]);
    expect(falha.estado.ass).toMatchObject({ plano_proximo: null });
    const ok = criarDeps({ desde: null, troca: agendada, cobrancas });
    await arrependerNucleo(ok.deps);
    expect(ok.estado.pendencias).toEqual([]);
  });

  it("falha ao registrar a pendência do valor só fica no log; a descida é desfeita mesmo assim", async () => {
    const falha = criarDeps({ desde: null, troca: agendada, cobrancas, valorFalha: true });
    falha.deps.registrarPendenciaValor = async () => {
      throw new Error("banco fora");
    };
    const r = await arrependerNucleo(falha.deps);
    expect(r.estornadas).toBe(1);
    expect(falha.estado.falhas.join(" ")).toContain("pendência");
  });

  it("renovação manual: não chama o Asaas para o valor e cancela a renovação aberta pelo preço menor", async () => {
    const manual = criarDeps({ desde: null, sub: null, troca: agendada, cobrancas });
    await arrependerNucleo(manual.deps);
    expect(manual.estado.chamadas.some((c) => c.startsWith("valor:"))).toBe(false);
    expect(manual.estado.cobrancas.get("pay_ren")!.status).toBe("CANCELADA");
  });

  it("taxa recusada pelo Asaas: ESTORNO_FALHOU e a descida é desfeita mesmo assim", async () => {
    const { estado, deps } = criarDeps({ desde: null, troca: agendada, cobrancas, estornoFalha: new Set(["pay_troca"]) });
    const r = await arrependerNucleo(deps);
    expect(r).toMatchObject({ tipo: "troca", estornadas: 0, falhas: 1, valorPendente: 10 });
    expect(estado.cobrancas.get("pay_troca")!.status).toBe("ESTORNO_FALHOU");
    expect(estado.ass).toMatchObject({ plano_proximo: null });
  });

  it("com o prazo da contratação aberto, vale a contratação (desfaz tudo); fora dos dois prazos, recusa", async () => {
    const contratacao = criarDeps({ desde: "2026-12-10", troca: agendada, cobrancas: cobrancas.slice(1) });
    expect((await arrependerNucleo(contratacao.deps)).tipo).toBe("contratacao");
    expect(contratacao.estado.ass.valido_ate).toBeNull();
    const fora = criarDeps({ desde: null, troca: { ...agendada, desde: "2026-12-01" }, cobrancas });
    await expect(arrependerNucleo(fora.deps)).rejects.toThrow("ARREPENDIMENTO_FORA_DO_PRAZO");
    expect(fora.estado.chamadas).toEqual([]);
  });

  it("clique duplo: a taxa é devolvida uma vez só", async () => {
    const { estado, deps } = criarDeps({ desde: null, troca: agendada, cobrancas });
    const [a, b] = await Promise.all([arrependerNucleo(deps), arrependerNucleo(deps)]);
    expect([a.jaFeito, b.jaFeito].sort()).toEqual([false, true]);
    expect(estado.chamadas.filter((c) => c === "estornar:pay_troca")).toHaveLength(1);
    expect(estado.chamadas.filter((c) => c.startsWith("valor:"))).toHaveLength(1);
  });

  it("texto da tela", () => {
    const r = {
      tipo: "troca" as const, jaFeito: false, estornadas: 1, falhas: 0, valorEstornado: 10, valorPendente: 0,
      planoAnterior: "plano2", precoAnterior: 40, descidaDesfeita: true, planoDescida: "plano1",
    };
    const t = textoArrependimento(r, () => "Plano 2");
    expect(t).toContain("a descida de plano foi desfeita");
    expect(t).toContain("Você continua no Plano 2 por R$ 40,00 por mês, com a mesma validade do período já pago.");
    expect(t).toContain("devolução de R$ 10,00");
    expect(textoArrependimento({ ...r, descidaDesfeita: false })).toContain("O mês no plano menor já tinha sido pago");
    expect(textoArrependimento({ ...r, jaFeito: true })).toBe("Sua desistência da descida de plano já tinha sido feita.");
  });
});

describe("textoArrependimento", () => {
  const base = { tipo: "contratacao" as const, jaFeito: false, estornadas: 0, falhas: 0, valorEstornado: 0, valorPendente: 0 };
  it("sem pagamento, com estorno, com falha e repetido", () => {
    expect(textoArrependimento(base)).toContain("nada tinha sido cobrado");
    expect(textoArrependimento({ ...base, estornadas: 2, valorEstornado: 37.5 })).toContain("devolução de R$ 37,50");
    const comFalha = textoArrependimento({ ...base, estornadas: 1, falhas: 1, valorEstornado: 7, valorPendente: 30 });
    expect(comFalha).toContain("R$ 7,00");
    expect(comFalha).toContain("Não conseguimos pedir a devolução de R$ 30,00 automaticamente");
    expect(textoArrependimento({ ...base, jaFeito: true })).toBe("Sua contratação já tinha sido desfeita.");
  });
});
