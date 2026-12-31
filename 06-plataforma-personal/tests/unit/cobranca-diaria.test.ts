import { describe, expect, it } from "vitest";
import { ErroAsaas } from "@/lib/asaas/cliente";
import {
  etapaDoDia,
  executarCobrancaDiaria,
  type Candidato,
  type DepsCobrancaDiaria,
  type FaturaDaAssinatura,
} from "@/lib/asaas/cobranca-diaria";
import { mensagemLembreteCobranca, mensagemRegularizar } from "@/lib/email/modelos";
import type { MensagemEmail } from "@/lib/email/tipos";

describe("etapaDoDia (tentativas D-3, D-1, D0 e 3 dias para regularizar)", () => {
  const venc = "2027-01-10";
  it("calendário em volta do vencimento", () => {
    expect(etapaDoDia(venc, "2027-01-06")).toBeNull();
    expect(etapaDoDia(venc, "2027-01-07")).toBe("D-3");
    expect(etapaDoDia(venc, "2027-01-08")).toBeNull();
    expect(etapaDoDia(venc, "2027-01-09")).toBe("D-1");
    expect(etapaDoDia(venc, "2027-01-10")).toBe("D0");
    expect(etapaDoDia(venc, "2027-01-11")).toBe("regularizar");
    expect(etapaDoDia(venc, "2027-01-13")).toBe("regularizar");
    expect(etapaDoDia(venc, "2027-01-14")).toBeNull();
  });

  it("vira o mês e o ano", () => {
    expect(etapaDoDia("2027-03-01", "2027-02-26")).toBe("D-3");
    expect(etapaDoDia("2026-12-31", "2027-01-03")).toBe("regularizar");
    expect(etapaDoDia("2026-12-31", "2027-01-04")).toBeNull();
  });
});

type Tentativa = { personalId: string; ciclo: string; etapa: string; dia?: string; meio?: string; resultado?: string; cobrancaId?: string | null; erro?: string | null };

function criar(opc: {
  hoje: string;
  candidatos: Candidato[];
  faturas?: Record<string, FaturaDaAssinatura | null>;
  cartaoFalha?: boolean;
  renovacao?: string | null;
  emailFalha?: boolean;
  tamanhoPagina?: number;
}) {
  const paginas: (string | null)[] = [];
  const tentativas = new Map<string, Tentativa>();
  const emails: MensagemEmail[] = [];
  const cartoes: string[] = [];
  const logs: string[] = [];
  const d: DepsCobrancaDiaria = {
    hoje: () => opc.hoje,
    // Como cobranca_diaria_candidatos_pagina: ordem (valido_ate, personal_id), depois do cursor, até o limite.
    candidatos: async (_hoje, apos, limite) => {
      paginas.push(apos ? `${apos.valido_ate}|${apos.personal_id}` : null);
      const chave = (c: Candidato) => `${c.valido_ate}|${c.personal_id}`;
      return [...opc.candidatos]
        .sort((a, b) => (chave(a) < chave(b) ? -1 : 1))
        .filter((c) => !apos || chave(c) > `${apos.valido_ate}|${apos.personal_id}`)
        .slice(0, limite);
    },
    tamanhoPagina: opc.tamanhoPagina,
    reservar: async (t) => {
      const k = `${t.personalId}|${t.ciclo}|${t.etapa}`;
      if (tentativas.has(k)) return false;
      tentativas.set(k, { ...t, resultado: "pendente" });
      return true;
    },
    concluir: async (t) => {
      const k = `${t.personalId}|${t.ciclo}|${t.etapa}`;
      tentativas.set(k, { ...tentativas.get(k)!, ...t });
    },
    faturaDaAssinatura: async (sub) => opc.faturas?.[sub] ?? null,
    cobrarCartao: async (id, token) => {
      cartoes.push(`${id}:${token}`);
      if (opc.cartaoFalha) throw new ErroAsaas(400, "invalid_creditCard", "Cartão de Fulana recusado");
    },
    renovacaoAberta: async () => opc.renovacao ?? null,
    urlPlano: () => "https://app.exemplo/painel/plano",
    enviarEmail: async (m) => {
      if (opc.emailFalha) throw new Error("RESEND_HTTP_500");
      emails.push(m);
    },
    registrar: (m) => void logs.push(m),
  };
  return { d, tentativas, emails, cartoes, logs, paginas };
}

const cand = (o: Partial<Candidato> = {}): Candidato => ({
  personal_id: "p1", email: "ana@exemplo.com", nome: "Ana Souza", plano_nome: "Plano 2", preco: 40,
  valido_ate: "2027-01-10", asaas_subscription_id: "sub_1", ...o,
});
const pix: FaturaDaAssinatura = { id: "pay_1", invoiceUrl: "https://sandbox.asaas.com/i/pay_1", billingType: "PIX", creditCardToken: null };
const cartao: FaturaDaAssinatura = { id: "pay_2", invoiceUrl: "https://sandbox.asaas.com/i/pay_2", billingType: "CREDIT_CARD", creditCardToken: "tok_1" };

describe("executarCobrancaDiaria", () => {
  it("passa por todos os candidatos em páginas, sem repetir (antes parava em 2000)", async () => {
    const lista = ["p1", "p2", "p3", "p4", "p5"].map((id, i) => cand({ personal_id: id, email: `${id}@exemplo.com`, asaas_subscription_id: null, valido_ate: i < 3 ? "2027-01-10" : "2027-01-08" }));
    const t = criar({ hoje: "2027-01-07", candidatos: lista, tamanhoPagina: 2 });
    const r = await executarCobrancaDiaria(t.d);
    expect(r.candidatos).toBe(5);
    expect(t.paginas).toEqual([null, "2027-01-08|p5", "2027-01-10|p2"]);
    // D-1 (vence 08) e D-3 (vence 10): um lembrete para cada um, uma vez só.
    expect(t.emails.map((e) => e.para).sort()).toEqual(["p1@exemplo.com", "p2@exemplo.com", "p3@exemplo.com", "p4@exemplo.com", "p5@exemplo.com"]);
  });

  it("página maior que o teto do banco (1000) é reduzida a 1000 (senão pararia na primeira)", async () => {
    const t = criar({ hoje: "2027-01-07", candidatos: [], tamanhoPagina: 5000 });
    const limites: number[] = [];
    const original = t.d.candidatos;
    t.d.candidatos = async (h, a, l) => {
      limites.push(l);
      return original(h, a, l);
    };
    await executarCobrancaDiaria(t.d);
    expect(limites).toEqual([1000]);
  });

  it("página cheia exata: pede mais uma e para na vazia", async () => {
    const t = criar({ hoje: "2027-01-07", candidatos: [cand({ personal_id: "p1" }), cand({ personal_id: "p2" })], faturas: { sub_1: pix }, tamanhoPagina: 2 });
    expect((await executarCobrancaDiaria(t.d)).candidatos).toBe(2);
    expect(t.paginas).toEqual([null, "2027-01-10|p2"]);
  });


  it("automática com Pix/boleto: lembrete com o link da fatura; rodar de novo no mesmo dia não repete", async () => {
    const t = criar({ hoje: "2027-01-07", candidatos: [cand()], faturas: { sub_1: pix } });
    expect(await executarCobrancaDiaria(t.d)).toEqual({ candidatos: 1, tentativas: 1, cartoes: 0, emails: 1, falhas: 0 });
    expect(t.emails[0].assunto).toBe("Seu plano vence em 10/01/2027: renove para não perder os limites");
    expect(t.emails[0].texto).toContain("https://sandbox.asaas.com/i/pay_1");
    expect(t.emails[0].texto).toContain("R$ 40,00");
    expect([...t.tentativas.values()]).toEqual([
      expect.objectContaining({ etapa: "D-3", meio: "lembrete", resultado: "ok", cobrancaId: "pay_1" }),
    ]);
    expect(await executarCobrancaDiaria(t.d)).toMatchObject({ tentativas: 0, emails: 0 });
    expect(t.emails).toHaveLength(1);
  });

  it("automática com cartão guardado: nova tentativa no cartão, sem e-mail", async () => {
    const t = criar({ hoje: "2027-01-09", candidatos: [cand()], faturas: { sub_1: cartao } });
    expect(await executarCobrancaDiaria(t.d)).toMatchObject({ tentativas: 1, cartoes: 1, emails: 0 });
    expect(t.cartoes).toEqual(["pay_2:tok_1"]);
    expect([...t.tentativas.values()][0]).toMatchObject({ etapa: "D-1", meio: "cartao", resultado: "ok" });
  });

  it("cartão recusado: registra a falha só com o código e manda o lembrete com o link", async () => {
    const t = criar({ hoje: "2027-01-10", candidatos: [cand()], faturas: { sub_1: cartao }, cartaoFalha: true });
    expect(await executarCobrancaDiaria(t.d)).toMatchObject({ tentativas: 1, cartoes: 0, emails: 1, falhas: 0 });
    expect(t.emails[0].assunto).toContain("vence hoje");
    expect([...t.tentativas.values()][0]).toMatchObject({ etapa: "D0", resultado: "falhou", erro: "ASAAS_HTTP_400" });
    expect(t.logs.join(" ")).not.toContain("Fulana");
  });

  it("fatura de cartão sem token: registra no log e manda o lembrete", async () => {
    const t = criar({ hoje: "2027-01-07", candidatos: [cand()], faturas: { sub_1: { ...cartao, creditCardToken: null } } });
    await executarCobrancaDiaria(t.d);
    expect(t.cartoes).toEqual([]);
    expect(t.emails).toHaveLength(1);
    expect(t.logs.join(" ")).toContain("sem token");
  });

  it("automática sem fatura em aberto: registra sem_fatura e não manda nada", async () => {
    const t = criar({ hoje: "2027-01-07", candidatos: [cand()], faturas: {} });
    await executarCobrancaDiaria(t.d);
    expect(t.emails).toEqual([]);
    expect([...t.tentativas.values()][0]).toMatchObject({ resultado: "sem_fatura" });
  });

  it("manual: lembrete com o link da renovação em aberto ou da tela Meu plano", async () => {
    const a = criar({ hoje: "2027-01-07", candidatos: [cand({ asaas_subscription_id: null })], renovacao: "https://sandbox.asaas.com/i/pay_r" });
    await executarCobrancaDiaria(a.d);
    expect(a.emails[0].texto).toContain("https://sandbox.asaas.com/i/pay_r");
    expect(a.emails[0].texto).toContain("Sua renovação é manual");
    const b = criar({ hoje: "2027-01-07", candidatos: [cand({ asaas_subscription_id: null })] });
    await executarCobrancaDiaria(b.d);
    expect(b.emails[0].texto).toContain("https://app.exemplo/painel/plano");
  });

  it("dias para regularizar: um aviso por ciclo (não repete no D+2 e D+3)", async () => {
    const t = criar({ hoje: "2027-01-11", candidatos: [cand()], faturas: { sub_1: pix } });
    await executarCobrancaDiaria(t.d);
    expect(t.emails[0].assunto).toBe("Seu plano venceu: regularize até 13/01/2027");
    expect(t.emails[0].texto).toContain("https://sandbox.asaas.com/i/pay_1");
    t.d.hoje = () => "2027-01-12";
    await executarCobrancaDiaria(t.d);
    expect(t.emails).toHaveLength(1);
    expect([...t.tentativas.values()]).toEqual([expect.objectContaining({ etapa: "regularizar", meio: "aviso", resultado: "ok" })]);
  });

  it("dia sem etapa: não faz nada", async () => {
    const t = criar({ hoje: "2027-01-08", candidatos: [cand()], faturas: { sub_1: pix } });
    expect(await executarCobrancaDiaria(t.d)).toEqual({ candidatos: 1, tentativas: 0, cartoes: 0, emails: 0, falhas: 0 });
  });

  it("falha no e-mail: conta a falha, grava com o código e segue com os outros", async () => {
    const t = criar({ hoje: "2027-01-07", candidatos: [cand(), cand({ personal_id: "p2" })], faturas: { sub_1: pix }, emailFalha: true });
    expect(await executarCobrancaDiaria(t.d)).toMatchObject({ tentativas: 2, falhas: 2 });
    expect([...t.tentativas.values()].map((x) => x.resultado)).toEqual(["falhou", "falhou"]);
  });
});

describe("e-mails da cobrança", () => {
  it("escapa o nome e o link no HTML", () => {
    const m = mensagemLembreteCobranca({
      para: "a@b.c", nome: "<script>x</script>", plano: "Plano 1", valor: 30, vencimento: "2027-01-10",
      link: 'https://x/?a="1"', automatica: true, etapa: "D-1",
    });
    expect(m.assunto).toContain("vence amanhã");
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;");
    expect(m.html).toContain("&quot;1&quot;");
    const r = mensagemRegularizar({ para: "a@b.c", nome: "Ana", plano: "Plano 1", venceu: "2027-01-10", ate: "2027-01-13", link: "https://x" });
    expect(r.texto).toContain("Você tem até 13/01/2027 para regularizar");
  });
});
