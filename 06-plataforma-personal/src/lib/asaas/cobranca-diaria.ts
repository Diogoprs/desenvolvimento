// Rotina diária da cobrança da renovação, isolada do banco, do Asaas e do e-mail
// (dependências injetadas; as reais ficam em cobranca-diaria-servidor.ts).
//
// * 3 tentativas, nos dias D-3, D-1 e D0 do vencimento (valido_ate):
//   - renovação automática com cartão guardado: nova tentativa de cobrança no cartão (melhor esforço);
//     se o Asaas recusar, vai o lembrete por e-mail;
//   - renovação automática com Pix, boleto ou meio ainda não escolhido: lembrete por e-mail com o link da fatura;
//   - renovação manual: lembrete por e-mail com o link da renovação em aberto, ou da tela Meu plano.
// * Do D+1 ao D+3 (3 dias para regularizar): um e-mail de aviso por ciclo, com o prazo e o link.
// * Idempotente: cada (personal, ciclo, etapa) é reservado uma vez em tentativas_cobranca antes de agir;
//   rodar de novo no mesmo dia (ou em outro dia do mesmo ciclo) não repete nada. Todo resultado fica gravado.
import { diasEntre, fimRegularizar } from "@/lib/planos/ciclo";
import { mensagemLembreteCobranca, mensagemRegularizar } from "@/lib/email/modelos";
import type { MensagemEmail } from "@/lib/email/tipos";
import { codigoFalhaAsaas } from "./pendencias";

export type EtapaCobranca = "D-3" | "D-1" | "D0" | "regularizar";

/** Etapa do dia para um vencimento: D-3, D-1, D0, regularizar (D+1 a D+3) ou null (nenhuma ação hoje). */
export function etapaDoDia(validoAte: string, hoje: string): EtapaCobranca | null {
  const faltam = diasEntre(hoje, validoAte);
  if (faltam === 3) return "D-3";
  if (faltam === 1) return "D-1";
  if (faltam === 0) return "D0";
  if (faltam < 0 && hoje <= fimRegularizar(validoAte)) return "regularizar";
  return null;
}

export type Candidato = {
  personal_id: string;
  email: string;
  nome: string;
  plano_nome: string;
  /** Preço da próxima renovação (a descida agendada, se houver). */
  preco: number;
  valido_ate: string;
  asaas_subscription_id: string | null;
};

export type FaturaDaAssinatura = { id: string; invoiceUrl: string; billingType: string; creditCardToken: string | null };

export type CursorCandidatos = { valido_ate: string; personal_id: string };

export const TAMANHO_PAGINA_CANDIDATOS = 500;
/** cobranca_diaria_candidatos_pagina devolve no máximo 1000 por página (0057): acima disso a rotina pararia na primeira. */
const MAXIMO_PAGINA_CANDIDATOS = 1000;

export type ResultadoTentativa = "ok" | "falhou" | "sem_fatura";

export type DepsCobrancaDiaria = {
  hoje(): string;
  /**
   * Uma página de candidatos, em ordem de (valido_ate, personal_id), depois de `apos` (null = primeira).
   * A rotina pede páginas até vir uma menor que `limite`.
   */
  candidatos(hoje: string, apos: CursorCandidatos | null, limite: number): Promise<Candidato[]>;
  /** Tamanho da página (teste); padrão TAMANHO_PAGINA_CANDIDATOS. */
  tamanhoPagina?: number;
  /** Reserva (insert sem repetir) a etapa do ciclo. true = esta execução reservou e deve agir. */
  reservar(t: { personalId: string; ciclo: string; etapa: EtapaCobranca; dia: string; meio: "cartao" | "lembrete" | "aviso" }): Promise<boolean>;
  concluir(t: { personalId: string; ciclo: string; etapa: EtapaCobranca; resultado: ResultadoTentativa; cobrancaId?: string | null; erro?: string | null }): Promise<void>;
  /** Fatura em aberto (PENDING/OVERDUE) da assinatura no Asaas, ou null. */
  faturaDaAssinatura(subId: string): Promise<FaturaDaAssinatura | null>;
  /** Nova tentativa no cartão guardado (melhor esforço). */
  cobrarCartao(paymentId: string, token: string): Promise<void>;
  /** Link da renovação manual em aberto do personal, se houver. */
  renovacaoAberta(personalId: string): Promise<string | null>;
  /** Endereço da tela Meu plano (para a renovação manual sem cobrança em aberto). */
  urlPlano(): string;
  enviarEmail(msg: MensagemEmail): Promise<void>;
  /** Log sem dados pessoais (só ids e códigos). */
  registrar(m: string): void;
};

export type ResumoCobrancaDiaria = { candidatos: number; tentativas: number; cartoes: number; emails: number; falhas: number };

export async function executarCobrancaDiaria(d: DepsCobrancaDiaria): Promise<ResumoCobrancaDiaria> {
  const hoje = d.hoje();
  const resumo: ResumoCobrancaDiaria = { candidatos: 0, tentativas: 0, cartoes: 0, emails: 0, falhas: 0 };
  const tamanho = Math.max(1, Math.min(d.tamanhoPagina ?? TAMANHO_PAGINA_CANDIDATOS, MAXIMO_PAGINA_CANDIDATOS));
  let apos: CursorCandidatos | null = null;
  for (;;) {
    const pagina = await d.candidatos(hoje, apos, tamanho);
    resumo.candidatos += pagina.length;
    for (const c of pagina) await processarCandidato(d, c, hoje, resumo);
    if (pagina.length < tamanho) break;
    const ultimo = pagina[pagina.length - 1];
    // Proteção: uma página que não avança a chave encerraria num laço sem fim.
    if (apos && ultimo.valido_ate === apos.valido_ate && ultimo.personal_id === apos.personal_id) break;
    apos = { valido_ate: ultimo.valido_ate, personal_id: ultimo.personal_id };
  }
  return resumo;
}

async function processarCandidato(d: DepsCobrancaDiaria, c: Candidato, hoje: string, resumo: ResumoCobrancaDiaria): Promise<void> {
  const etapa = etapaDoDia(c.valido_ate, hoje);
  if (!etapa) return;
  const chave = { personalId: c.personal_id, ciclo: c.valido_ate, etapa };
  try {
    if (etapa === "regularizar") {
      if (!(await d.reservar({ ...chave, dia: hoje, meio: "aviso" }))) return;
      resumo.tentativas++;
      const link = await linkDoPersonal(d, c).catch(() => d.urlPlano());
      await d.enviarEmail(
        mensagemRegularizar({ para: c.email, nome: c.nome, plano: c.plano_nome, venceu: c.valido_ate, ate: fimRegularizar(c.valido_ate), link }),
      );
      resumo.emails++;
      await d.concluir({ ...chave, resultado: "ok" });
      return;
    }

    // D-3, D-1, D0.
    let fatura: FaturaDaAssinatura | null = null;
    if (c.asaas_subscription_id) {
      fatura = await d.faturaDaAssinatura(c.asaas_subscription_id);
      if (!fatura) {
        // Nada em aberto no Asaas (a fatura ainda não foi gerada ou já foi paga): só registra.
        if (await d.reservar({ ...chave, dia: hoje, meio: "lembrete" })) {
          resumo.tentativas++;
          await d.concluir({ ...chave, resultado: "sem_fatura" });
        }
        return;
      }
    }
    const cartao = !!fatura && fatura.billingType === "CREDIT_CARD" && !!fatura.creditCardToken;
    if (fatura && fatura.billingType === "CREDIT_CARD" && !fatura.creditCardToken) {
      // O Asaas não devolveu o token do cartão: a nova tentativa no cartão não é possível; vai o lembrete.
      d.registrar(`cobrança diária: fatura ${fatura.id} no cartão sem token; lembrete por e-mail no lugar da nova tentativa`);
    }
    if (!(await d.reservar({ ...chave, dia: hoje, meio: cartao ? "cartao" : "lembrete" }))) return;
    resumo.tentativas++;

    let erroCartao: string | null = null;
    if (cartao && fatura) {
      try {
        await d.cobrarCartao(fatura.id, fatura.creditCardToken as string);
        resumo.cartoes++;
        await d.concluir({ ...chave, resultado: "ok", cobrancaId: fatura.id });
        return;
      } catch (e) {
        // Cartão recusado: o personal recebe o lembrete com o link para pagar de outro jeito.
        erroCartao = codigoFalhaAsaas(e);
        d.registrar(`cobrança diária: tentativa no cartão da fatura ${fatura.id} falhou (${erroCartao})`);
      }
    }
    const link = fatura?.invoiceUrl ?? (await d.renovacaoAberta(c.personal_id).catch(() => null)) ?? d.urlPlano();
    await d.enviarEmail(
      mensagemLembreteCobranca({
        para: c.email, nome: c.nome, plano: c.plano_nome, valor: c.preco, vencimento: c.valido_ate, link,
        automatica: !!c.asaas_subscription_id, etapa,
      }),
    );
    resumo.emails++;
    await d.concluir({ ...chave, resultado: erroCartao ? "falhou" : "ok", cobrancaId: fatura?.id ?? null, erro: erroCartao });
  } catch (e) {
    resumo.falhas++;
    const erro = codigoFalhaAsaas(e);
    d.registrar(`cobrança diária: falha na etapa ${etapa} do personal ${c.personal_id} (${erro})`);
    await d.concluir({ ...chave, resultado: "falhou", erro }).catch(() => undefined);
  }
}

async function linkDoPersonal(d: DepsCobrancaDiaria, c: Candidato): Promise<string> {
  if (c.asaas_subscription_id) return (await d.faturaDaAssinatura(c.asaas_subscription_id))?.invoiceUrl ?? d.urlPlano();
  return (await d.renovacaoAberta(c.personal_id)) ?? d.urlPlano();
}
