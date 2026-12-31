import { describe, expect, it } from "vitest";
import {
  DIAS_REGULARIZAR,
  emPeriodoExperiencia,
  emRegularizacao,
  fimRegularizar,
  planoEfetivo,
  planoEmVigor,
  somarUmMes,
  ultimoDiaExperiencia,
} from "@/lib/planos/ciclo";
import { decidirTroca, TAXA_DESCIDA, textoPreviaTroca } from "@/lib/planos/troca";

describe("somarUmMes", () => {
  it("mesmo dia no mês seguinte", () => {
    expect(somarUmMes("2026-12-12")).toBe("2027-01-12");
  });
  it("usa o último dia quando o dia não existe", () => {
    expect(somarUmMes("2027-01-31")).toBe("2027-02-28");
    expect(somarUmMes("2028-01-31")).toBe("2028-02-29");
  });
});

describe("planoEmVigor", () => {
  const ass = { plano_id: "plano2", valido_ate: "2026-12-06" };
  it("o dia do vencimento ainda vale", () => {
    expect(planoEmVigor(ass, "2026-12-06")).toBe("plano2");
  });
  it("3 dias para regularizar: do D+1 ao D+3 continua no plano pago; no D+4 volta para grátis (spec 6.18)", () => {
    expect(DIAS_REGULARIZAR).toBe(3);
    expect(planoEmVigor(ass, "2026-12-07")).toBe("plano2");
    expect(planoEmVigor(ass, "2026-12-09")).toBe("plano2");
    expect(planoEmVigor(ass, "2026-12-10")).toBe("gratis");
  });
  it("sem assinatura é grátis", () => {
    expect(planoEmVigor(null, "2026-12-06")).toBe("gratis");
    expect(planoEmVigor({ plano_id: "plano1", valido_ate: null }, "2026-12-06")).toBe("gratis");
  });
});

describe("emPeriodoExperiencia", () => {
  it("cadastro em 2026-12-06: livre até 2027-01-05, não em 2027-01-06", () => {
    expect(emPeriodoExperiencia("2026-12-06", "2026-12-06")).toBe(true);
    expect(emPeriodoExperiencia("2026-12-06", "2027-01-05")).toBe(true);
    expect(emPeriodoExperiencia("2026-12-06", "2027-01-06")).toBe(false);
  });
  it("cadastro em 31/01 termina em 28/02", () => {
    expect(emPeriodoExperiencia("2027-01-31", "2027-02-27")).toBe(true);
    expect(emPeriodoExperiencia("2027-01-31", "2027-02-28")).toBe(false);
  });
});

describe("ultimoDiaExperiencia", () => {
  it("é o dia anterior a somarUmMes", () => {
    expect(ultimoDiaExperiencia("2026-12-06")).toBe("2027-01-05");
    expect(ultimoDiaExperiencia("2027-01-31")).toBe("2027-02-27");
    expect(ultimoDiaExperiencia("2026-12-01")).toBe("2026-12-31");
    expect(ultimoDiaExperiencia("2026-01-01")).toBe("2026-01-31");
  });
});

describe("planoEfetivo", () => {
  const venc = { plano_id: "plano1", valido_ate: "2026-12-10" };
  it("na experiência sem assinatura é plano3", () => {
    expect(planoEfetivo(null, "2026-12-06", "2026-12-20")).toBe("plano3");
  });
  it("assinatura paga durante a experiência nunca reduz os limites (plano3)", () => {
    const ass = { plano_id: "plano1", valido_ate: "2027-01-10" };
    expect(planoEfetivo(ass, "2026-12-06", "2026-12-20")).toBe("plano3");
    expect(planoEfetivo(ass, "2026-12-06", "2027-01-05")).toBe("plano3");
    expect(planoEfetivo(ass, "2026-12-06", "2027-01-06")).toBe("plano1");
  });
  it("assinatura vencida dentro da experiência cai para plano3", () => {
    expect(planoEfetivo(venc, "2026-12-06", "2026-12-20")).toBe("plano3");
  });
  it("depois da experiência sem assinatura vigente é grátis", () => {
    expect(planoEfetivo(null, "2026-12-06", "2027-01-06")).toBe("gratis");
    expect(planoEfetivo(venc, "2026-12-06", "2027-01-06")).toBe("gratis");
  });
  it("depois da experiência com assinatura vigente vale a assinatura", () => {
    const ass = { plano_id: "plano2", valido_ate: "2027-02-06" };
    expect(planoEfetivo(ass, "2026-12-06", "2027-01-20")).toBe("plano2");
  });
});

describe("3 dias para regularizar (spec 6.18)", () => {
  it("fimRegularizar soma 3 dias, virando mês e ano", () => {
    expect(fimRegularizar("2026-12-06")).toBe("2026-12-09");
    expect(fimRegularizar("2026-12-30")).toBe("2027-01-02");
    expect(fimRegularizar("2027-02-27")).toBe("2027-03-02");
  });
  it("emRegularizacao: só do D+1 ao D+3", () => {
    expect(emRegularizacao("2026-12-06", "2026-12-06")).toBe(false);
    expect(emRegularizacao("2026-12-06", "2026-12-07")).toBe(true);
    expect(emRegularizacao("2026-12-06", "2026-12-09")).toBe(true);
    expect(emRegularizacao("2026-12-06", "2026-12-10")).toBe(false);
    expect(emRegularizacao(null, "2026-12-10")).toBe(false);
  });
});

describe("troca de plano: subida sem taxa, descida com R$ 10 (spec 6.18)", () => {
  it("mais caro (ou mesmo preço) é subida, sem taxa; mais barato é descida com a taxa fixa", () => {
    expect(TAXA_DESCIDA).toBe(10);
    expect(decidirTroca({ precoAtual: 30, precoNovo: 40 })).toEqual({ tipo: "subida" });
    expect(decidirTroca({ precoAtual: 30, precoNovo: 30 })).toEqual({ tipo: "subida" });
    expect(decidirTroca({ precoAtual: 50, precoNovo: 30 })).toEqual({ tipo: "descida", taxa: 10 });
  });
  it("prévia: subida vale na hora e o preço novo vem na próxima cobrança", () => {
    expect(textoPreviaTroca({ tipo: "subida" }, 50, "2027-01-12")).toBe(
      "Sem taxa: o plano novo vale na hora. A partir da próxima cobrança, você paga R$ 50,00 por mês.",
    );
  });
  it("prévia: descida cobra R$ 10, vale no próximo ciclo e avisa dos itens bloqueados", () => {
    const t = textoPreviaTroca({ tipo: "descida", taxa: 10 }, 30, "2027-01-12", 20);
    expect(t).toContain("Taxa de descida: R$ 10,00.");
    expect(t).toContain("você segue no plano atual até 12/01 e passa para este plano a partir de 13/01, por R$ 30,00 por mês.");
    expect(t).toContain("ficam visíveis os 20 itens mais antigos de cada tipo");
  });
});
