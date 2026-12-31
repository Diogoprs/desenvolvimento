import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cobrarCartaoComToken, faturaAbertaDaAssinatura } from "@/lib/asaas/cliente";
import { idSimulado } from "@/lib/asaas/simulado";
import { enviarEmail } from "@/lib/email/enviar";
import { urlDoSite } from "@/lib/painel/dados";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import type { Candidato, DepsCobrancaDiaria } from "./cobranca-diaria";

const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

/** Dependências reais da rotina diária de cobrança (service_role). Ids "sim_" não falam com o Asaas. */
export function depsCobrancaDiariaReais(db: SupabaseClient = criarClienteAdmin()): DepsCobrancaDiaria {
  return {
    hoje: hojeSP,
    async candidatos(hoje, apos, limite) {
      const [{ data, error }, { data: planos }] = await Promise.all([
        // Em páginas pela chave (valido_ate, personal_id) (0057, Task H).
        db.rpc("cobranca_diaria_candidatos_pagina", {
          p_hoje: hoje, p_apos_ate: apos?.valido_ate ?? null, p_apos_id: apos?.personal_id ?? null, p_limite: limite,
        }),
        db.from("planos").select("id, nome"),
      ]);
      if (error) throw new Error("FALHA_CANDIDATOS");
      const nomes = new Map((planos ?? []).map((p) => [p.id as string, p.nome as string]));
      type Linha = { personal_id: string; email: string; nome: string; plano_id: string; plano_proximo: string | null; preco: number; valido_ate: string; asaas_subscription_id: string | null };
      return ((data ?? []) as Linha[]).map(
        (l): Candidato => ({
          personal_id: l.personal_id,
          email: l.email,
          nome: l.nome,
          plano_nome: nomes.get(l.plano_proximo ?? l.plano_id) ?? l.plano_id,
          preco: Number(l.preco),
          valido_ate: l.valido_ate,
          asaas_subscription_id: l.asaas_subscription_id,
        }),
      );
    },
    async reservar(t) {
      const { data, error } = await db
        .from("tentativas_cobranca")
        .upsert(
          { personal_id: t.personalId, ciclo: t.ciclo, etapa: t.etapa, dia: t.dia, meio: t.meio },
          { onConflict: "personal_id,ciclo,etapa", ignoreDuplicates: true },
        )
        .select("id");
      if (error) throw new Error("FALHA_RESERVAR");
      return (data ?? []).length > 0;
    },
    async concluir(t) {
      const { error } = await db
        .from("tentativas_cobranca")
        .update({ resultado: t.resultado, cobranca_id: t.cobrancaId ?? null, erro: t.erro ?? null, atualizado_em: new Date().toISOString() })
        .eq("personal_id", t.personalId)
        .eq("ciclo", t.ciclo)
        .eq("etapa", t.etapa);
      if (error) throw new Error("FALHA_CONCLUIR");
    },
    async faturaDaAssinatura(subId) {
      if (idSimulado(subId)) return null;
      const f = await faturaAbertaDaAssinatura(subId);
      return f ? { id: f.id, invoiceUrl: f.invoiceUrl, billingType: f.billingType, creditCardToken: f.creditCardToken } : null;
    },
    cobrarCartao: (paymentId, token) => cobrarCartaoComToken(paymentId, token),
    async renovacaoAberta(personalId) {
      const { data, error } = await db
        .from("cobrancas")
        .select("fatura_url")
        .eq("personal_id", personalId)
        .eq("tipo", "renovacao")
        .in("status", ["PENDENTE", "VENCIDA"])
        .limit(1)
        .maybeSingle();
      if (error) throw new Error("FALHA_RENOVACAO");
      return (data?.fatura_url as string | null | undefined) ?? null;
    },
    urlPlano: () => `${urlDoSite()}/painel/plano`,
    enviarEmail,
    registrar: (m) => console.info(m),
  };
}
