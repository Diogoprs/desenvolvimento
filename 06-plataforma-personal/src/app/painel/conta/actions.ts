"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { cancelarMensalidadesAbertas } from "@/lib/asaas/cobrancas-abertas";
import { registrarPendenciaAsaas } from "@/lib/asaas/pendencias-servidor";
import { cancelarAssinaturaOuSimular, cancelarCobrancaOuSimular } from "@/lib/asaas/simulado";
import { DURACAO_BANIMENTO, encerrarContaNucleo, PALAVRA_ENCERRAR } from "@/lib/conta/encerrar";
import { CAMPO_SENHA_ATUAL } from "@/lib/conta/reautenticar";
import { reautenticar } from "@/lib/conta/reautenticar-servidor";
import { gravarNovaSenha } from "@/lib/conta/senha";
import { mensagemDeErro } from "@/lib/erros";
import { registrarAcesso } from "@/lib/legal/registrar-acesso";
import { tagPerfil } from "@/lib/publico/carregar";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { usuarioVerificado } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";
import { MSG } from "@/lib/validacao/cadastro";

export type EstadoConta = { ok?: string; erro?: string; campos?: Record<string, string> };

const ERRO_SESSAO = "Sua sessão expirou. Entre de novo.";
const esquemaNome = z.string().trim().min(1, MSG.nome).max(120, "Use no máximo 120 letras.");

async function sessao() {
  const supabase = await criarClienteServidor();
  const usuario = await usuarioVerificado(supabase);
  return { supabase, usuario, uid: usuario?.id ?? null };
}

const senhaAtual = (dados: FormData) => String(dados.get(CAMPO_SENHA_ATUAL) ?? "");

export async function salvarNome(_anterior: EstadoConta, dados: FormData): Promise<EstadoConta> {
  const r = esquemaNome.safeParse(String(dados.get("nome") ?? ""));
  if (!r.success) return { campos: { nome: r.error.issues[0]?.message ?? MSG.nome } };
  const { supabase, uid } = await sessao();
  if (!uid) return { erro: ERRO_SESSAO };
  const { error } = await supabase.from("contas").update({ nome: r.data }).eq("id", uid);
  if (error) return { erro: mensagemDeErro(error) };
  revalidatePath("/painel", "layout");
  return { ok: "Nome salvo." };
}

export async function trocarSenha(_anterior: EstadoConta, dados: FormData): Promise<EstadoConta> {
  // Pede a senha atual (ou, na conta só do Google, uma entrada recente) antes de gravar.
  const r = await gravarNovaSenha(dados, ERRO_SESSAO, {
    reautenticar: (supabase, usuario) => reautenticar(supabase, usuario, senhaAtual(dados)),
  });
  if (!r.ok) return { erro: r.erro, campos: r.campos };
  return { ok: "Senha alterada. As outras sessões abertas foram encerradas." };
}

export async function sair(): Promise<void> {
  const supabase = await criarClienteServidor();
  const { data } = await supabase.auth.getUser();
  if (data.user) await registrarAcesso(data.user.id, "logout", await headers());
  // Só esta sessão ("neste aparelho"); Sair de todos os aparelhos (16g) é que encerra todas.
  await supabase.auth.signOut({ scope: "local" });
  redirect("/entrar");
}

/**
 * Encerrar minha conta: pede ENCERRAR; encerra no banco (nada é apagado; os dados ficam
 * guardados por 5 anos), tira a página do cache, bane o login pela Admin API e cancela a assinatura no
 * Asaas em melhor esforço. Tudo no servidor. Depois limpa a sessão e leva para a tela de entrar.
 */
export async function encerrarConta(_anterior: EstadoConta, dados: FormData): Promise<EstadoConta> {
  if (String(dados.get("confirmacao") ?? "").trim() !== PALAVRA_ENCERRAR) {
    return { campos: { confirmacao: `Digite ${PALAVRA_ENCERRAR} para confirmar.` } };
  }
  const { supabase, usuario, uid } = await sessao();
  if (!usuario || !uid) return { erro: ERRO_SESSAO };
  // Nova prova de identidade: senha atual, ou entrada recente na conta só do Google.
  const prova = await reautenticar(supabase, usuario, senhaAtual(dados));
  if (prova) return prova;
  const admin = criarClienteAdmin();

  try {
    await encerrarContaNucleo({
      uid,
      async lerCobrancaAsaas() {
        const [ass, cob] = await Promise.all([
          admin.from("assinaturas").select("asaas_subscription_id").eq("personal_id", uid).maybeSingle(),
          admin.from("cobrancas").select("id").eq("personal_id", uid).in("tipo", ["troca", "renovacao"]).in("status", ["PENDENTE", "VENCIDA"]),
        ]);
        if (ass.error || cob.error) throw new Error("FALHA_LER");
        return {
          assinatura: (ass.data?.asaas_subscription_id as string | null | undefined) ?? null,
          cobrancasPendentes: (cob.data ?? []).map((c) => c.id as string),
        };
      },
      async encerrarNoBanco() {
        // Só a service_role encerra (0062): a sessão do usuário não chama a RPC sem a prova acima.
        const { data, error } = await admin.rpc("encerrar_conta", { p_uid: uid });
        if (error) throw new Error("FALHA_RPC");
        return { slug: ((data as { slug?: string | null } | null)?.slug ?? null) };
      },
      tirarDoCache: (slug) => revalidateTag(tagPerfil(slug), { expire: 0 }),
      async banirLogin() {
        // ~100 anos: o login fica desligado até o admin reativar a conta (ban_duration "none").
        const { error } = await admin.auth.admin.updateUserById(uid, { ban_duration: DURACAO_BANIMENTO });
        if (error) throw new Error("FALHA_BANIR");
      },
      cancelarAssinatura: (id) => cancelarAssinaturaOuSimular(id),
      async limparAssinatura() {
        const { error } = await admin
          .from("assinaturas")
          .update({ asaas_subscription_id: null, plano_proximo: null, preco_proximo: null, plano_proximo_desde: null, fatura_pendente_url: null, atualizado_em: new Date().toISOString() })
          .eq("personal_id", uid);
        if (error) throw new Error("FALHA_ASSINATURA_LOCAL");
        if (!(await cancelarMensalidadesAbertas(admin, uid))) throw new Error("FALHA_MENSALIDADES");
      },
      async cancelarCobranca(id) {
        await cancelarCobrancaOuSimular(id);
        // A linha fica guardada (5 anos); só deixa de contar como pendente.
        await admin.from("cobrancas").update({ status: "CANCELADA" }).eq("id", id).in("status", ["PENDENTE", "VENCIDA"]);
      },
      registrarPendencia: (p) => registrarPendenciaAsaas(admin, p),
      registrar: (m) => console.error(m),
    });
  } catch (e) {
    if (e instanceof Error && e.message === "FALHA_ENCERRAR") {
      // O motivo exato fica no log; para o admin, a mensagem própria.
      const { data } = await supabase.rpc("eh_admin");
      if (data === true) return { erro: mensagemDeErro("ADMIN_NAO_ENCERRA") };
    }
    return { erro: "Não conseguimos encerrar sua conta agora. Tente de novo em instantes." };
  }

  // O login já está banido: o signOut global pode falhar; o local limpa os cookies desta sessão.
  await supabase.auth.signOut({ scope: "global" }).catch(() => undefined);
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  redirect("/entrar?conta=encerrada");
}

const esquemaPedido = z
  .string()
  .trim()
  .min(1, "Escreva o seu pedido.")
  .max(2000, "Use no máximo 2.000 letras.");

/** Pedido ao encarregado (LGPD art. 18; spec 6.13): entra na fila do admin, com prazo de 15 dias. */
export async function fazerPedidoEncarregado(_anterior: EstadoConta, dados: FormData): Promise<EstadoConta> {
  const r = esquemaPedido.safeParse(String(dados.get("pedido") ?? ""));
  if (!r.success) return { campos: { pedido: r.error.issues[0]?.message ?? "Escreva o seu pedido." } };
  const { supabase, uid } = await sessao();
  if (!uid) return { erro: ERRO_SESSAO };
  const { error } = await supabase.rpc("fazer_pedido_lgpd", { p_texto: r.data });
  if (error) return { erro: mensagemDeErro(error) };
  revalidatePath("/painel/conta");
  return { ok: "Pedido enviado. O encarregado responde em até 15 dias; a resposta aparece aqui." };
}
