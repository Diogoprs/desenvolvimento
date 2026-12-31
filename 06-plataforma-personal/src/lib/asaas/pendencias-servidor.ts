import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { atualizarValorAssinatura } from "@/lib/asaas/cliente";
import { cancelarMensalidadesAbertas } from "@/lib/asaas/cobrancas-abertas";
import { cancelarAssinaturaOuSimular, cancelarCobrancaOuSimular, idSimulado } from "@/lib/asaas/simulado";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { PENDENCIAS_SO_DO_ADMIN, type DepsPendencias, type NovaPendencia, type PendenciaAberta } from "./pendencias";

/** Grava (ou soma uma tentativa a) uma pendência no Asaas. Só service_role. Lança em falha. */
export async function registrarPendenciaAsaas(db: SupabaseClient, p: NovaPendencia): Promise<void> {
  const { error } = await db.rpc("registrar_pendencia_asaas", {
    p_tipo: p.tipo,
    p_asaas_id: p.asaasId,
    p_personal: p.personalId,
    p_valor: p.valor ?? null,
    p_erro: p.erro,
  });
  if (error) throw new Error("FALHA_PENDENCIA");
}

/** Dependências reais das pendências (service_role). Ids "sim_" são simulados no desenvolvimento. */
export function depsPendenciasReais(db: SupabaseClient = criarClienteAdmin()): DepsPendencias {
  return {
    async assinaturasDeContasEncerradas() {
      const { data, error } = await db.rpc("assinaturas_de_contas_encerradas");
      if (error) throw new Error("FALHA_LISTAR");
      return (data ?? []) as { personal_id: string; asaas_subscription_id: string }[];
    },
    async listarPendencias() {
      const { data, error } = await db
        .from("pendencias_asaas")
        .select("id, tipo, asaas_id, personal_id, valor")
        .is("resolvido_em", null)
        // As que só o admin resolve não são refeitas (estornar_pagamento e as de conferir, Task H).
        .not("tipo", "in", `(${PENDENCIAS_SO_DO_ADMIN.join(",")})`)
        .order("criado_em")
        .limit(200);
      if (error) throw new Error("FALHA_LISTAR");
      return (data ?? []).map((p) => ({ ...p, valor: p.valor === null ? null : Number(p.valor) })) as PendenciaAberta[];
    },
    registrarPendencia: (p) => registrarPendenciaAsaas(db, p),
    async resolverPendencia(id, resolucao = "feita") {
      const { error } = await db
        .from("pendencias_asaas")
        .update({ resolvido_em: new Date().toISOString(), atualizado_em: new Date().toISOString(), resolucao })
        .eq("id", id)
        .is("resolvido_em", null);
      if (error) throw new Error("FALHA_RESOLVER");
    },
    cancelarAssinaturaAsaas: (id) => cancelarAssinaturaOuSimular(id),
    cancelarCobrancaAsaas: (id) => cancelarCobrancaOuSimular(id),
    atualizarValorAssinaturaAsaas: (id, valor) => (idSimulado(id) ? Promise.resolve() : atualizarValorAssinatura(id, valor)),
    async limparAssinaturaCancelada(personalId, sub) {
      const { error } = await db
        .from("assinaturas")
        .update({ asaas_subscription_id: null, fatura_pendente_url: null, atualizado_em: new Date().toISOString() })
        .eq("personal_id", personalId)
        .eq("asaas_subscription_id", sub);
      if (error) throw new Error("FALHA_ASSINATURA_LOCAL");
      if (!(await cancelarMensalidadesAbertas(db, personalId))) throw new Error("FALHA_MENSALIDADES");
    },
    async cobrancaJaPaga(id) {
      const { data, error } = await db.from("cobrancas").select("status").eq("id", id).maybeSingle();
      if (error) throw new Error("FALHA_COBRANCA_LOCAL");
      return !!data && ["PAGA", "PAGA_FORA_DO_CICLO", "ESTORNADA", "ESTORNO_FALHOU"].includes(data.status as string);
    },
    async marcarCobrancaCancelada(id) {
      const { error } = await db.from("cobrancas").update({ status: "CANCELADA" }).eq("id", id).in("status", ["PENDENTE", "VENCIDA"]);
      if (error) throw new Error("FALHA_COBRANCA_LOCAL");
    },
    async valorEsperado(personalId, sub) {
      const { data, error } = await db
        .from("assinaturas")
        .select("asaas_subscription_id, preco_contratado, plano_proximo, preco_proximo")
        .eq("personal_id", personalId)
        .maybeSingle();
      if (error) throw new Error("FALHA_ASSINATURA_LOCAL");
      if (!data || data.asaas_subscription_id !== sub) return null;
      return data.plano_proximo && data.preco_proximo != null ? Number(data.preco_proximo) : Number(data.preco_contratado);
    },
    registrar: (m) => console.info(m),
  };
}
