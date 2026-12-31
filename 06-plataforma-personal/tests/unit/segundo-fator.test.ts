import { describe, expect, it, vi } from "vitest";
import {
  DIAS_CONFIANCA, MAX_ENVIOS_POR_HORA, MAX_FALHAS_POR_DIA, MAX_TENTATIVAS, REENVIO_MS, VALIDADE_CODIGO_MS,
  gerarCodigo, gerarTokenAparelho, hashCodigo, hashToken, mascararEmail, normalizarCodigo, sessionIdDoToken,
} from "@/lib/segundo-fator/regras";
import {
  criarServicoSegundoFator, mensagemConferencia, mensagemEnvio,
  type AparelhoGuardado, type CodigoGuardado, type Finalidade, type RepoSegundoFator, type TipoEvento,
} from "@/lib/segundo-fator/servico";
import { enviarEmailResend } from "@/lib/email/resend";
import { mensagemCodigo } from "@/lib/email/modelos";

const CONTA = "11111111-1111-4111-8111-111111111111";
const outroCodigo = (c: string) => (c === "000000" ? "111111" : "000000");

function jwtCom(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.assinatura`;
}

/** Repositório em memória, com a mesma semântica do real (compare-and-set nas tentativas). */
function repoMemoria() {
  let seq = 0;
  const codigos: (CodigoGuardado & { conta: string; finalidade: Finalidade })[] = [];
  const aparelhos: (AparelhoGuardado & { hash: string })[] = [];
  const eventos: { conta: string; tipo: TipoEvento; em: Date }[] = [];
  const repo: RepoSegundoFator = {
    async ultimoCodigo(conta, finalidade) {
      const lista = codigos.filter((c) => c.conta === conta && c.finalidade === finalidade);
      return lista.at(-1) ?? null;
    },
    async gravarCodigo(conta, finalidade, hash, expiraEm, criadoEm) {
      for (let i = codigos.length - 1; i >= 0; i--) {
        if (codigos[i].conta === conta && codigos[i].finalidade === finalidade) codigos.splice(i, 1);
      }
      codigos.push({ id: String(++seq), conta, finalidade, hash, expiraEm, criadoEm, tentativas: 0, usado: false });
    },
    async descartarCodigos(conta, finalidade) {
      for (let i = codigos.length - 1; i >= 0; i--) {
        if (codigos[i].conta === conta && codigos[i].finalidade === finalidade) codigos.splice(i, 1);
      }
    },
    async contarTentativa(id, antes) {
      const c = codigos.find((x) => x.id === id);
      if (!c || c.tentativas !== antes) return false;
      c.tentativas = antes + 1;
      return true;
    },
    async marcarUsado(id) {
      const c = codigos.find((x) => x.id === id);
      if (!c || c.usado) return false;
      c.usado = true;
      return true;
    },
    async gravarAparelho(conta, hash, expiraEm) {
      aparelhos.push({ conta, hash, expiraEm });
    },
    async buscarAparelho(hash) {
      return aparelhos.find((x) => x.hash === hash) ?? null;
    },
    async apagarAparelhos(conta) {
      for (let i = aparelhos.length - 1; i >= 0; i--) if (aparelhos[i].conta === conta) aparelhos.splice(i, 1);
    },
    async contarEventos(conta, tipo, desde) {
      return eventos.filter((e) => e.conta === conta && e.tipo === tipo && e.em.getTime() >= desde.getTime()).length;
    },
    async registrarEvento(conta, tipo, em) {
      eventos.push({ conta, tipo, em });
    },
  };
  return { repo, codigos, aparelhos, eventos };
}

function montar(inicio = new Date("2026-12-12T12:00:00Z")) {
  const mem = repoMemoria();
  let agora = inicio;
  const enviados: { destino: string; codigo: string; finalidade: Finalidade }[] = [];
  const canal = { enviarCodigo: vi.fn(async (d: { destino: string; codigo: string; finalidade: Finalidade }) => { enviados.push(d); }) };
  const servico = criarServicoSegundoFator({ repo: mem.repo, canal, agora: () => agora });
  return {
    ...mem, servico, canal, enviados,
    avancar(ms: number) { agora = new Date(agora.getTime() + ms); },
  };
}

describe("regras do código", () => {
  it("gera 6 dígitos, aceita espaços e recusa outro formato", () => {
    for (let i = 0; i < 50; i++) expect(gerarCodigo()).toMatch(/^\d{6}$/);
    expect(normalizarCodigo(" 123 456 ")).toBe("123456");
    expect(normalizarCodigo("12345")).toBeNull();
    expect(normalizarCodigo("12a456")).toBeNull();
  });

  it("guarda só o hash: depende da conta e do código", () => {
    const h = hashCodigo(CONTA, "123456");
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain("123456");
    expect(hashCodigo(CONTA, "123457")).not.toBe(h);
    expect(hashCodigo("22222222-2222-4222-8222-222222222222", "123456")).not.toBe(h);
  });

  it("token do aparelho é aleatório e guardado só como hash", () => {
    const t1 = gerarTokenAparelho();
    const t2 = gerarTokenAparelho();
    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(40);
    expect(hashToken(t1)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("lê o session_id do token de acesso", () => {
    const sid = "33333333-3333-4333-8333-333333333333";
    expect(sessionIdDoToken(jwtCom({ sub: CONTA, session_id: sid }))).toBe(sid);
    expect(sessionIdDoToken(jwtCom({ sub: CONTA }))).toBeNull();
    expect(sessionIdDoToken(jwtCom({ session_id: "nao-e-uuid" }))).toBeNull();
    expect(sessionIdDoToken("lixo")).toBeNull();
    expect(sessionIdDoToken("")).toBeNull();
  });

  it("mascara o e-mail para a tela", () => {
    expect(mascararEmail("maria.silva@exemplo.com")).toBe("ma***@exemplo.com");
    expect(mascararEmail("a@b.com")).toBe("a***@b.com");
  });

  it("valores da spec 6.15", () => {
    expect(VALIDADE_CODIGO_MS).toBe(10 * 60_000);
    expect(MAX_TENTATIVAS).toBe(5);
    expect(REENVIO_MS).toBe(60_000);
    expect(DIAS_CONFIANCA).toBe(30);
  });
});

describe("envio e conferência do código", () => {
  it("envia pelo canal e guarda só o hash; o código certo entra uma vez só", async () => {
    const t = montar();
    expect(await t.servico.enviarCodigo({ conta: CONTA, destino: "p@exemplo.test", finalidade: "entrar" })).toEqual({ ok: true });
    const codigo = t.enviados[0].codigo;
    expect(t.codigos[0].hash).toBe(hashCodigo(CONTA, codigo));
    expect(JSON.stringify(t.codigos)).not.toContain(`"${codigo}"`);
    expect(await t.servico.conferirCodigo({ conta: CONTA, finalidade: "entrar", codigo })).toEqual({ resultado: "ok" });
    expect(await t.servico.conferirCodigo({ conta: CONTA, finalidade: "entrar", codigo })).toEqual({ resultado: "sem_codigo" });
  });

  it("o código de uma finalidade não vale para a outra", async () => {
    const t = montar();
    await t.servico.enviarCodigo({ conta: CONTA, destino: "p@exemplo.test", finalidade: "ligar" });
    const r = await t.servico.conferirCodigo({ conta: CONTA, finalidade: "entrar", codigo: t.enviados[0].codigo });
    expect(r).toEqual({ resultado: "sem_codigo" });
  });

  it("expira em 10 minutos", async () => {
    const t = montar();
    await t.servico.enviarCodigo({ conta: CONTA, destino: "p@exemplo.test", finalidade: "entrar" });
    t.avancar(VALIDADE_CODIGO_MS);
    expect(await t.servico.conferirCodigo({ conta: CONTA, finalidade: "entrar", codigo: t.enviados[0].codigo }))
      .toEqual({ resultado: "expirado" });
  });

  it("até 5 tentativas: depois bloqueia até o certo", async () => {
    const t = montar();
    await t.servico.enviarCodigo({ conta: CONTA, destino: "p@exemplo.test", finalidade: "entrar" });
    const certo = t.enviados[0].codigo;
    const errado = certo === "000000" ? "111111" : "000000";
    for (let i = 1; i < MAX_TENTATIVAS; i++) {
      expect(await t.servico.conferirCodigo({ conta: CONTA, finalidade: "entrar", codigo: errado }))
        .toEqual({ resultado: "errado", restantes: MAX_TENTATIVAS - i });
    }
    expect(await t.servico.conferirCodigo({ conta: CONTA, finalidade: "entrar", codigo: errado })).toEqual({ resultado: "bloqueado" });
    expect(await t.servico.conferirCodigo({ conta: CONTA, finalidade: "entrar", codigo: certo })).toEqual({ resultado: "bloqueado" });
  });

  it("formato inválido não gasta tentativa", async () => {
    const t = montar();
    await t.servico.enviarCodigo({ conta: CONTA, destino: "p@exemplo.test", finalidade: "entrar" });
    expect(await t.servico.conferirCodigo({ conta: CONTA, finalidade: "entrar", codigo: "12" })).toEqual({ resultado: "formato" });
    expect(t.codigos[0].tentativas).toBe(0);
  });

  it("tentativa concorrente (compare-and-set falhou) não passa sem conferir", async () => {
    const t = montar();
    await t.servico.enviarCodigo({ conta: CONTA, destino: "p@exemplo.test", finalidade: "entrar" });
    const original = t.repo.contarTentativa;
    t.repo.contarTentativa = async () => false;
    expect(await t.servico.conferirCodigo({ conta: CONTA, finalidade: "entrar", codigo: t.enviados[0].codigo }))
      .toEqual({ resultado: "tente_de_novo" });
    t.repo.contarTentativa = original;
  });

  it("reenvio só depois de 60 segundos; o novo código substitui o antigo", async () => {
    const t = montar();
    await t.servico.enviarCodigo({ conta: CONTA, destino: "p@exemplo.test", finalidade: "entrar" });
    t.avancar(20_000);
    expect(await t.servico.enviarCodigo({ conta: CONTA, destino: "p@exemplo.test", finalidade: "entrar" }))
      .toEqual({ ok: false, motivo: "aguarde", segundos: 40 });
    t.avancar(40_000);
    expect(await t.servico.enviarCodigo({ conta: CONTA, destino: "p@exemplo.test", finalidade: "entrar" })).toEqual({ ok: true });
    expect(t.codigos).toHaveLength(1);
    const [antigo, novo] = [t.enviados[0].codigo, t.enviados[1].codigo];
    if (antigo !== novo) {
      expect((await t.servico.conferirCodigo({ conta: CONTA, finalidade: "entrar", codigo: antigo })).resultado).toBe("errado");
    }
    expect(await t.servico.conferirCodigo({ conta: CONTA, finalidade: "entrar", codigo: novo })).toEqual({ resultado: "ok" });
  });

  it("falha no envio descarta o código e deixa tentar de novo na hora", async () => {
    const t = montar();
    t.canal.enviarCodigo.mockRejectedValueOnce(new Error("fora do ar"));
    expect(await t.servico.enviarCodigo({ conta: CONTA, destino: "p@exemplo.test", finalidade: "entrar" }))
      .toEqual({ ok: false, motivo: "falha_envio" });
    expect(t.codigos).toHaveLength(0);
    expect(await t.servico.enviarCodigo({ conta: CONTA, destino: "p@exemplo.test", finalidade: "entrar" })).toEqual({ ok: true });
  });

  it("mensagens em português para cada resultado", () => {
    expect(mensagemConferencia({ resultado: "errado", restantes: 3 })).toContain("3");
    expect(mensagemConferencia({ resultado: "expirado" })).toMatch(/expirou/i);
    expect(mensagemConferencia({ resultado: "bloqueado" })).toMatch(/novo código/i);
    expect(mensagemConferencia({ resultado: "sem_codigo" })).toMatch(/novo código/i);
    expect(mensagemConferencia({ resultado: "formato" })).toMatch(/6 dígitos/);
  });
});

describe("limites ao longo do tempo (por conta)", () => {
  const LIMITE = { ok: false, motivo: "limite" };
  const enviar = (t: ReturnType<typeof montar>, finalidade: Finalidade = "entrar") =>
    t.servico.enviarCodigo({ conta: CONTA, destino: "p@exemplo.test", finalidade });

  it("no máximo 5 códigos por hora (janela móvel, todas as finalidades)", async () => {
    const t = montar();
    expect(MAX_ENVIOS_POR_HORA).toBe(5);
    for (let i = 0; i < 5; i++) {
      expect(await enviar(t, i % 2 ? "ligar" : "entrar")).toEqual({ ok: true });
      t.avancar(REENVIO_MS);
    }
    expect(await enviar(t)).toEqual(LIMITE);
    expect(t.canal.enviarCodigo).toHaveBeenCalledTimes(5);
    // 1 hora depois do primeiro envio, a janela libera um.
    t.avancar(60 * 60_000 - 5 * REENVIO_MS + 1);
    expect(await enviar(t)).toEqual({ ok: true });
    expect(await t.servico.conferirCodigo({ conta: CONTA, finalidade: "entrar", codigo: t.enviados.at(-1)!.codigo })).toEqual({ resultado: "ok" });
  });

  it("no máximo 15 códigos errados em 24 h, somando todos os códigos: depois não envia nem confere", async () => {
    const t = montar();
    expect(MAX_FALHAS_POR_DIA).toBe(15);
    let falhas = 0;
    let ultimo: Awaited<ReturnType<typeof t.servico.conferirCodigo>> | null = null;
    while (falhas < 15) {
      expect(await enviar(t)).toEqual({ ok: true });
      const certo = t.enviados.at(-1)!.codigo;
      for (let i = 0; i < 5 && falhas < 15; i++) {
        ultimo = await t.servico.conferirCodigo({ conta: CONTA, finalidade: "entrar", codigo: outroCodigo(certo) });
        falhas++;
      }
      t.avancar(60 * 60_000); // fora da janela de envios por hora
    }
    expect(ultimo).toEqual({ resultado: "limite" });
    expect(await enviar(t)).toEqual(LIMITE);
    // Nem o código certo de um envio anterior passa (não há tentativa).
    expect((await t.servico.conferirCodigo({ conta: CONTA, finalidade: "entrar", codigo: "123456" })).resultado).toBe("limite");
    expect(mensagemConferencia({ resultado: "limite" })).toBe("Muitas tentativas. Tente de novo mais tarde.");
    expect(mensagemEnvio({ ok: false, motivo: "limite" })).toBe("Muitas tentativas. Tente de novo mais tarde.");
    // 24 h depois das primeiras falhas, volta a funcionar.
    t.avancar(24 * 60 * 60_000);
    expect(await enviar(t)).toEqual({ ok: true });
  });

  it("o código certo não conta como falha", async () => {
    const t = montar();
    await enviar(t);
    await t.servico.conferirCodigo({ conta: CONTA, finalidade: "entrar", codigo: t.enviados[0].codigo });
    expect(t.eventos.filter((e) => e.tipo === "falha")).toHaveLength(0);
  });
});

describe("aparelho confiável", () => {
  it("confia por 30 dias só para a mesma conta", async () => {
    const t = montar();
    const { token, expiraEm } = await t.servico.confiarAparelho(CONTA);
    expect(t.aparelhos[0].hash).toBe(hashToken(token));
    expect(expiraEm.getTime() - new Date("2026-12-12T12:00:00Z").getTime()).toBe(DIAS_CONFIANCA * 86_400_000);
    expect(await t.servico.aparelhoConfiavel(CONTA, token)).toBe(true);
    expect(await t.servico.aparelhoConfiavel("22222222-2222-4222-8222-222222222222", token)).toBe(false);
    expect(await t.servico.aparelhoConfiavel(CONTA, "outro")).toBe(false);
    expect(await t.servico.aparelhoConfiavel(CONTA, undefined)).toBe(false);
    t.avancar(DIAS_CONFIANCA * 86_400_000);
    expect(await t.servico.aparelhoConfiavel(CONTA, token)).toBe(false);
  });

  it("encerrar a confiança apaga os aparelhos da conta", async () => {
    const t = montar();
    const { token } = await t.servico.confiarAparelho(CONTA);
    await t.servico.esquecerAparelhos(CONTA);
    expect(await t.servico.aparelhoConfiavel(CONTA, token)).toBe(false);
  });
});

describe("e-mail", () => {
  it("o modelo do código traz o código, a validade e não pede senha", () => {
    const m = mensagemCodigo("123456", "entrar");
    expect(m.assunto).toMatch(/código/i);
    expect(m.texto).toContain("123456");
    expect(m.texto).toMatch(/10 minutos/);
    expect(m.html).toContain("123456");
    expect(mensagemCodigo("654321", "ligar").texto).toMatch(/ligar/i);
  });

  it("Resend: envia com a chave no cabeçalho e o remetente configurado", async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    const fetchFalso = vi.fn(async (url: string, init: RequestInit) => {
      chamadas.push({ url, init });
      return new Response(JSON.stringify({ id: "x" }), { status: 200 });
    });
    await enviarEmailResend(
      { para: "p@exemplo.test", assunto: "A", texto: "T", html: "<p>T</p>" },
      { chave: "re_teste", remetente: "Treinador <nao-responda@exemplo.test>", fetch: fetchFalso as unknown as typeof fetch },
    );
    expect(chamadas[0].url).toBe("https://api.resend.com/emails");
    expect((chamadas[0].init.headers as Record<string, string>).Authorization).toBe("Bearer re_teste");
    const corpo = JSON.parse(String(chamadas[0].init.body));
    expect(corpo).toMatchObject({ from: "Treinador <nao-responda@exemplo.test>", to: ["p@exemplo.test"], subject: "A", text: "T" });
  });

  it("Resend: resposta de erro vira exceção (sem repetir a chave)", async () => {
    const fetchFalso = vi.fn(async () => new Response("{}", { status: 422 }));
    await expect(enviarEmailResend(
      { para: "p@exemplo.test", assunto: "A", texto: "T", html: "<p>T</p>" },
      { chave: "re_segredo", remetente: "x@exemplo.test", fetch: fetchFalso as unknown as typeof fetch },
    )).rejects.toThrow(/422/);
    await expect(enviarEmailResend(
      { para: "p@exemplo.test", assunto: "A", texto: "T", html: "<p>T</p>" },
      { chave: "re_segredo", remetente: "x@exemplo.test", fetch: fetchFalso as unknown as typeof fetch },
    )).rejects.not.toThrow(/re_segredo/);
  });
});
