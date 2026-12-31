"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { mensagemDeErro } from "@/lib/erros";
import { gravarPerfil } from "@/lib/perfil/gravar";
import { ATENDIMENTOS, errosPorCampo, esquemaPerfil, mensagemDeSlug } from "@/lib/perfil/validacao";
import { tagPerfil } from "@/lib/publico/carregar";
import { usuarioVerificado } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";
import { normalizarSlug, validarSlug } from "@/lib/validacao/slug";

export type EstadoPerfil = { erro?: string; campos?: Record<string, string>; ok?: boolean };

export type EstadoSlug = { estado: "disponivel" | "em_uso" | "invalido"; mensagem?: string };

/** Confere se o link está livre. Chamada pelo campo enquanto a pessoa digita. */
export async function verificarSlug(slug: string): Promise<EstadoSlug> {
  const normalizado = normalizarSlug(String(slug ?? ""));
  const mensagem = mensagemDeSlug(validarSlug(normalizado));
  if (mensagem) return { estado: "invalido", mensagem };
  const supabase = await criarClienteServidor();
  if (!(await usuarioVerificado(supabase))) return { estado: "invalido", mensagem: "Sua sessão expirou. Entre de novo." };
  const { data, error } = await supabase.rpc("slug_disponivel", { p_slug: normalizado });
  if (error) return { estado: "invalido", mensagem: "Não deu para verificar o link agora. Tente de novo." };
  return { estado: data === true ? "disponivel" : "em_uso" };
}

export async function salvarPerfil(_anterior: EstadoPerfil, f: FormData): Promise<EstadoPerfil> {
  const texto = (n: string) => String(f.get(n) ?? "");
  const r = esquemaPerfil.safeParse({
    nome: texto("nome"), foto_url: texto("foto_url"), whatsapp: texto("whatsapp"), cep: texto("cep"),
    cidade: texto("cidade"), uf: texto("uf"), bairro: texto("bairro"), lat: texto("lat"), lng: texto("lng"),
    slug: texto("slug"), instagram: texto("instagram"),
    especialidades: f.getAll("especialidades").map(String),
    sobre: texto("sobre"), como_treino: texto("como_treino"),
    atendimento: f.getAll("atendimento").map(String).filter((a) => (ATENDIMENTOS as readonly string[]).includes(a)),
    regiao: texto("regiao"), preco_aula: texto("preco_aula"), preco_a_partir: f.get("preco_a_partir") === "on",
    duracao_padrao_min: texto("duracao_padrao_min") || "60",
    cancelamento_horas: texto("cancelamento_horas") || "12",
  });
  if (!r.success) return { campos: errosPorCampo(r.error.issues), erro: "Confira os campos destacados." };

  const supabase = await criarClienteServidor();
  const data = { user: await usuarioVerificado(supabase) };
  if (!data.user) return { erro: "Sua sessão expirou. Entre de novo." };

  const erro = await gravarPerfil(supabase, data.user.id, r.data);
  if (erro) return { erro: erro.startsWith("Esse link") ? erro : mensagemDeErro(erro), campos: erro.startsWith("Esse link") ? { slug: erro } : undefined };

  await atualizarPaginaPublica(supabase);
  revalidatePath("/painel/perfil");
  return { ok: true };
}

export type EstadoPublicacao = { erro?: string };

// A página pública guarda o perfil por 60 s: publicar/tirar do ar tem de valer na hora.
async function atualizarPaginaPublica(supabase: Awaited<ReturnType<typeof criarClienteServidor>>) {
  const { data } = await supabase.auth.getUser();
  if (!data.user) return;
  const { data: p } = await supabase.from("personais").select("slug").eq("id", data.user.id).maybeSingle();
  if (p?.slug) revalidateTag(tagPerfil(p.slug), { expire: 0 });
}

// As três ações mudam a situação da página: limpam o cache público e as telas que mostram a etiqueta.
async function mudarPublicacao(
  rpc: "publicar_perfil" | "despublicar_perfil" | "enviar_para_analise",
): Promise<EstadoPublicacao> {
  const supabase = await criarClienteServidor();
  // Verificação em duas etapas: a ação pode ser chamada de qualquer rota, então confere aqui.
  if (!(await usuarioVerificado(supabase))) return { erro: "Sua sessão expirou. Entre de novo." };
  const { error } = await supabase.rpc(rpc);
  if (error) return { erro: mensagemDeErro(error) };
  await atualizarPaginaPublica(supabase);
  revalidatePath("/painel/perfil");
  revalidatePath("/painel");
  return {};
}

export async function publicarPerfil(): Promise<EstadoPublicacao> {
  return mudarPublicacao("publicar_perfil");
}

export async function despublicarPerfil(): Promise<EstadoPublicacao> {
  return mudarPublicacao("despublicar_perfil");
}

/** Pedido de publicação ao administrador (perfil incompleto ou cadastro desativado). */
export async function enviarParaAnalise(): Promise<EstadoPublicacao> {
  return mudarPublicacao("enviar_para_analise");
}
