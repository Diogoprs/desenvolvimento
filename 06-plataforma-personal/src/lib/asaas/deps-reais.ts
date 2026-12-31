import "server-only";
import { cancelarAssinaturaAsaas, cancelarCobrancaAsaas } from "@/lib/asaas/cliente";
import { atualizarValorOuSimular } from "@/lib/asaas/simulado";
import { registrarPendenciaAsaas } from "@/lib/asaas/pendencias-servidor";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { ErroEventoInvalido, type DepsWebhook } from "@/lib/asaas/webhook";

/**
 * Erro do banco com o código do Postgres (`code`), para a rota separar a falha passageira (500, o Asaas
 * tenta de novo) da que nova tentativa não resolve (restrição, dado inválido: 200 com pendência; Task H2, G).
 */
function falhaBanco(mensagem: string, erro: { code?: string } | null): Error {
  return Object.assign(new Error(mensagem), { code: erro?.code ?? "" });
}

function hojeSP(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

/** Dependências reais do webhook: banco pelo cliente admin (usado pela rota do webhook e pela simulação do admin) e o cliente Asaas. */
export function depsReais(): DepsWebhook {
  const db = criarClienteAdmin();
  return {
    async jaProcessado(id) {
      const { data, error } = await db.from("eventos_asaas").select("id").eq("id", id).maybeSingle();
      if (error) throw falhaBanco("Falha ao consultar evento.", error);
      return !!data;
    },
    async registrar(id, tipo, payload) {
      const { error } = await db.from("eventos_asaas").upsert({ id, tipo, payload }, { onConflict: "id", ignoreDuplicates: true });
      if (error) throw falhaBanco("Falha ao registrar evento.", error);
    },
    async lerAssinatura(personalId) {
      // Troca de plano já paga e vencida (plano_proximo_desde) é gravada antes de ler.
      const rolou = await db.rpc("rolar_planos_agendados", { p_personal: personalId });
      if (rolou.error) throw falhaBanco("Falha ao aplicar o plano agendado.", rolou.error);
      const { data, error } = await db
        .from("assinaturas")
        .select("plano_id, valido_ate, plano_proximo, plano_proximo_desde, preco_proximo, preco_contratado, asaas_subscription_id")
        .eq("personal_id", personalId)
        .maybeSingle();
      if (error) throw falhaBanco("Falha ao ler assinatura.", error);
      if (!data) return null;
      return {
        ...data,
        preco_contratado: Number(data.preco_contratado),
        preco_proximo: data.preco_proximo === null ? null : Number(data.preco_proximo),
      };
    },
    async salvarAssinatura(personalId, dados) {
      const { error } = await db
        .from("assinaturas")
        .update({ ...dados, atualizado_em: new Date().toISOString() })
        .eq("personal_id", personalId);
      if (error) throw falhaBanco("Falha ao salvar assinatura.", error);
    },
    async lerCobranca(id) {
      const { data, error } = await db.from("cobrancas").select("status, aplicada_em, ciclo_valido_ate, valor_estornado, estorno_parcial_pendente").eq("id", id).maybeSingle();
      if (error) throw falhaBanco("Falha ao ler cobrança.", error);
      return data
        ? {
            status: data.status as string,
            aplicada: data.aplicada_em !== null,
            ciclo_valido_ate: (data.ciclo_valido_ate as string | null) ?? null,
            valor_estornado: Number(data.valor_estornado ?? 0),
            estorno_parcial_pendente: data.estorno_parcial_pendente == null ? null : Number(data.estorno_parcial_pendente),
          }
        : null;
    },
    async salvarCobranca(c) {
      const { error } = await db.from("cobrancas").upsert(c, { onConflict: "id" });
      if (error) throw falhaBanco("Falha ao salvar cobrança.", error);
    },
    async precoDoPlano(planoId) {
      const { data, error } = await db.from("planos").select("preco").eq("id", planoId).maybeSingle();
      if (error) throw falhaBanco("Falha ao ler o plano.", error);
      // Plano que não existe aqui (referência antiga ou inventada): nova tentativa não resolve.
      if (!data) throw new ErroEventoInvalido("PLANO_DESCONHECIDO");
      return Number(data.preco);
    },
    async personalExiste(personalId) {
      const { data, error } = await db.from("personais").select("id").eq("id", personalId).maybeSingle();
      if (error) throw falhaBanco("Falha ao consultar o personal.", error);
      return !!data;
    },
    async contaEncerrada(personalId) {
      const { data, error } = await db.from("contas").select("encerrada_em").eq("id", personalId).maybeSingle();
      if (error) throw falhaBanco("Falha ao consultar a conta.", error);
      return !!data?.encerrada_em;
    },
    async trocasEmAberto(personalId, cicloNovo) {
      const { data, error } = await db
        .from("cobrancas")
        .select("id")
        .eq("personal_id", personalId)
        .eq("tipo", "troca")
        .in("status", ["PENDENTE", "VENCIDA"])
        .or(`ciclo_valido_ate.is.null,ciclo_valido_ate.lt.${cicloNovo}`);
      if (error) throw falhaBanco("Falha ao listar cobranças.", error);
      return (data ?? []).map((c) => c.id as string);
    },
    async marcarCobrancaCancelada(id) {
      const { error } = await db.from("cobrancas").update({ status: "CANCELADA" }).eq("id", id).in("status", ["PENDENTE", "VENCIDA"]);
      if (error) throw falhaBanco("Falha ao cancelar cobrança.", error);
    },
    async marcarCobrancaEstornada(id) {
      const { error } = await db
        .from("cobrancas")
        .update({ status: "ESTORNADA", estorno_em: new Date().toISOString(), estorno_falha: null })
        .eq("id", id)
        // Status final CANCELADA nunca muda; ESTORNADA já está.
        .not("status", "in", "(ESTORNADA,CANCELADA)");
      if (error) throw falhaBanco("Falha ao registrar o estorno.", error);
    },
    async resolverEstornoParcial(id) {
      const { data, error } = await db.from("cobrancas").select("valor_estornado, estorno_parcial_pendente").eq("id", id).maybeSingle();
      if (error) throw falhaBanco("Falha ao ler cobrança.", error);
      if (!data || data.estorno_parcial_pendente == null) return;
      const total = (Math.round(Number(data.valor_estornado ?? 0) * 100) + Math.round(Number(data.estorno_parcial_pendente) * 100)) / 100;
      // Condicional: só grava se o pendente ainda for o lido (evento repetido ao mesmo tempo não soma duas vezes).
      const { error: e2 } = await db
        .from("cobrancas")
        .update({ valor_estornado: total, estorno_parcial_pendente: null, estorno_falha: null, estorno_em: new Date().toISOString() })
        .eq("id", id)
        .eq("estorno_parcial_pendente", data.estorno_parcial_pendente);
      if (e2) throw falhaBanco("Falha ao registrar o estorno.", e2);
    },
    cancelarCobrancaAsaas: (id) => cancelarCobrancaAsaas(id),
    cancelarAssinaturaAsaas: (id) => cancelarAssinaturaAsaas(id),
    avisar: (msg) => console.warn(msg),
    // Assinatura "sim_" (DEV_FERRAMENTAS=1): não fala com o Asaas (pagamento simulado pelo admin).
    atualizarValorAssinatura: (subId, valor) => atualizarValorOuSimular(subId, valor),
    hojeISO: hojeSP,
    agoraISO: () => new Date().toISOString(),
    registrarPendencia: (p) => registrarPendenciaAsaas(db, p),
    async resolverPendenciaDoPagamento(paymentId) {
      const { error } = await db
        .from("pendencias_asaas")
        .update({ resolvido_em: new Date().toISOString(), atualizado_em: new Date().toISOString(), resolucao: "feita" })
        .eq("tipo", "estornar_pagamento")
        .eq("asaas_id", paymentId)
        .is("resolvido_em", null);
      if (error) throw falhaBanco("Falha ao resolver a pendência.", error);
    },
    async assinaturaDaSubscription(subId) {
      const { data, error } = await db.from("assinaturas").select("personal_id").eq("asaas_subscription_id", subId).maybeSingle();
      if (error) throw falhaBanco("Falha ao ler assinatura.", error);
      if (!data) return null;
      const personalId = data.personal_id as string;
      const conta = await db.from("contas").select("encerrada_em").eq("id", personalId).maybeSingle();
      if (conta.error) throw falhaBanco("Falha ao consultar a conta.", conta.error);
      return { personalId, encerrada: !!conta.data?.encerrada_em };
    },
    async resolverCancelamentoDaCobrancaPaga(paymentId) {
      const { error } = await db
        .from("pendencias_asaas")
        .update({ resolvido_em: new Date().toISOString(), atualizado_em: new Date().toISOString(), resolucao: "cobranca_paga" })
        .eq("tipo", "cancelar_cobranca")
        .eq("asaas_id", paymentId)
        .is("resolvido_em", null);
      if (error) throw falhaBanco("Falha ao resolver a pendência.", error);
    },
  };
}
