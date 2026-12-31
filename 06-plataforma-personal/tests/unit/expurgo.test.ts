import { describe, expect, it } from "vitest";
import type { DepsPendencias, NovaPendencia } from "@/lib/asaas/pendencias";
import {
  corteAlunos,
  executarExpurgo,
  podeExpurgar,
  segredoConfere,
  somarAnos,
  type ContaCandidata,
  type DepsExpurgo,
} from "@/lib/conta/expurgo";

const AGORA = new Date("2031-06-15T12:00:00Z");

function conta(over: Partial<ContaCandidata> = {}): ContaCandidata {
  return {
    id: "c-1",
    guardar_ate: "2031-06-15T11:59:59Z",
    encerrada_em: "2026-06-15T11:59:59Z",
    situacao_cadastro: "encerrado",
    admin: false,
    ...over,
  };
}

describe("somarAnos e corteAlunos", () => {
  it("soma 5 anos no calendário (UTC)", () => {
    expect(somarAnos(new Date("2026-12-12T10:00:00Z"), 5).toISOString()).toBe("2031-12-12T10:00:00.000Z");
  });
  it("29 de fevereiro vira 28 de fevereiro (como o interval do Postgres)", () => {
    expect(somarAnos(new Date("2028-02-29T10:00:00Z"), 5).toISOString()).toBe("2033-02-28T10:00:00.000Z");
  });
  it("o corte dos alunos fica 5 anos e 1 dia antes de agora (folga para o relógio do banco)", () => {
    expect(corteAlunos(AGORA).toISOString()).toBe("2026-06-14T12:00:00.000Z");
  });
});

describe("podeExpurgar", () => {
  it("encerrada com a guarda vencida: sim", () => {
    expect(podeExpurgar(conta(), AGORA)).toBe(true);
  });
  it("guarda vencendo exatamente agora: sim; um segundo depois: não", () => {
    expect(podeExpurgar(conta({ guardar_ate: AGORA.toISOString() }), AGORA)).toBe(true);
    expect(podeExpurgar(conta({ guardar_ate: "2031-06-15T12:00:01Z" }), AGORA)).toBe(false);
  });
  it("desativada pelo admin com a guarda vencida: sim", () => {
    expect(podeExpurgar(conta({ encerrada_em: null, situacao_cadastro: "desativado" }), AGORA)).toBe(true);
  });
  it("ativo e em análise nunca, mesmo com data vencida", () => {
    expect(podeExpurgar(conta({ encerrada_em: null, situacao_cadastro: "ativo" }), AGORA)).toBe(false);
    expect(podeExpurgar(conta({ encerrada_em: null, situacao_cadastro: "em_analise" }), AGORA)).toBe(false);
  });
  it("sem data de guarda ou com data inválida: não", () => {
    expect(podeExpurgar(conta({ guardar_ate: null }), AGORA)).toBe(false);
    expect(podeExpurgar(conta({ guardar_ate: "ontem" }), AGORA)).toBe(false);
  });
  it("conta de admin nunca", () => {
    expect(podeExpurgar(conta({ admin: true }), AGORA)).toBe(false);
  });
  it("conta sem cadastro de personal só se encerrada", () => {
    expect(podeExpurgar(conta({ situacao_cadastro: null }), AGORA)).toBe(true);
    expect(podeExpurgar(conta({ situacao_cadastro: null, encerrada_em: null }), AGORA)).toBe(false);
  });
});

/** Pendências vazias: só registra as chamadas. */
function pendenciasFalsas(passos: string[], registradas: NovaPendencia[], over: Partial<DepsPendencias> = {}): DepsPendencias {
  return {
    assinaturasDeContasEncerradas: async () => [],
    listarPendencias: async () => [],
    registrarPendencia: async (p) => void registradas.push(p),
    resolverPendencia: async (id) => void passos.push(`resolver:${id}`),
    cobrancaJaPaga: async () => false,
    cancelarAssinaturaAsaas: async (id) => void passos.push(`cancelarSub:${id}`),
    cancelarCobrancaAsaas: async (id) => void passos.push(`cancelarCob:${id}`),
    atualizarValorAssinaturaAsaas: async (id, v) => void passos.push(`valor:${id}:${v}`),
    limparAssinaturaCancelada: async (p, sub) => void passos.push(`limpar:${p}:${sub}`),
    marcarCobrancaCancelada: async (id) => void passos.push(`marcarCob:${id}`),
    valorEsperado: async () => 30,
    registrar: () => undefined,
    ...over,
  };
}

function deps(contas: ContaCandidata[], over: Partial<DepsExpurgo> = {}, subs: Record<string, string> = {}) {
  const passos: string[] = [];
  const logs: string[] = [];
  const resumos: unknown[] = [];
  const registradas: NovaPendencia[] = [];
  const d: DepsExpurgo = {
    agora: AGORA,
    listarContasVencidas: async () => contas,
    pendencias: pendenciasFalsas(passos, registradas),
    assinaturaDaConta: async (id) => subs[id] ?? null,
    apagarArquivos: async (id) => {
      passos.push(`arquivos:${id}`);
    },
    apagarUsuario: async (id) => {
      passos.push(`usuario:${id}`);
    },
    expurgarAlunos: async (corte) => {
      passos.push(`alunos:${corte.toISOString()}`);
      return 3;
    },
    expurgarRegistrosAcesso: async () => {
      passos.push("acessos");
      return 7;
    },
    gravarResumo: async (r) => {
      resumos.push(r);
    },
    registrar: (m) => logs.push(m),
    ...over,
  };
  return { d, passos, logs, resumos, registradas };
}

describe("executarExpurgo", () => {
  it("apaga arquivos e depois o usuário de cada conta vencida, os alunos e os acessos, e registra", async () => {
    const vencida = conta({ id: "c-1" });
    const ativa = conta({ id: "c-2", encerrada_em: null, situacao_cadastro: "ativo" });
    const { d, passos, resumos } = deps([vencida, ativa]);
    const r = await executarExpurgo(d);
    expect(r).toEqual({ contas_apagadas: 1, alunos_apagados: 3, registros_acesso_apagados: 7, pendencias_resolvidas: 0, falhas: 0 });
    expect(passos).toEqual(["arquivos:c-1", "usuario:c-1", "alunos:2026-06-14T12:00:00.000Z", "acessos"]);
    expect(resumos).toEqual([r]);
  });

  it("falha nos arquivos não apaga o usuário (nada fica órfão) e segue para as outras", async () => {
    const { d, passos, logs } = deps([conta({ id: "c-1" }), conta({ id: "c-3" })], {
      apagarArquivos: async (id) => {
        if (id === "c-1") throw new Error("storage fora");
        passos.push(`arquivos:${id}`);
      },
    });
    const r = await executarExpurgo(d);
    expect(passos).not.toContain("usuario:c-1");
    expect(passos).toContain("usuario:c-3");
    expect(r.contas_apagadas).toBe(1);
    expect(r.falhas).toBe(1);
    expect(logs.join("\n")).toContain("c-1");
    expect(logs.join("\n")).not.toContain("storage fora");
  });

  it("falha numa etapa não impede as outras; o resumo é gravado mesmo assim", async () => {
    const { d, resumos } = deps([], {
      listarContasVencidas: async () => {
        throw new Error("x");
      },
      expurgarAlunos: async () => {
        throw new Error("x");
      },
    });
    const r = await executarExpurgo(d);
    expect(r).toEqual({ contas_apagadas: 0, alunos_apagados: 0, registros_acesso_apagados: 7, pendencias_resolvidas: 0, falhas: 2 });
    expect(resumos).toHaveLength(1);
  });

  it("idempotente: sem nada vencido, não apaga nada", async () => {
    const { d, passos } = deps([]);
    const r = await executarExpurgo({ ...d, expurgarAlunos: async () => 0, expurgarRegistrosAcesso: async () => 0 });
    expect(r).toEqual({ contas_apagadas: 0, alunos_apagados: 0, registros_acesso_apagados: 0, pendencias_resolvidas: 0, falhas: 0 });
    expect(passos.filter((p) => p.startsWith("usuario"))).toEqual([]);
  });
});

describe("executarExpurgo e o Asaas (I3)", () => {
  it("cancela a assinatura no Asaas antes de apagar a conta", async () => {
    const { d, passos } = deps([conta({ id: "c-1", encerrada_em: null, situacao_cadastro: "desativado" })], {}, { "c-1": "sub_9" });
    const r = await executarExpurgo(d);
    expect(r.contas_apagadas).toBe(1);
    expect(passos.slice(0, 3)).toEqual(["cancelarSub:sub_9", "arquivos:c-1", "usuario:c-1"]);
  });

  it("Asaas recusou: não apaga a conta, grava a pendência e conta a falha", async () => {
    const { d, passos, registradas } = deps([conta({ id: "c-1" }), conta({ id: "c-2" })], {}, { "c-1": "sub_9" });
    d.pendencias.cancelarAssinaturaAsaas = async () => {
      throw new Error("ASAAS_HTTP_503");
    };
    const r = await executarExpurgo(d);
    expect(passos).not.toContain("usuario:c-1");
    expect(passos).toContain("usuario:c-2");
    expect(r).toMatchObject({ contas_apagadas: 1, falhas: 1 });
    expect(registradas).toEqual([{ tipo: "cancelar_assinatura", asaasId: "sub_9", personalId: "c-1", erro: "ASAAS_HTTP_503" }]);
  });

  it("falha ao ler a assinatura: não apaga a conta", async () => {
    const { d, passos } = deps([conta({ id: "c-1" })], {
      assinaturaDaConta: async () => {
        throw new Error("x");
      },
    });
    const r = await executarExpurgo(d);
    expect(passos).not.toContain("usuario:c-1");
    expect(r.falhas).toBe(1);
  });

  it("refaz as pendências antes de apagar contas e conta as resolvidas no resumo", async () => {
    const { d, passos, resumos } = deps([conta({ id: "c-1" })]);
    d.pendencias.listarPendencias = async () => [{ id: 5, tipo: "cancelar_assinatura", asaas_id: "sub_5", personal_id: "c-7", valor: null }];
    const r = await executarExpurgo(d);
    expect(r.pendencias_resolvidas).toBe(1);
    expect(passos.indexOf("resolver:5")).toBeLessThan(passos.indexOf("arquivos:c-1"));
    expect(resumos).toEqual([r]);
  });
});

describe("segredoConfere", () => {
  it("aceita só o segredo certo, e nunca sem segredo configurado", () => {
    expect(segredoConfere("abc123", "abc123")).toBe(true);
    expect(segredoConfere("abc124", "abc123")).toBe(false);
    expect(segredoConfere("abc", "abc123")).toBe(false);
    expect(segredoConfere(null, "abc123")).toBe(false);
    expect(segredoConfere("", "")).toBe(false);
    expect(segredoConfere("x", undefined)).toBe(false);
  });
});
