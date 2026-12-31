import { describe, expect, it } from "vitest";
import { ErroAsaas } from "@/lib/asaas/cliente";
import { reprocessarPendencias, type DepsPendencias, type NovaPendencia, type PendenciaAberta } from "@/lib/asaas/pendencias";

function criar(abertas: PendenciaAberta[], over: Partial<DepsPendencias> = {}) {
  const passos: string[] = [];
  const registradas: NovaPendencia[] = [];
  const logs: string[] = [];
  const d: DepsPendencias = {
    assinaturasDeContasEncerradas: async () => [],
    listarPendencias: async () => abertas,
    registrarPendencia: async (p) => void registradas.push(p),
    resolverPendencia: async (id) => void passos.push(`resolver:${id}`),
    cobrancaJaPaga: async () => false,
    cancelarAssinaturaAsaas: async (id) => void passos.push(`cancelarSub:${id}`),
    cancelarCobrancaAsaas: async (id) => void passos.push(`cancelarCob:${id}`),
    atualizarValorAssinaturaAsaas: async (id, v) => void passos.push(`valor:${id}:${v}`),
    limparAssinaturaCancelada: async (p, sub) => void passos.push(`limpar:${p}:${sub}`),
    marcarCobrancaCancelada: async (id) => void passos.push(`marcarCob:${id}`),
    valorEsperado: async () => 30,
    registrar: (m) => void logs.push(m),
    ...over,
  };
  return { d, passos, registradas, logs };
}

const pend = (o: Partial<PendenciaAberta>): PendenciaAberta => ({
  id: 1, tipo: "cancelar_assinatura", asaas_id: "sub_1", personal_id: "p1", valor: null, ...o,
});

describe("reprocessarPendencias (I3 e 16e m3)", () => {
  it("cancela a assinatura, limpa a cópia local e resolve", async () => {
    const { d, passos } = criar([pend({})]);
    expect(await reprocessarPendencias(d)).toEqual({ resolvidas: 1, falhas: 0 });
    expect(passos).toEqual(["cancelarSub:sub_1", "limpar:p1:sub_1", "resolver:1"]);
  });

  it("cobrança órfã: cancela no Asaas, marca a cópia local e resolve", async () => {
    const { d, passos } = criar([pend({ id: 2, tipo: "cancelar_cobranca", asaas_id: "pay_2" })]);
    await reprocessarPendencias(d);
    expect(passos).toEqual(["cancelarCob:pay_2", "marcarCob:pay_2", "resolver:2"]);
  });

  it("valor da assinatura: aplica o valor que a conta deve cobrar agora; assinatura trocada só resolve", async () => {
    const a = criar([pend({ id: 3, tipo: "valor_assinatura", valor: 25 })], { valorEsperado: async () => 25 });
    await reprocessarPendencias(a.d);
    expect(a.passos).toEqual(["valor:sub_1:25", "resolver:3"]);
    const b = criar([pend({ id: 4, tipo: "valor_assinatura", valor: 25 })], { valorEsperado: async () => null });
    await reprocessarPendencias(b.d);
    expect(b.passos).toEqual(["resolver:4"]);
  });

  it("m1: cobrança órfã que acabou paga não é cancelada; resolve como cobranca_paga (o admin devolve)", async () => {
    const passos: string[] = [];
    const { d } = criar([pend({ id: 5, tipo: "cancelar_cobranca", asaas_id: "pay_5" })], {
      cobrancaJaPaga: async (id) => id === "pay_5",
      resolverPendencia: async (id, r) => void passos.push(`resolver:${id}:${r}`),
      cancelarCobrancaAsaas: async (id) => void passos.push(`cancelarCob:${id}`),
    });
    expect(await reprocessarPendencias(d)).toEqual({ resolvidas: 1, falhas: 0 });
    expect(passos).toEqual(["resolver:5:cobranca_paga"]);
  });

  it("estornar_pagamento não é refeita (o admin devolve; o webhook resolve)", async () => {
    const { d, passos } = criar([pend({ id: 9, tipo: "estornar_pagamento", asaas_id: "pay_9" })]);
    expect(await reprocessarPendencias(d)).toEqual({ resolvidas: 0, falhas: 0 });
    expect(passos).toEqual([]);
  });

  it("as de conferir (estorno_no_asaas, contestacao, assinatura_apagada, evento_com_erro) também não são refeitas", async () => {
    const { d, passos } = criar([
      pend({ id: 10, tipo: "estorno_no_asaas", asaas_id: "pay_10" }),
      pend({ id: 11, tipo: "contestacao", asaas_id: "pay_11" }),
      pend({ id: 12, tipo: "assinatura_apagada", asaas_id: "sub_12" }),
      pend({ id: 13, tipo: "evento_com_erro", asaas_id: "pay_13" }),
    ]);
    expect(await reprocessarPendencias(d)).toEqual({ resolvidas: 0, falhas: 0 });
    expect(passos).toEqual([]);
  });

  it("falhou de novo: soma a tentativa com só o código, não resolve e segue com as outras", async () => {
    const { d, passos, registradas, logs } = criar([pend({ id: 1 }), pend({ id: 2, tipo: "cancelar_cobranca", asaas_id: "pay_2" })], {
      cancelarAssinaturaAsaas: async () => {
        throw new ErroAsaas(500, "x", "Fulana CPF 123");
      },
    });
    expect(await reprocessarPendencias(d)).toEqual({ resolvidas: 1, falhas: 1 });
    expect(passos).not.toContain("resolver:1");
    expect(passos).toContain("resolver:2");
    expect(registradas).toEqual([{ tipo: "cancelar_assinatura", asaasId: "sub_1", personalId: "p1", valor: null, erro: "ASAAS_HTTP_500" }]);
    expect(logs.join(" ")).not.toContain("Fulana");
  });

  it("conta encerrada com assinatura viva e sem pendência: cancela; se falhar, vira pendência", async () => {
    const ok = criar([], { assinaturasDeContasEncerradas: async () => [{ personal_id: "p5", asaas_subscription_id: "sub_5" }] });
    expect(await reprocessarPendencias(ok.d)).toEqual({ resolvidas: 1, falhas: 0 });
    expect(ok.passos).toEqual(["cancelarSub:sub_5", "limpar:p5:sub_5"]);

    const ruim = criar([], {
      assinaturasDeContasEncerradas: async () => [{ personal_id: "p5", asaas_subscription_id: "sub_5" }],
      cancelarAssinaturaAsaas: async () => {
        throw new Error("x");
      },
    });
    expect(await reprocessarPendencias(ruim.d)).toEqual({ resolvidas: 0, falhas: 1 });
    expect(ruim.registradas).toEqual([{ tipo: "cancelar_assinatura", asaasId: "sub_5", personalId: "p5", valor: null, erro: "FALHA" }]);
  });

  it("a mesma assinatura já pendente não é tentada duas vezes", async () => {
    const { d, passos } = criar([pend({ asaas_id: "sub_5", personal_id: "p5" })], {
      assinaturasDeContasEncerradas: async () => [{ personal_id: "p5", asaas_subscription_id: "sub_5" }],
    });
    await reprocessarPendencias(d);
    expect(passos.filter((p) => p === "cancelarSub:sub_5")).toHaveLength(1);
  });

  it("falha ao listar conta como falha e não lança", async () => {
    const { d } = criar([], {
      listarPendencias: async () => {
        throw new Error("x");
      },
      assinaturasDeContasEncerradas: async () => {
        throw new Error("x");
      },
    });
    expect(await reprocessarPendencias(d)).toEqual({ resolvidas: 0, falhas: 2 });
  });
});
