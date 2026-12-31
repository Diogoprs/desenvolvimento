// Webhook do Asaas: falha que nova tentativa não resolve responde 200 com pendência para o admin; falha
// passageira continua 500.
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErroAsaas } from "@/lib/asaas/cliente";
import {
  codigoFalhaPermanente,
  ErroAssinaturaAusente,
  ErroEventoInvalido,
  processarEventoAsaas,
  responderEventoAsaas,
  type DepsWebhook,
  type EventoAsaas,
} from "@/lib/asaas/webhook";
import type { NovaPendencia } from "@/lib/asaas/pendencias";

const rota = vi.hoisted(() => ({ pendencias: [] as { tipo: string; asaasId: string; erro: string }[] }));
vi.mock("@/lib/asaas/deps-reais", () => ({
  depsReais: () => ({
    registrarPendencia: async (p: { tipo: string; asaasId: string; erro: string }) => void rota.pendencias.push(p),
    avisar: () => undefined,
  }),
}));

const PERSONAL = "4b7c2a1e-7d1f-4a51-9a0e-2f6f0c1d2e3f";

function criarDeps(o: Partial<DepsWebhook> = {}) {
  const estado = { pendencias: [] as NovaPendencia[], avisos: [] as string[], registrados: [] as string[] };
  const proprias: Partial<DepsWebhook> = {
    jaProcessado: async () => false,
    registrar: async (id) => void estado.registrados.push(id),
    registrarPendencia: async (p) => void estado.pendencias.push(p),
    avisar: (m) => void estado.avisos.push(m),
    resolverCancelamentoDaCobrancaPaga: async () => undefined,
    ...o,
  };
  // O que o teste não usa falha alto, para nenhum caminho passar despercebido.
  const deps = new Proxy(proprias, {
    get(alvo, chave: string) {
      if (chave in alvo) return alvo[chave as keyof DepsWebhook];
      return async () => {
        throw new Error(`dependência inesperada: ${chave}`);
      };
    },
  }) as DepsWebhook;
  return { estado, deps };
}

const evento = (extra: Partial<NonNullable<EventoAsaas["payment"]>> = {}): EventoAsaas => ({
  id: "evt_1",
  event: "PAYMENT_CONFIRMED",
  payment: { id: "pay_1", externalReference: `assinatura:${PERSONAL}:plano1`, value: 30, dueDate: "2026-12-12", status: "RECEIVED", ...extra },
});

const comCodigo = (code: string) => Object.assign(new Error("Falha ao salvar cobrança."), { code });

describe("codigoFalhaPermanente", () => {
  it("permanentes: dado inválido, assinatura ausente, restrição do banco, exceção de validação, 4xx do Asaas", () => {
    expect(codigoFalhaPermanente(new ErroEventoInvalido("VALOR_INVALIDO"))).toBe("VALOR_INVALIDO");
    expect(codigoFalhaPermanente(new ErroAssinaturaAusente())).toBe("ASSINATURA_AUSENTE");
    expect(codigoFalhaPermanente(comCodigo("23503"))).toBe("BANCO_23503");
    expect(codigoFalhaPermanente(comCodigo("23502"))).toBe("BANCO_23502");
    expect(codigoFalhaPermanente(comCodigo("22P02"))).toBe("BANCO_22P02");
    expect(codigoFalhaPermanente(comCodigo("P0001"))).toBe("BANCO_P0001");
    // Único e exclusão podem vir de duas entregas ao mesmo tempo: passageiras (500).
    expect(codigoFalhaPermanente(comCodigo("23505"))).toBeNull();
    expect(codigoFalhaPermanente(comCodigo("23P01"))).toBeNull();
    expect(codigoFalhaPermanente(new ErroAsaas(404, "", ""))).toBe("ASAAS_HTTP_404");
    expect(codigoFalhaPermanente(new ErroAsaas(400, "", ""))).toBe("ASAAS_HTTP_400");
  });

  it("passageiras: banco fora do ar ou lento, rede, 5xx/429 do Asaas, erro sem código", () => {
    expect(codigoFalhaPermanente(comCodigo("57014"))).toBeNull(); // tempo esgotado
    expect(codigoFalhaPermanente(comCodigo("08006"))).toBeNull(); // conexão
    expect(codigoFalhaPermanente(comCodigo("40001"))).toBeNull(); // serialização
    expect(codigoFalhaPermanente(comCodigo("53300"))).toBeNull(); // conexões demais
    expect(codigoFalhaPermanente(comCodigo("42703"))).toBeNull(); // banco e código fora de sincronia (deploy)
    expect(codigoFalhaPermanente(comCodigo("PGRST301"))).toBeNull();
    expect(codigoFalhaPermanente(comCodigo(""))).toBeNull(); // fetch failed
    expect(codigoFalhaPermanente(new Error("Falha ao consultar evento."))).toBeNull();
    expect(codigoFalhaPermanente(new TypeError("fetch failed"))).toBeNull();
    expect(codigoFalhaPermanente(new ErroAsaas(503, "", ""))).toBeNull();
    expect(codigoFalhaPermanente(new ErroAsaas(429, "", ""))).toBeNull();
    expect(codigoFalhaPermanente(new ErroAsaas(401, "", ""))).toBeNull(); // chave errada: corrige e o Asaas reenvia
    const tempo = new Error("x");
    tempo.name = "TimeoutError";
    expect(codigoFalhaPermanente(tempo)).toBeNull();
  });
});

describe("responderEventoAsaas", () => {
  it("processado: 200", async () => {
    const { deps } = criarDeps();
    expect(await responderEventoAsaas(evento(), deps, async () => "processado")).toBe(200);
  });

  it("restrição do banco (personal apagado, valor ausente): 200, pendência evento_com_erro e aviso", async () => {
    const { deps, estado } = criarDeps();
    const status = await responderEventoAsaas(evento(), deps, async () => {
      throw comCodigo("23503");
    });
    expect(status).toBe(200);
    expect(estado.pendencias).toEqual([
      { tipo: "evento_com_erro", asaasId: "pay_1", personalId: PERSONAL, valor: 30, erro: "BANCO_23503" },
    ]);
    expect(estado.avisos.join("\n")).toContain("evt_1");
    // Sem dados pessoais no log.
    expect(estado.avisos.join("\n")).not.toContain(PERSONAL);
  });

  it("falha passageira (banco fora do ar): 500, sem pendência", async () => {
    const { deps, estado } = criarDeps();
    const status = await responderEventoAsaas(evento(), deps, async () => {
      throw comCodigo("57014");
    });
    expect(status).toBe(500);
    expect(estado.pendencias).toEqual([]);
  });

  it("permanente, mas a pendência não grava (banco caiu no meio): 500, para não perder o evento", async () => {
    const { deps } = criarDeps({
      registrarPendencia: async () => {
        throw new Error("FALHA_PENDENCIA");
      },
    });
    expect(await responderEventoAsaas(evento(), deps, async () => { throw comCodigo("23502"); })).toBe(500);
  });

  it("referência que não é de um personal (id fora do formato): pendência sem personal", async () => {
    const { deps, estado } = criarDeps();
    const ev = evento({ externalReference: "assinatura:abc:plano1", value: undefined as unknown as number });
    expect(await responderEventoAsaas(ev, deps, async () => { throw new ErroEventoInvalido("VALOR_INVALIDO"); })).toBe(200);
    expect(estado.pendencias[0]).toMatchObject({ tipo: "evento_com_erro", asaasId: "pay_1", personalId: null, valor: null });
  });

  it("evento de assinatura sem payment: a pendência usa o id da assinatura", async () => {
    const { deps, estado } = criarDeps();
    const ev: EventoAsaas = { id: "evt_2", event: "SUBSCRIPTION_DELETED", subscription: { id: "sub_9" } };
    expect(await responderEventoAsaas(ev, deps, async () => { throw comCodigo("23514"); })).toBe(200);
    expect(estado.pendencias[0]).toMatchObject({ asaasId: "sub_9", personalId: null });
  });

  it("de ponta a ponta: pagamento sem valor vira ErroEventoInvalido antes de tocar no banco", async () => {
    const { deps, estado } = criarDeps();
    const ev = evento({ value: undefined as unknown as number });
    await expect(processarEventoAsaas(ev, deps)).rejects.toBeInstanceOf(ErroEventoInvalido);
    expect(await responderEventoAsaas(ev, deps)).toBe(200);
    expect(estado.pendencias[0]).toMatchObject({ erro: "VALOR_INVALIDO", personalId: PERSONAL });
    expect(estado.registrados).toEqual([]);
  });
});

describe("rota /api/asaas/webhook: corpo que não é JSON", () => {
  const original = process.env.ASAAS_WEBHOOK_TOKEN;
  afterEach(() => {
    process.env.ASAAS_WEBHOOK_TOKEN = original;
  });

  it("com o token certo: 200 e pendência (o Asaas não pausa a fila)", async () => {
    process.env.ASAAS_WEBHOOK_TOKEN = "segredo-de-teste";
    const { POST } = await import("@/app/api/asaas/webhook/route");
    const r = await POST(
      new Request("http://x/api/asaas/webhook", { method: "POST", body: "{nao é json", headers: { "asaas-access-token": "segredo-de-teste" } }),
    );
    expect(r.status).toBe(200);
    expect(rota.pendencias).toEqual([expect.objectContaining({ tipo: "evento_com_erro", asaasId: "CORPO_INVALIDO", erro: "CORPO_INVALIDO" })]);
  });
});
