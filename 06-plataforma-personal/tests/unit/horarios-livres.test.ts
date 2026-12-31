import { describe, expect, it } from "vitest";
import { foraDoAtendimento, horariosLivres } from "@/lib/agenda/horarios-livres";
import { diaSemanaLocal, inicioDoDia, paraHoraLocal } from "@/lib/agenda/tempo";

// 2026-12-07 é uma segunda-feira. Horários em America/Sao_Paulo (UTC-3), com o processo em UTC.
const SEG = "2026-12-07";
const regra = { dia_semana: 1, inicio: "06:00", fim: "09:00" };
const em = (hhmm: string, dia = SEG) => new Date(inicioDoDia(dia).getTime() + (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))) * 60000);
const horas = (r: { inicio: Date }[]) => r.map((x) => paraHoraLocal(x.inicio));
const base = { dataISO: SEG, regras: [regra], bloqueios: [], aulas: [], duracaoMin: 60, agora: new Date("2026-01-01T00:00:00Z") };

describe("tempo", () => {
  it("inicioDoDia é meia-noite de São Paulo mesmo com TZ=UTC", () => {
    expect(inicioDoDia(SEG).toISOString()).toBe("2026-12-07T03:00:00.000Z");
    expect(paraHoraLocal(inicioDoDia(SEG))).toBe("00:00");
    expect(diaSemanaLocal(inicioDoDia(SEG))).toBe(1);
  });
  it("22h em SP já é o dia seguinte em UTC, mas o dia da semana local não muda", () => {
    const d = new Date("2026-12-08T01:30:00Z"); // 22:30 de segunda em SP
    expect(paraHoraLocal(d)).toBe("22:30");
    expect(diaSemanaLocal(d)).toBe(1);
  });
});

describe("horariosLivres", () => {
  it("regra de 06:00 a 09:00, 60 min, passo 30", () => {
    expect(horas(horariosLivres(base))).toEqual(["06:00", "06:30", "07:00", "07:30", "08:00"]);
  });
  it("aula marcada tira os horários que batem; cancelada não", () => {
    const aula = { inicio: em("07:00"), fim: em("08:00") };
    expect(horas(horariosLivres({ ...base, aulas: [{ ...aula, status: "marcada" }] }))).toEqual(["06:00", "08:00"]);
    expect(horas(horariosLivres({ ...base, aulas: [{ ...aula, status: "cancelada" }] }))).toEqual(["06:00", "06:30", "07:00", "07:30", "08:00"]);
  });
  it("bloqueio tira os horários que batem", () => {
    const r = horariosLivres({ ...base, bloqueios: [{ inicio: em("06:00"), fim: em("07:30") }] });
    expect(horas(r)).toEqual(["07:30", "08:00"]);
  });
  it("fuso: regra das 21h numa segunda continua 21:00 de segunda", () => {
    const r = horariosLivres({ ...base, regras: [{ dia_semana: 1, inicio: "21:00", fim: "22:00" }] });
    expect(r).toHaveLength(1);
    expect(paraHoraLocal(r[0].inicio)).toBe("21:00");
    expect(diaSemanaLocal(r[0].inicio)).toBe(1);
  });
  it("não oferece horário antes de agora", () => {
    const r = horariosLivres({ ...base, agora: em("07:10") });
    expect(paraHoraLocal(r[0].inicio)).toBe("07:30");
  });
  it("ignora regras de outro dia da semana", () => {
    expect(horariosLivres({ ...base, regras: [{ dia_semana: 2, inicio: "06:00", fim: "09:00" }] })).toEqual([]);
  });
});

describe("foraDoAtendimento", () => {
  it("05:00-06:00 com atendimento a partir das 06:00 está fora", () => {
    expect(foraDoAtendimento(em("05:00"), em("06:00"), [regra])).toBe(true);
  });
  it("dentro do atendimento não avisa", () => {
    expect(foraDoAtendimento(em("06:00"), em("07:00"), [regra])).toBe(false);
    expect(foraDoAtendimento(em("08:00"), em("09:00"), [regra])).toBe(false);
  });
  it("passar do fim avisa; sem regra do dia avisa", () => {
    expect(foraDoAtendimento(em("08:30"), em("09:30"), [regra])).toBe(true);
    expect(foraDoAtendimento(em("07:00", "2026-12-08"), em("08:00", "2026-12-08"), [regra])).toBe(true);
  });
});

describe("lerPeriodo", () => {
  it("lê o formato do PostgREST com +00 e com -03", async () => {
    const { lerPeriodo } = await import("@/lib/agenda/tempo");
    const a = lerPeriodo('["2026-12-07 10:00:00+00","2026-12-07 11:30:00+00")');
    expect(a.inicio.toISOString()).toBe("2026-12-07T10:00:00.000Z");
    expect(a.fim.toISOString()).toBe("2026-12-07T11:30:00.000Z");
    const b = lerPeriodo('["2026-12-07 07:00:00-03","2026-12-07 08:00:00-03")');
    expect(b.inicio.toISOString()).toBe("2026-12-07T10:00:00.000Z");
  });
});
