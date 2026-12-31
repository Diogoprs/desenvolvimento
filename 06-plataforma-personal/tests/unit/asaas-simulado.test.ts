import { afterEach, describe, expect, it, vi } from "vitest";

const reais = vi.hoisted(() => ({ estornar: vi.fn(async () => undefined), cancelarSub: vi.fn(async () => undefined) }));
vi.mock("@/lib/asaas/cliente", async (original) => ({
  ...(await original<typeof import("@/lib/asaas/cliente")>()),
  estornarCobrancaAsaas: reais.estornar,
  cancelarAssinaturaAsaas: reais.cancelarSub,
}));

import { cancelarAssinaturaOuSimular, estornarOuSimular, idSimulado } from "@/lib/asaas/simulado";

afterEach(() => {
  vi.unstubAllEnvs();
  reais.estornar.mockClear();
  reais.cancelarSub.mockClear();
});

describe("Asaas simulado (só desenvolvimento)", () => {
  it("sem DEV_FERRAMENTAS, até um id sim_ vai ao Asaas de verdade", async () => {
    vi.stubEnv("DEV_FERRAMENTAS", "");
    expect(idSimulado("sim_pay_1")).toBe(false);
    await estornarOuSimular("sim_pay_1");
    expect(reais.estornar).toHaveBeenCalledWith("sim_pay_1", undefined, undefined);
  });

  it("em produção nunca simula", () => {
    vi.stubEnv("DEV_FERRAMENTAS", "1");
    vi.stubEnv("NODE_ENV", "production");
    expect(idSimulado("sim_pay_1")).toBe(false);
  });

  it("com DEV_FERRAMENTAS=1: id sim_ não chama o Asaas; _falha simula a recusa; outros ids chamam o Asaas", async () => {
    vi.stubEnv("DEV_FERRAMENTAS", "1");
    vi.stubEnv("NODE_ENV", "development");
    await estornarOuSimular("sim_pay_1");
    await cancelarAssinaturaOuSimular("sim_sub_1");
    expect(reais.estornar).not.toHaveBeenCalled();
    expect(reais.cancelarSub).not.toHaveBeenCalled();
    await expect(estornarOuSimular("sim_pay_falha_1")).rejects.toMatchObject({ status: 400 });
    await estornarOuSimular("pay_real");
    expect(reais.estornar).toHaveBeenCalledWith("pay_real", undefined, undefined);
    // Estorno parcial: o valor vai junto.
    await estornarOuSimular("pay_real_2", 10);
    expect(reais.estornar).toHaveBeenCalledWith("pay_real_2", undefined, 10);
  });
});
