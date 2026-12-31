import { describe, expect, it } from "vitest";
import { camposDoMesAvulso, diaSeguinte, validoAteAposRenovacaoAvulsa } from "@/lib/planos/renovacao";

describe("validoAteAposRenovacaoAvulsa (renovação manual de 1 mês)", () => {
  it("antes do vencimento: soma a partir do valido_ate atual (não perde os dias pagos)", () => {
    expect(validoAteAposRenovacaoAvulsa({ validoAte: "2026-12-20", pagoEm: "2026-12-12", vencimento: "2026-12-12" })).toBe("2027-01-20");
  });

  it("no último dia do plano: soma a partir do próprio valido_ate", () => {
    expect(validoAteAposRenovacaoAvulsa({ validoAte: "2026-12-12", pagoEm: "2026-12-12", vencimento: "2026-12-10" })).toBe("2027-01-12");
  });

  it("depois do vencimento: o ciclo conta a partir do dia do pagamento", () => {
    expect(validoAteAposRenovacaoAvulsa({ validoAte: "2026-12-01", pagoEm: "2026-12-12", vencimento: "2026-12-05" })).toBe("2027-01-12");
  });

  it("pago nos 3 dias para regularizar: o novo mês começa no fim do período anterior (spec 6.18)", () => {
    expect(validoAteAposRenovacaoAvulsa({ validoAte: "2026-12-10", pagoEm: "2026-12-13", vencimento: "2026-12-13" })).toBe("2027-01-10");
    // No D+4 já é vencido: conta do dia do pagamento.
    expect(validoAteAposRenovacaoAvulsa({ validoAte: "2026-12-10", pagoEm: "2026-12-14", vencimento: "2026-12-14" })).toBe("2027-01-14");
  });

  it("primeiro pagamento (sem valido_ate): a partir do dia do pagamento", () => {
    expect(validoAteAposRenovacaoAvulsa({ validoAte: null, pagoEm: "2026-12-12", vencimento: "2026-12-12" })).toBe("2027-01-12");
  });

  it("primeira cobrança do mês livre paga adiantada: o ciclo começa no fim do mês livre", () => {
    expect(validoAteAposRenovacaoAvulsa({ validoAte: null, pagoEm: "2026-12-12", vencimento: "2026-12-30" })).toBe("2027-01-30");
  });

  it("fim de mês: 31/01 vira 28/02", () => {
    expect(validoAteAposRenovacaoAvulsa({ validoAte: "2026-12-31", pagoEm: "2027-01-31", vencimento: "2027-01-31" })).toBe("2027-02-28");
  });
});

describe("diaSeguinte", () => {
  it("vira mês e ano", () => {
    expect(diaSeguinte("2026-12-31")).toBe("2027-01-01");
    expect(diaSeguinte("2027-02-28")).toBe("2027-03-01");
  });
});

describe("camposDoMesAvulso (o que o pagamento do mês avulso muda)", () => {
  const pg = (planoId: string, valor: number, pagoEm = "2026-12-12") => ({ planoId, valor, pagoEm, vencimento: pagoEm });

  it("plano vencido: o plano pago vale já; as taxas de troca anteriores ao ciclo novo saem", () => {
    const r = camposDoMesAvulso({ plano_id: "plano3", valido_ate: "2026-12-01", plano_proximo: "plano1" }, pg("plano1", 30));
    expect(r.campos).toEqual({
      valido_ate: "2027-01-12", plano_id: "plano1", preco_contratado: 30, plano_proximo: null, preco_proximo: null, plano_proximo_desde: null,
    });
    expect(r.cicloDasTrocas).toBe("2027-01-12");
  });

  it("plano valendo, mesmo plano: só estende; a taxa de troca do ciclo em curso continua valendo", () => {
    const r = camposDoMesAvulso({ plano_id: "plano1", valido_ate: "2026-12-20", plano_proximo: null }, pg("plano1", 30));
    expect(r.campos).toEqual({ valido_ate: "2027-01-20", preco_contratado: 30, plano_proximo: null, preco_proximo: null });
    expect(r.cicloDasTrocas).toBe("2026-12-20");
  });

  it("plano valendo com descida agendada: o plano maior segue até o fim do ciclo pago; o menor vale no dia seguinte", () => {
    const r = camposDoMesAvulso({ plano_id: "plano3", valido_ate: "2026-12-20", plano_proximo: "plano1" }, pg("plano1", 30));
    expect(r.campos).toEqual({ valido_ate: "2027-01-20", plano_proximo: "plano1", preco_proximo: 30, plano_proximo_desde: "2026-12-21" });
    expect(r.campos).not.toHaveProperty("plano_id");
    expect(r.cicloDasTrocas).toBe("2026-12-20");
  });

  it("segundo mês pago antes da troca: mantém a data da troca e estende de novo", () => {
    const r = camposDoMesAvulso(
      { plano_id: "plano3", valido_ate: "2027-01-20", plano_proximo: "plano1", plano_proximo_desde: "2026-12-21" },
      pg("plano1", 30, "2026-12-15"),
    );
    expect(r.campos).toMatchObject({ valido_ate: "2027-02-20", plano_proximo_desde: "2026-12-21" });
  });

  it("descida paga agendada e mês pago no plano atual: o ciclo pago fica no plano atual e a descida passa para o seguinte", () => {
    const r = camposDoMesAvulso(
      { plano_id: "plano3", valido_ate: "2026-12-20", plano_proximo: "plano1", plano_proximo_desde: "2026-12-21" },
      pg("plano3", 50),
    );
    expect(r.campos).toEqual({ valido_ate: "2027-01-20", preco_contratado: 50, plano_proximo_desde: "2027-01-21" });
  });

  it("pago nos 3 dias para regularizar conta como valendo (não é contratação nova)", () => {
    const r = camposDoMesAvulso({ plano_id: "plano1", valido_ate: "2026-12-10", plano_proximo: null }, pg("plano1", 30, "2026-12-13"));
    expect(r.campos).toEqual({ valido_ate: "2027-01-10", preco_contratado: 30, plano_proximo: null, preco_proximo: null });
  });

  it("no último dia do plano ainda conta como valendo", () => {
    const r = camposDoMesAvulso({ plano_id: "plano3", valido_ate: "2026-12-12", plano_proximo: "plano1" }, pg("plano1", 30));
    expect(r.campos).toMatchObject({ valido_ate: "2027-01-12", plano_proximo_desde: "2026-12-13" });
  });
});
