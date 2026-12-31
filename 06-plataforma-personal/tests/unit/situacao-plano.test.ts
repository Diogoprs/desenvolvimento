import { describe, expect, it } from "vitest";
import { dataEmSP, situacaoDoPlano, textoFaixa } from "@/lib/planos/situacao";

const nomes = { nomeDe: (id: string) => ({ plano1: "Plano 1", plano2: "Plano 2", plano3: "Plano 3" })[id] ?? id, limiteGratis: 10 };

describe("situacaoDoPlano", () => {
  it("conta nova: mês livre até o dia anterior a somarUmMes(cadastro)", () => {
    const s = situacaoDoPlano(null, "2026-12-08", "2026-12-08");
    expect(s).toEqual({ tipo: "experiencia", ate: "2027-01-07", faltam: 31, aviso: false });
    expect(textoFaixa(s, nomes)).toBe("Mês grátis com limites do Plano 3: faltam 31 dias (até 07/01)");
  });

  it("mês livre: aviso nos 5 dias finais e singular no último dia", () => {
    expect(situacaoDoPlano(null, "2026-12-08", "2027-01-02")).toMatchObject({ faltam: 6, aviso: false });
    expect(situacaoDoPlano(null, "2026-12-08", "2027-01-03")).toMatchObject({ faltam: 5, aviso: true });
    const ultimo = situacaoDoPlano(null, "2026-12-08", "2027-01-07");
    expect(ultimo).toMatchObject({ tipo: "experiencia", faltam: 1, aviso: true });
    expect(textoFaixa(ultimo, nomes)).toBe("Mês grátis com limites do Plano 3: falta 1 dia (até 07/01)");
  });

  it("assinar no mês livre não muda a faixa enquanto o mês livre dura", () => {
    const s = situacaoDoPlano({ plano_id: "plano1", valido_ate: "2027-02-07" }, "2026-12-08", "2026-12-20");
    expect(s.tipo).toBe("experiencia");
  });

  it("quem já assinou no mês livre não vê o aviso do fim do mês livre (Task H2, B)", () => {
    // Sem assinatura: aviso nos 5 dias finais.
    expect(situacaoDoPlano(null, "2026-12-08", "2027-01-05")).toMatchObject({ tipo: "experiencia", aviso: true });
    // Já pagou (valido_ate adiante): sem aviso.
    expect(situacaoDoPlano({ plano_id: "plano1", valido_ate: "2027-02-07" }, "2026-12-08", "2027-01-05")).toMatchObject({ tipo: "experiencia", aviso: false });
    // Renovação automática agendada (a primeira cobrança vence no fim do mês livre): sem aviso.
    expect(
      situacaoDoPlano({ plano_id: "plano2", valido_ate: null }, "2026-12-08", "2027-01-05", { renovacaoAutomatica: true }),
    ).toMatchObject({ tipo: "experiencia", aviso: false });
    // Assinatura sem pagamento e sem renovação automática (fatura avulsa em aberto): o aviso continua.
    expect(situacaoDoPlano({ plano_id: "plano1", valido_ate: null }, "2026-12-08", "2027-01-05")).toMatchObject({ aviso: true });
  });

  it("plano pago: 'Plano X até DD/MM', aviso nos 5 dias finais (o dia do vencimento conta)", () => {
    const s = situacaoDoPlano({ plano_id: "plano2", valido_ate: "2027-03-12" }, "2026-01-01", "2027-02-20");
    expect(s).toEqual({ tipo: "pago", planoId: "plano2", ate: "2027-03-12", faltam: 21, aviso: false });
    expect(textoFaixa(s, nomes)).toBe("Plano 2 até 12/03");
    expect(situacaoDoPlano({ plano_id: "plano2", valido_ate: "2027-03-12" }, "2026-01-01", "2027-03-08")).toMatchObject({ faltam: 5, aviso: true });
    expect(situacaoDoPlano({ plano_id: "plano2", valido_ate: "2027-03-12" }, "2026-01-01", "2027-03-12")).toMatchObject({ tipo: "pago", faltam: 1 });
  });

  it("grátis: depois do mês livre, sem pagamento registrado", () => {
    const s = situacaoDoPlano(null, "2026-10-01", "2026-12-08");
    expect(s).toEqual({ tipo: "gratis" });
    expect(textoFaixa(s, nomes)).toBe("Plano Grátis: até 10 de cada item");
    // primeira fatura em aberto (valido_ate nulo) também é grátis
    expect(situacaoDoPlano({ plano_id: "plano1", valido_ate: null }, "2026-10-01", "2026-12-08")).toEqual({ tipo: "gratis" });
  });

  it("3 dias para regularizar: do D+1 ao D+3, com o prazo na faixa (spec 6.18)", () => {
    const s = situacaoDoPlano({ plano_id: "plano1", valido_ate: "2026-12-07" }, "2026-01-01", "2026-12-08");
    expect(s).toEqual({ tipo: "regularizar", planoId: "plano1", venceu: "2026-12-07", ate: "2026-12-10", faltam: 3 });
    expect(textoFaixa(s, nomes)).toBe("Seu plano venceu em 07/12: regularize até 10/12 para não perder os limites");
    expect(situacaoDoPlano({ plano_id: "plano1", valido_ate: "2026-12-07" }, "2026-01-01", "2026-12-10")).toMatchObject({ tipo: "regularizar", faltam: 1 });
  });

  it("vencido: do D+4 em diante, fora do mês livre", () => {
    const s = situacaoDoPlano({ plano_id: "plano1", valido_ate: "2026-12-07" }, "2026-01-01", "2026-12-11");
    expect(s).toEqual({ tipo: "vencido" });
    expect(textoFaixa(s, nomes)).toBe("Seu plano venceu: itens acima do limite estão ocultos");
  });
});

describe("dataEmSP", () => {
  it("usa o dia de São Paulo, não o UTC", () => {
    expect(dataEmSP("2026-12-09T02:30:00Z")).toBe("2026-12-08");
    expect(dataEmSP(new Date("2026-12-09T03:30:00Z"))).toBe("2026-12-09");
  });
});
