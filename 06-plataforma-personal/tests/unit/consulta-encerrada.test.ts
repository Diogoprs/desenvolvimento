import { describe, expect, it } from "vitest";
import {
  LIMITE_CONSULTAS_POR_DADO,
  LIMITE_CONSULTAS_POR_IP,
  MSG_CADASTRO_RECUSADO,
  MSG_MUITAS_CONSULTAS,
  chavesDaConsulta,
  verificarContaEncerradaNucleo,
  type DepsConsultaEncerrada,
} from "@/lib/conta/consulta-encerrada";
import { MSG_CONTA_ENCERRADA } from "@/lib/conta/encerrar";

function deps(over: Partial<DepsConsultaEncerrada> = {}) {
  const chamadas = { consumir: [] as { chave: string; limite: number }[][], consultas: [] as [string | null, string | null][] };
  const d: DepsConsultaEncerrada = {
    segredo: "segredo-de-teste",
    consumir: async (chaves) => {
      chamadas.consumir.push(chaves);
      return true;
    },
    encerradaPor: async (email, cpf) => {
      chamadas.consultas.push([email, cpf]);
      return false;
    },
    ...over,
  };
  return { d, chamadas };
}

describe("chavesDaConsulta", () => {
  it("uma chave para o IP e uma para cada dado, só com o resumo (nunca o dado em claro)", () => {
    const ch = chavesDaConsulta({ ip: "203.0.113.7", email: "Ana@Exemplo.com", cpf: "12345678909" }, "s");
    expect(ch.map((c) => c.limite)).toEqual([LIMITE_CONSULTAS_POR_IP, LIMITE_CONSULTAS_POR_DADO, LIMITE_CONSULTAS_POR_DADO]);
    for (const c of ch) {
      expect(c.chave).toMatch(/^(ip|email|cpf):[0-9a-f]{64}$/);
      expect(c.chave).not.toContain("203.0.113.7");
      expect(c.chave.toLowerCase()).not.toContain("ana");
      expect(c.chave).not.toContain("12345678909");
    }
  });

  it("o e-mail não depende de maiúsculas nem de espaços; o segredo muda o resumo", () => {
    const a = chavesDaConsulta({ ip: null, email: " ana@exemplo.com ", cpf: null }, "s");
    const b = chavesDaConsulta({ ip: null, email: "ANA@EXEMPLO.COM", cpf: null }, "s");
    const c = chavesDaConsulta({ ip: null, email: "ana@exemplo.com", cpf: null }, "outro");
    expect(a).toEqual(b);
    expect(a[0].chave).not.toBe(c[0].chave);
  });

  it("sem IP (cabeçalho ausente), só os dados", () => {
    expect(chavesDaConsulta({ ip: null, email: "a@b.co", cpf: "12345678909" }, "s").map((c) => c.chave.split(":")[0])).toEqual(["email", "cpf"]);
  });
});

describe("verificarContaEncerradaNucleo", () => {
  const entrada = { ip: "203.0.113.7", email: "ana@exemplo.com", cpf: "123.456.789-09" };

  it("conta encerrada: mensagem genérica, que não diz se foi o e-mail ou o CPF", async () => {
    const { d } = deps({ encerradaPor: async () => true });
    const r = await verificarContaEncerradaNucleo(entrada, d);
    expect(r.erro).toBe(MSG_CADASTRO_RECUSADO);
    expect(r.erro).not.toBe(MSG_CONTA_ENCERRADA);
    expect(r.erro!.toLowerCase()).not.toMatch(/e-mail|cpf|encerrada/);
  });

  it("sem conta encerrada: segue (consulta o e-mail e o CPF só com dígitos)", async () => {
    const { d, chamadas } = deps();
    expect(await verificarContaEncerradaNucleo(entrada, d)).toEqual({});
    expect(chamadas.consultas).toEqual([["ana@exemplo.com", "12345678909"]]);
    expect(chamadas.consumir).toHaveLength(2);
  });

  it("o IP e os dados são contados em separado", async () => {
    const { d, chamadas } = deps();
    await verificarContaEncerradaNucleo(entrada, d);
    expect(chamadas.consumir.map((c) => c.map((x) => x.chave.split(":")[0]))).toEqual([["ip"], ["email", "cpf"]]);
  });

  it("IP passou do limite: o cadastro para com a mensagem de muitas tentativas, sem consultar", async () => {
    const { d, chamadas } = deps({ consumir: async (ch) => !ch.some((c) => c.chave.startsWith("ip:")) });
    expect(await verificarContaEncerradaNucleo(entrada, d)).toEqual({ erro: MSG_MUITAS_CONSULTAS });
    expect(chamadas.consultas).toEqual([]);
  });

  it("e-mail ou CPF passou do limite: não consulta e o cadastro segue (ninguém trava o dado de outra pessoa)", async () => {
    const { d, chamadas } = deps({ consumir: async (ch) => ch.some((c) => c.chave.startsWith("ip:")), encerradaPor: async () => true });
    expect(await verificarContaEncerradaNucleo(entrada, d)).toEqual({});
    expect(chamadas.consultas).toEqual([]);
    // Sem IP: só os dados, e também segue.
    expect(await verificarContaEncerradaNucleo({ ...entrada, ip: null }, d)).toEqual({});
  });

  it("falha no limite ou na consulta: não bloqueia o cadastro e não responde nada sobre a conta", async () => {
    const semLimite = deps({ consumir: async () => { throw new Error("x"); } });
    expect(await verificarContaEncerradaNucleo(entrada, semLimite.d)).toEqual({});
    expect(semLimite.chamadas.consultas).toEqual([]);
    const semConsulta = deps({ encerradaPor: async () => { throw new Error("x"); } });
    expect(await verificarContaEncerradaNucleo(entrada, semConsulta.d)).toEqual({});
  });

  it("sem e-mail e sem CPF: nada a consultar", async () => {
    const { d, chamadas } = deps();
    expect(await verificarContaEncerradaNucleo({ ip: "203.0.113.7", email: " ", cpf: "abc" }, d)).toEqual({});
    expect(chamadas.consumir).toEqual([]);
  });

  it("sem o segredo do servidor: não consulta (sem limite não há consulta)", async () => {
    const { d, chamadas } = deps({ segredo: "" });
    expect(await verificarContaEncerradaNucleo(entrada, d)).toEqual({});
    expect(chamadas.consumir).toEqual([]);
    expect(chamadas.consultas).toEqual([]);
  });
});
