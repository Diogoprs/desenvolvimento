import { describe, expect, it } from "vitest";
import { camposAoCancelarAssinatura } from "@/lib/asaas/servico-assinatura";

describe("camposAoCancelarAssinatura (cancelar a assinatura, 16l)", () => {
  it("descida paga (taxa de R$ 10 já paga, com plano_proximo_desde) continua agendada", () => {
    const c = camposAoCancelarAssinatura({ plano_proximo: "plano1", plano_proximo_desde: "2027-01-13" });
    expect(c).toEqual({ asaas_subscription_id: null, fatura_pendente_url: null });
    expect(c).not.toHaveProperty("plano_proximo");
    expect(c).not.toHaveProperty("plano_proximo_desde");
  });

  it("descida só agendada, sem taxa paga: sai inteira, inclusive plano_proximo_desde", () => {
    expect(camposAoCancelarAssinatura({ plano_proximo: "plano1", plano_proximo_desde: null })).toEqual({
      asaas_subscription_id: null,
      fatura_pendente_url: null,
      plano_proximo: null,
      preco_proximo: null,
      plano_proximo_desde: null,
    });
  });

  it("sem descida: limpa os campos (nada muda de fato) e tira a assinatura", () => {
    expect(camposAoCancelarAssinatura({ plano_proximo: null })).toMatchObject({ asaas_subscription_id: null, plano_proximo: null, plano_proximo_desde: null });
  });
});
