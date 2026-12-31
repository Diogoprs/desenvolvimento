import { describe, expect, it, vi } from "vitest";
import {
  ErroAsaas,
  atualizarValorAssinatura,
  cancelarCobrancaAsaas,
  estornarCobrancaAsaas,
  criarAssinatura,
  criarCobrancaAvulsa,
  cobrancaPendenteDaAssinatura,
} from "@/lib/asaas/cliente";

const opc = (f: typeof fetch) => ({ fetch: f, url: "https://sandbox.exemplo.test/v3", chave: "chave-de-teste" });
const resposta = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status });

describe("cliente Asaas", () => {
  it("criarAssinatura envia POST /subscriptions mensal com o header access_token", async () => {
    const f = vi.fn(async () => resposta(200, { id: "sub_1" }));
    const r = await criarAssinatura(
      { customer: "cus_1", valor: 30, proximoVencimento: "2026-12-12", descricao: "Plano 1", externalReference: "assinatura:p1:plano1" },
      opc(f as unknown as typeof fetch),
    );
    expect(r).toEqual({ id: "sub_1" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://sandbox.exemplo.test/v3/subscriptions");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).access_token).toBe("chave-de-teste");
    expect((init.headers as Record<string, string>)["User-Agent"]).toBe("treinador-treinados");
    const corpo = JSON.parse(init.body as string);
    expect(corpo).toMatchObject({ cycle: "MONTHLY", billingType: "UNDEFINED", value: 30, nextDueDate: "2026-12-12" });
  });

  it("erro 400 vira ErroAsaas com status, código e descrição (a mensagem não leva a descrição)", async () => {
    const f = vi.fn(async () => resposta(400, { errors: [{ code: "invalid_cpfCnpj", description: "CPF inválido." }] }));
    const e = await criarAssinatura(
      { customer: "c", valor: 1, proximoVencimento: "2026-12-12", descricao: "d", externalReference: "r" },
      opc(f as unknown as typeof fetch),
    ).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ErroAsaas);
    expect(e).toMatchObject({ status: 400, codigo: "invalid_cpfCnpj", descricao: "CPF inválido." });
    expect((e as Error).message).not.toContain("CPF");
  });

  it("atualizarValorAssinatura também atualiza a mensalidade pendente", async () => {
    const f = vi.fn(async () => resposta(200, {}));
    await atualizarValorAssinatura("sub_1", 40, opc(f as unknown as typeof fetch));
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://sandbox.exemplo.test/v3/subscriptions/sub_1");
    expect(JSON.parse(init.body as string)).toEqual({ value: 40, updatePendingPayments: true });
  });

  it("criarCobrancaAvulsa devolve id e invoiceUrl; cobrancaPendente devolve null sem pendências", async () => {
    const f1 = vi.fn(async () => resposta(200, { id: "pay_1", invoiceUrl: "https://fatura.test/1" }));
    expect(
      await criarCobrancaAvulsa({ customer: "c", valor: 5, vencimento: "2026-12-12", descricao: "Troca", externalReference: "troca:p1:plano2" }, opc(f1 as unknown as typeof fetch)),
    ).toEqual({ id: "pay_1", invoiceUrl: "https://fatura.test/1" });
    const f2 = vi.fn(async () => resposta(200, { data: [] }));
    expect(await cobrancaPendenteDaAssinatura("sub_1", opc(f2 as unknown as typeof fetch))).toBeNull();
  });

  it("cobrancaPendente com OVERDUE pede a mensalidade atrasada", async () => {
    const f = vi.fn(async () => resposta(200, { data: [{ id: "pay_v", invoiceUrl: "https://fatura.test/v" }] }));
    expect(await cobrancaPendenteDaAssinatura("sub_1", opc(f as unknown as typeof fetch), "OVERDUE")).toEqual({
      id: "pay_v",
      invoiceUrl: "https://fatura.test/v",
    });
    const [url] = f.mock.calls[0] as unknown as [string];
    expect(url).toBe("https://sandbox.exemplo.test/v3/subscriptions/sub_1/payments?status=OVERDUE");
  });

  it("cancelarCobrancaAsaas envia DELETE /payments/:id e aceita 404", async () => {
    const f = vi.fn(async () => resposta(200, { deleted: true }));
    await cancelarCobrancaAsaas("pay_t", opc(f as unknown as typeof fetch));
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://sandbox.exemplo.test/v3/payments/pay_t");
    expect(init.method).toBe("DELETE");
    const f404 = vi.fn(async () => resposta(404, {}));
    await expect(cancelarCobrancaAsaas("pay_x", opc(f404 as unknown as typeof fetch))).resolves.toBeUndefined();
    const f500 = vi.fn(async () => resposta(500, {}));
    await expect(cancelarCobrancaAsaas("pay_x", opc(f500 as unknown as typeof fetch))).rejects.toBeInstanceOf(ErroAsaas);
  });
  it("estornarCobrancaAsaas envia POST /payments/:id/refund (valor total) com prazo de resposta", async () => {
    const f = vi.fn(async () => resposta(200, { id: "pay_1", status: "REFUNDED" }));
    await estornarCobrancaAsaas("pay_1", opc(f as unknown as typeof fetch));
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://sandbox.exemplo.test/v3/payments/pay_1/refund");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ description: "Arrependimento (CDC art. 49)" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const f400 = vi.fn(async () => resposta(400, { errors: [{ code: "invalid_action", description: "Saldo insuficiente" }] }));
    await expect(estornarCobrancaAsaas("pay_x", opc(f400 as unknown as typeof fetch))).rejects.toMatchObject({ status: 400, message: "ASAAS_HTTP_400" });
  });

  it("estornarCobrancaAsaas com valor faz o estorno parcial (campo value)", async () => {
    const f = vi.fn(async () => resposta(200, { id: "pay_2", status: "RECEIVED" }));
    await estornarCobrancaAsaas("pay_2", opc(f as unknown as typeof fetch), 10);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://sandbox.exemplo.test/v3/payments/pay_2/refund");
    expect(JSON.parse(init.body as string)).toEqual({ value: 10, description: "Arrependimento da troca de plano (CDC art. 49)" });
  });
});
