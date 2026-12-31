import { describe, expect, it, vi } from "vitest";
import {
  contaTemSenha,
  MSG_ENTRE_DE_NOVO,
  MSG_FALHA_REAUTENTICAR,
  MSG_MUITAS_TENTATIVAS,
  MSG_SENHA_ATUAL,
  MSG_SENHA_ERRADA,
  reautenticarNucleo,
  ultimaEntrada,
  type DepsReautenticar,
} from "@/lib/conta/reautenticar";

const AGORA = Date.parse("2026-12-13T12:00:00Z");
const seg = (ms: number) => Math.floor(ms / 1000);

function deps(o: Partial<DepsReautenticar> = {}) {
  const chamadas = { consumir: 0, devolver: 0, conferir: [] as string[] };
  const d: DepsReautenticar = {
    temSenha: true,
    entradaEm: null,
    agoraMs: AGORA,
    consumirTentativa: async () => {
      chamadas.consumir++;
      return true;
    },
    devolverTentativa: async () => {
      chamadas.devolver++;
    },
    conferirSenha: async (s) => {
      chamadas.conferir.push(s);
      return s === "certa123" ? "certa" : "errada";
    },
    ...o,
  };
  return { d, chamadas };
}

describe("contaTemSenha", () => {
  it("conta de e-mail e senha (ou e-mail + Google) tem senha; só Google não tem", () => {
    expect(contaTemSenha({ app_metadata: { provider: "email", providers: ["email"] } })).toBe(true);
    expect(contaTemSenha({ app_metadata: { provider: "email", providers: ["email", "google"] } })).toBe(true);
    expect(contaTemSenha({ app_metadata: { provider: "google", providers: ["google"] } })).toBe(false);
    expect(contaTemSenha({ app_metadata: {}, identities: [{ provider: "google" }] })).toBe(false);
    expect(contaTemSenha({ app_metadata: {}, identities: [{ provider: "email" }] })).toBe(true);
  });
});

describe("ultimaEntrada", () => {
  it("o instante mais recente do amr; nada útil devolve null", () => {
    expect(ultimaEntrada([{ method: "oauth", timestamp: 100 }, { method: "otp", timestamp: 250 }])).toBe(250);
    expect(ultimaEntrada(["password"])).toBeNull();
    expect(ultimaEntrada(undefined)).toBeNull();
  });

  it("só os métodos primários contam: totp, mfa/* e phone recentes não renovam a entrada", () => {
    const antigo = seg(AGORA - 60 * 60_000);
    const agora = seg(AGORA);
    expect(ultimaEntrada([{ method: "oauth", timestamp: antigo }, { method: "totp", timestamp: agora }])).toBe(antigo);
    expect(ultimaEntrada([{ method: "mfa/phone", timestamp: agora }, { method: "phone", timestamp: agora }])).toBeNull();
    for (const m of ["password", "otp", "magiclink", "recovery"]) {
      expect(ultimaEntrada([{ method: "oauth", timestamp: antigo }, { method: m, timestamp: agora }])).toBe(agora);
    }
  });
});

describe("conta só do Google com TOTP recente sobre entrada antiga (Task H2, I2)", () => {
  it("é recusada", async () => {
    const entradaEm = ultimaEntrada([
      { method: "oauth", timestamp: seg(AGORA - 60 * 60_000) },
      { method: "totp", timestamp: seg(AGORA) },
    ]);
    expect(await reautenticarNucleo("", deps({ temSenha: false, entradaEm }).d)).toEqual({ erro: MSG_ENTRE_DE_NOVO });
  });
});

describe("reautenticarNucleo: conta com senha", () => {
  it("senha certa: passa e a tentativa não fica contando", async () => {
    const { d, chamadas } = deps();
    expect(await reautenticarNucleo("certa123", d)).toBeNull();
    expect(chamadas).toEqual({ consumir: 1, devolver: 1, conferir: ["certa123"] });
  });

  it("sem a senha atual: pede o campo, sem contar tentativa", async () => {
    const { d, chamadas } = deps();
    expect(await reautenticarNucleo("  ", d)).toEqual({ campos: { senhaAtual: MSG_SENHA_ATUAL } });
    expect(chamadas.consumir).toBe(0);
  });

  it("senha errada: conta a tentativa e avisa no campo", async () => {
    const { d, chamadas } = deps();
    expect(await reautenticarNucleo("errada", d)).toEqual({ campos: { senhaAtual: MSG_SENHA_ERRADA } });
    expect(chamadas).toEqual({ consumir: 1, devolver: 0, conferir: ["errada"] });
  });

  it("passou do limite (5 por hora): nem confere a senha", async () => {
    const { d, chamadas } = deps({ consumirTentativa: async () => false });
    expect(await reautenticarNucleo("certa123", d)).toEqual({ erro: MSG_MUITAS_TENTATIVAS });
    expect(chamadas.conferir).toEqual([]);
  });

  it("falha do limite ou do Auth: recusa com mensagem genérica (nunca deixa passar)", async () => {
    const semLimite = deps({ consumirTentativa: async () => { throw new Error("x"); } });
    expect(await reautenticarNucleo("certa123", semLimite.d)).toEqual({ erro: MSG_FALHA_REAUTENTICAR });
    const devolver = vi.fn(async () => undefined);
    const semAuth = deps({ conferirSenha: async () => { throw new Error("x"); }, devolverTentativa: devolver });
    expect(await reautenticarNucleo("certa123", semAuth.d)).toEqual({ erro: MSG_FALHA_REAUTENTICAR });
    expect(devolver).toHaveBeenCalledTimes(1);
  });

  it("falha ao devolver a tentativa depois da senha certa não impede", async () => {
    const { d } = deps({ devolverTentativa: async () => { throw new Error("x"); } });
    expect(await reautenticarNucleo("certa123", d)).toBeNull();
  });

  it("conta com senha não passa só por ter entrado há pouco", async () => {
    const { d } = deps({ entradaEm: seg(AGORA - 60_000) });
    expect(await reautenticarNucleo("", d)).toEqual({ campos: { senhaAtual: MSG_SENHA_ATUAL } });
  });
});

describe("reautenticarNucleo: conta só do Google", () => {
  it("entrou há menos de 10 minutos: passa, sem senha e sem contar tentativa", async () => {
    const { d, chamadas } = deps({ temSenha: false, entradaEm: seg(AGORA - 9 * 60_000) });
    expect(await reautenticarNucleo("", d)).toBeNull();
    expect(chamadas.consumir).toBe(0);
  });

  it("entrou há mais de 10 minutos (ou sem a informação): pede para sair e entrar de novo", async () => {
    expect(await reautenticarNucleo("", deps({ temSenha: false, entradaEm: seg(AGORA - 11 * 60_000) }).d)).toEqual({
      erro: MSG_ENTRE_DE_NOVO,
    });
    expect(await reautenticarNucleo("qualquer", deps({ temSenha: false, entradaEm: null }).d)).toEqual({ erro: MSG_ENTRE_DE_NOVO });
  });
});
