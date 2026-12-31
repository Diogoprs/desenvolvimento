import { describe, expect, it } from "vitest";
import { ajustarDuracaoAvulsa, conferirAulaAvulsa, dataMaximaAulaAvulsa, MSG_AULA_DURACAO, MSG_AULA_LONGE } from "@/lib/agenda/aula-avulsa";
import { mensagemDeErro } from "@/lib/erros";

describe("aula avulsa: teto de data e duração (Task H2, E)", () => {
  const hoje = "2026-12-13";

  it("data máxima: hoje + 366 dias (o mesmo teto das séries)", () => {
    expect(dataMaximaAulaAvulsa(hoje)).toBe("2027-12-14");
  });

  it("aceita de 15 a 300 minutos e até a data máxima", () => {
    expect(conferirAulaAvulsa({ data: hoje, duracaoMin: 15 }, hoje)).toBeNull();
    expect(conferirAulaAvulsa({ data: hoje, duracaoMin: 300 }, hoje)).toBeNull();
    expect(conferirAulaAvulsa({ data: "2027-12-14", duracaoMin: 60 }, hoje)).toBeNull();
  });

  it("recusa duração fora de 15 a 300", () => {
    expect(conferirAulaAvulsa({ data: hoje, duracaoMin: 14 }, hoje)).toBe(MSG_AULA_DURACAO);
    expect(conferirAulaAvulsa({ data: hoje, duracaoMin: 301 }, hoje)).toBe(MSG_AULA_DURACAO);
  });

  it("recusa mais de 1 ano à frente", () => {
    expect(conferirAulaAvulsa({ data: "2027-12-15", duracaoMin: 60 }, hoje)).toBe(MSG_AULA_LONGE);
    expect(conferirAulaAvulsa({ data: "2029-01-01", duracaoMin: 60 }, hoje)).toBe(MSG_AULA_LONGE);
  });

  it("os erros do banco viram as mesmas mensagens", () => {
    expect(mensagemDeErro({ code: "22023", message: "AULA_DURACAO" })).toBe(MSG_AULA_DURACAO);
    expect(mensagemDeErro({ code: "22023", message: "AULA_MUITO_LONGE" })).toBe(MSG_AULA_LONGE);
  });

  it("a duração sugerida no formulário fica em 15–300 (padrão do perfil, ?dur=, tipo de treino)", () => {
    expect(ajustarDuracaoAvulsa(10)).toBe(15);
    expect(ajustarDuracaoAvulsa(360)).toBe(300);
    expect(ajustarDuracaoAvulsa(60)).toBe(60);
  });
});
