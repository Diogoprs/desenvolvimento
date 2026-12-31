import { describe, expect, it } from "vitest";
import type { NovaPendencia } from "@/lib/asaas/pendencias";
import { encerrarContaNucleo, type DepsEncerrarConta } from "@/lib/conta/encerrar";
import { ocultarCpf } from "@/lib/validacao/cpf";
import { ErroAsaas } from "@/lib/asaas/cliente";

describe("ocultarCpf", () => {
  it("mostra só os 6 dígitos do meio", () => {
    expect(ocultarCpf("12398224701")).toBe("***.982.247-**");
    expect(ocultarCpf("123.982.247-01")).toBe("***.982.247-**");
  });
  it("CPF fora do formato não vaza nada", () => {
    expect(ocultarCpf("123")).toBe("***.***.***-**");
  });
});

function deps(over: Partial<DepsEncerrarConta> = {}) {
  const passos: string[] = [];
  const logs: string[] = [];
  const pendencias: NovaPendencia[] = [];
  const d: DepsEncerrarConta = {
    uid: "u-1",
    lerCobrancaAsaas: async () => {
      passos.push("ler");
      return { assinatura: "sub_1", cobrancasPendentes: ["pay_1"] };
    },
    encerrarNoBanco: async () => {
      passos.push("encerrar");
      return { slug: "joana" };
    },
    tirarDoCache: (slug) => {
      passos.push(`cache:${slug}`);
    },
    banirLogin: async () => {
      passos.push("banir");
    },
    cancelarAssinatura: async (id) => {
      passos.push(`cancelar:${id}`);
    },
    limparAssinatura: async () => {
      passos.push("limpar");
    },
    cancelarCobranca: async (id) => {
      passos.push(`cancelarCobranca:${id}`);
    },
    registrarPendencia: async (p) => void pendencias.push(p),
    registrar: (m) => logs.push(m),
    ...over,
  };
  return { d, passos, logs, pendencias };
}

describe("encerrarContaNucleo", () => {
  it("encerra no banco, tira do cache, bane o login e cancela no Asaas, sem apagar nada", async () => {
    const { d, passos } = deps();
    await encerrarContaNucleo(d);
    expect(passos).toEqual([
      "ler",
      "encerrar",
      "cache:joana",
      "banir",
      "cancelar:sub_1",
      "limpar",
      "cancelarCobranca:pay_1",
    ]);
  });

  it("falha ao ler a assinatura aborta antes de encerrar", async () => {
    const { d, passos, logs } = deps({
      lerCobrancaAsaas: async () => {
        throw new Error("x");
      },
    });
    await expect(encerrarContaNucleo(d)).rejects.toThrow("FALHA_LER_ASSINATURA");
    expect(passos).toEqual([]);
    expect(logs.join("\n")).toContain("u-1");
  });

  it("falha no banco aborta antes de banir ou cancelar (a conta continua como estava)", async () => {
    const { d, passos } = deps({
      encerrarNoBanco: async () => {
        throw new Error("banco fora");
      },
    });
    await expect(encerrarContaNucleo(d)).rejects.toThrow("FALHA_ENCERRAR");
    expect(passos).toEqual(["ler"]);
  });

  it("falha ao banir ou no Asaas não desfaz o encerramento e registra só os ids", async () => {
    const { d, passos, logs } = deps({
      banirLogin: async () => {
        throw new Error("auth fora");
      },
      cancelarAssinatura: async () => {
        throw new Error("CPF 123.456.789-00 recusado");
      },
      cancelarCobranca: async () => {
        throw new Error("dados pessoais");
      },
    });
    await encerrarContaNucleo(d);
    expect(passos).toContain("encerrar");
    expect(passos).not.toContain("limpar"); // a assinatura local só é limpa se o Asaas cancelou
    const log = logs.join("\n");
    expect(log).toContain("u-1");
    expect(log).toContain("sub_1");
    expect(log).toContain("pay_1");
    expect(log).toContain("banir");
    expect(log).not.toContain("123.456");
    expect(log).not.toContain("dados pessoais");
  });

  it("cancelamento recusado no Asaas vira pendência (I3), com só o código da falha", async () => {
    const { d, pendencias } = deps({
      cancelarAssinatura: async () => {
        throw new ErroAsaas(503, "", "CPF 123 fora");
      },
      cancelarCobranca: async () => {
        throw new Error("dados pessoais");
      },
    });
    await encerrarContaNucleo(d);
    expect(pendencias).toEqual([
      { tipo: "cancelar_assinatura", asaasId: "sub_1", personalId: "u-1", erro: "ASAAS_HTTP_503" },
      { tipo: "cancelar_cobranca", asaasId: "pay_1", personalId: "u-1", erro: "FALHA" },
    ]);
  });

  it("deu certo no Asaas: nenhuma pendência; falha ao gravar a pendência só fica no log", async () => {
    const ok = deps();
    await encerrarContaNucleo(ok.d);
    expect(ok.pendencias).toEqual([]);
    const ruim = deps({
      cancelarAssinatura: async () => {
        throw new Error("x");
      },
      registrarPendencia: async () => {
        throw new Error("banco fora");
      },
    });
    await encerrarContaNucleo(ruim.d);
    expect(ruim.logs.join("\n")).toContain("pendência da assinatura sub_1");
  });

  it("sem assinatura e sem link, não chama o Asaas nem o cache", async () => {
    const { d, passos } = deps({ lerCobrancaAsaas: async () => ({ assinatura: null, cobrancasPendentes: [] }) });
    d.encerrarNoBanco = async () => ({ slug: null });
    await encerrarContaNucleo(d);
    expect(passos).toEqual(["banir"]);
  });
});
