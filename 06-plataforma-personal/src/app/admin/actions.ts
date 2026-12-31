"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { notFound } from "next/navigation";
import { z } from "zod";
import { depsReais } from "@/lib/asaas/deps-reais";
import { processarEventoAsaas, type DepsWebhook, type EventoAsaas } from "@/lib/asaas/webhook";
import { exigirAdmin } from "@/lib/auth";
import { ferramentasDevLigadas } from "@/lib/dev-ferramentas";
import { mensagemDeErro } from "@/lib/erros";
import { tagPerfil } from "@/lib/publico/carregar";
import { DURACAO_BANIMENTO, SEM_BANIMENTO } from "@/lib/conta/encerrar";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { criarClienteServidor } from "@/lib/supabase/server";

export type Resultado = { erro?: string; ok?: boolean; aviso?: string };

/** O banco recusa quem não é admin (eh_admin); aqui só repassamos e limpamos o cache da página pública. */
async function invalidarPagina(personal: string) {
  const supabase = await criarClienteServidor();
  const { data } = await supabase.from("personais").select("slug").eq("id", personal).maybeSingle();
  if (data?.slug) revalidateTag(tagPerfil(data.slug), { expire: 0 });
}

const esquemaId = z.string().uuid("Personal inválido.");
const esquemaMotivo = z.object({
  personal: esquemaId,
  motivo: z.string().trim().min(1, "Escreva o motivo.").max(500, "O motivo pode ter até 500 letras."),
});

/** Chama a RPC do admin e limpa a página pública e a lista (o banco confere eh_admin de novo). */
async function decidir(personal: string, rpc: string, args: Record<string, unknown>): Promise<Resultado> {
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc(rpc, { p_personal: personal, ...args });
  if (error) return { erro: mensagemDeErro(error) };
  await invalidarPagina(personal);
  revalidatePath("/admin", "layout"); // resumo, lista, ficha e o número do menu
  return { ok: true };
}

/** Em análise -> ativo e a página vai ao ar. */
export async function aprovarCadastro(personal: string): Promise<Resultado> {
  await exigirAdmin();
  const r = esquemaId.safeParse(personal);
  if (!r.success) return { erro: "Personal inválido." };
  return decidir(r.data, "aprovar_cadastro", {});
}

/** Em análise -> desativado, com motivo que o personal vê. */
export async function desaprovarCadastro(personal: string, motivo: string): Promise<Resultado> {
  await exigirAdmin();
  const r = esquemaMotivo.safeParse({ personal, motivo });
  if (!r.success) return { erro: r.error.issues[0].message };
  return decidir(r.data.personal, "desaprovar_cadastro", { p_motivo: r.data.motivo });
}

/** Ativo -> desativado (tira do ar), com motivo que o personal vê. Substitui o antigo "despublicar". */
export async function desativarCadastro(personal: string, motivo: string): Promise<Resultado> {
  await exigirAdmin();
  const r = esquemaMotivo.safeParse({ personal, motivo });
  if (!r.success) return { erro: r.error.issues[0].message };
  return decidir(r.data.personal, "desativar_cadastro", { p_motivo: r.data.motivo });
}

/** Desativado -> ativo (a página volta se estava publicada). */
export async function reativarCadastro(personal: string): Promise<Resultado> {
  await exigirAdmin();
  const r = esquemaId.safeParse(personal);
  if (!r.success) return { erro: "Personal inválido." };
  return decidir(r.data, "reativar_cadastro", {});
}

/**
 * Reativar conta encerrada: tira o banimento do login (Admin API) e devolve o cadastro à
 * situação de antes do encerramento (RPC reativar_conta, que confere eh_admin e limpa encerrada_em e a
 * guarda). Se a RPC falhar, o banimento volta.
 */
export async function reativarConta(personal: string): Promise<Resultado> {
  await exigirAdmin();
  const r = esquemaId.safeParse(personal);
  if (!r.success) return { erro: "Personal inválido." };
  const supabase = await criarClienteServidor();
  // Confere antes de mexer no login: só conta encerrada (a RPC confere de novo, com trava).
  const { data: guarda, error: eGuarda } = await supabase.rpc("admin_guarda_conta", { p_conta: r.data });
  if (eGuarda) return { erro: mensagemDeErro(eGuarda) };
  if (!guarda) return { erro: mensagemDeErro("CONTA_NAO_ENCONTRADA") };
  if (!(guarda as { encerrada_em: string | null }).encerrada_em) return { erro: mensagemDeErro("CONTA_NAO_ENCERRADA") };

  const admin = criarClienteAdmin();
  const { error: eDesbanir } = await admin.auth.admin.updateUserById(r.data, { ban_duration: SEM_BANIMENTO });
  if (eDesbanir) return { erro: "Não conseguimos liberar o login agora. Tente de novo em instantes." };

  const { error } = await supabase.rpc("reativar_conta", { p_conta: r.data });
  if (error) {
    const { error: eBanir } = await admin.auth.admin.updateUserById(r.data, { ban_duration: DURACAO_BANIMENTO });
    if (eBanir) console.error(`reativarConta: falha ao banir de novo a conta ${r.data} depois de erro na reativação`);
    return { erro: mensagemDeErro(error) };
  }
  await invalidarPagina(r.data);
  revalidatePath("/admin", "layout");
  return { ok: true };
}

/**
 * Desligar a verificação em duas etapas de uma conta. A RPC
 * confere eh_admin, apaga os aparelhos confiáveis e os códigos e grava no histórico da ficha, com o motivo.
 */
export async function desligarSegundoFatorConta(personal: string, motivo: string): Promise<Resultado> {
  await exigirAdmin();
  const r = esquemaMotivo.safeParse({ personal, motivo });
  if (!r.success) return { erro: r.error.issues[0].message };
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("admin_desligar_segundo_fator", { p_conta: r.data.personal, p_motivo: r.data.motivo });
  if (error) return { erro: mensagemDeErro(error) };
  revalidatePath("/admin", "layout");
  return { ok: true };
}

const esquemaPlano = z.object({
  id: z.string().regex(/^[a-z0-9_]{1,30}$/, "Plano inválido."),
  limite: z.number({ message: "Informe o limite." }).int("O limite deve ser um número inteiro.").min(1, "O limite deve ser de pelo menos 1.").max(100000, "Limite alto demais."),
  preco: z.number({ message: "Informe o preço." }).min(0, "O preço não pode ser negativo.").max(100000, "Preço alto demais."),
  ativo: z.boolean(),
});

export async function salvarPlano(id: string, limite: number, preco: number, ativo: boolean): Promise<Resultado> {
  await exigirAdmin();
  const r = esquemaPlano.safeParse({ id, limite, preco, ativo });
  if (!r.success) return { erro: r.error.issues[0].message };
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("admin_salvar_plano", {
    p_id: r.data.id, p_limite: r.data.limite, p_preco: r.data.preco, p_ativo: r.data.ativo,
  });
  if (error) return { erro: mensagemDeErro(error) };
  revalidatePath("/admin/planos");
  revalidatePath("/painel/plano");
  return { ok: true };
}


const esquemaSimular = z.string().regex(/^(cobranca:[A-Za-z0-9_-]{1,64}|mensalidade:[0-9a-f-]{36})$/, "Escolha uma cobrança.");

/**
 * Só em desenvolvimento (DEV_FERRAMENTAS=1; senão 404): monta um PAYMENT_CONFIRMED falso e o processa
 * como o webhook real, com as mesmas dependências. Chamadas ao Asaas dentro dele são "melhor esforço":
 * contra um id falso elas falham, e isso não pode derrubar a simulação.
 * `alvo`: `cobranca:<id>` (uma cobrança aberta) ou `mensalidade:<personal>` (nova mensalidade da assinatura).
 */
export async function simularPagamento(alvo: string): Promise<Resultado> {
  if (!ferramentasDevLigadas()) notFound();
  await exigirAdmin();
  const r = esquemaSimular.safeParse(alvo);
  if (!r.success) return { erro: r.error.issues[0].message };

  const supabase = await criarClienteServidor();
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const [tipoAlvo, chave] = r.data.split(":", 2) as ["cobranca" | "mensalidade", string];

  let evento: EventoAsaas;
  if (tipoAlvo === "cobranca") {
    const { data: c } = await supabase
      .from("cobrancas")
      .select("id, personal_id, tipo, plano_id, valor, vencimento, status")
      .eq("id", chave)
      .maybeSingle();
    if (!c) return { erro: "Não encontramos esta cobrança." };
    if (c.status !== "PENDENTE" && c.status !== "VENCIDA") return { erro: "Esta cobrança não está em aberto." };
    const { data: a } = await supabase.from("assinaturas").select("asaas_subscription_id").eq("personal_id", c.personal_id).maybeSingle();
    evento = {
      id: `sim_evt_${randomUUID()}`,
      event: "PAYMENT_CONFIRMED",
      payment: {
        id: c.id as string, subscription: (a?.asaas_subscription_id as string | null) ?? null,
        externalReference: `${c.tipo}:${c.personal_id}:${c.plano_id}`,
        value: Number(c.valor), dueDate: c.vencimento as string, paymentDate: hoje, clientPaymentDate: hoje, status: "CONFIRMED",
      },
    };
  } else {
    const { data: a } = await supabase
      .from("assinaturas")
      .select("personal_id, plano_id, preco_contratado, valido_ate, asaas_subscription_id")
      .eq("personal_id", chave)
      .maybeSingle();
    if (!a) return { erro: "Este personal não tem assinatura." };
    const venc = (a.valido_ate as string | null) && (a.valido_ate as string) >= hoje ? (a.valido_ate as string) : hoje;
    evento = {
      id: `sim_evt_${randomUUID()}`,
      event: "PAYMENT_CONFIRMED",
      payment: {
        id: `sim_pay_${randomUUID()}`, subscription: (a.asaas_subscription_id as string | null) ?? null,
        externalReference: `assinatura:${a.personal_id}:${a.plano_id}`,
        value: Number(a.preco_contratado), dueDate: venc, paymentDate: hoje, clientPaymentDate: hoje, status: "CONFIRMED",
      },
    };
  }

  // Chamadas ao Asaas: melhor esforço (um id falso não existe lá).
  let asaasFalhou = false;
  const real = depsReais();
  const tolerante = <A extends unknown[]>(f: (...a: A) => Promise<void>) => async (...a: A) => {
    try {
      await f(...a);
    } catch {
      asaasFalhou = true;
    }
  };
  const deps: DepsWebhook = {
    ...real,
    atualizarValorAssinatura: tolerante(real.atualizarValorAssinatura),
    cancelarCobrancaAsaas: tolerante(real.cancelarCobrancaAsaas),
    cancelarAssinaturaAsaas: tolerante(real.cancelarAssinaturaAsaas),
  };
  try {
    await processarEventoAsaas(evento, deps);
  } catch {
    return { erro: "A simulação não conseguiu atualizar a assinatura. Confira os dados e tente de novo." };
  }
  revalidatePath("/admin/assinaturas");
  revalidatePath("/admin");
  return {
    ok: true,
    aviso: asaasFalhou ? "Pagamento simulado. O Asaas não foi atualizado (id de teste), o que é esperado na simulação." : undefined,
  };
}

const esquemaResolver = z.object({
  id: z.number().int().positive("Pendência inválida."),
  nota: z.string().trim().min(3, "Escreva o que foi feito (pelo menos 3 letras).").max(300, "A nota pode ter até 300 letras."),
});

/**
 * "Marcar como resolvida" (revisão final, m1): o admin fecha uma pendência no Asaas que a rotina não
 * consegue resolver (ex.: já feita pelo painel do Asaas). O banco confere eh_admin e guarda quem, quando
 * e a nota (admin_resolver_pendencia_asaas, 0056).
 */
export async function resolverPendenciaAsaas(id: number, nota: string): Promise<Resultado> {
  await exigirAdmin();
  const r = esquemaResolver.safeParse({ id, nota });
  if (!r.success) return { erro: r.error.issues[0].message };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("admin_resolver_pendencia_asaas", { p_id: r.data.id, p_nota: r.data.nota });
  if (error) return { erro: mensagemDeErro(error) };
  revalidatePath("/admin/assinaturas");
  return data === true ? { ok: true } : { ok: true, aviso: "Esta pendência já estava resolvida." };
}
