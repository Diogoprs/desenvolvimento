"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { mensagemDeErro } from "@/lib/erros";
import { tagPerfil } from "@/lib/publico/carregar";
import { usuarioVerificado } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";
import { crefValido, normalizarCref } from "@/lib/validacao/cref";

export type EstadoCref = { erro?: string; ok?: boolean };

const esquema = z.object({
  numero: z.string().trim().min(1, "Informe o número do CREF."),
  // A UF é opcional (decisão de 2026-12-11): vazia ou uma sigla de 2 letras.
  uf: z.string().trim().regex(/^([A-Za-z]{2})?$/, "Escolha o estado do CREF na lista."),
  caminho: z.string().min(1, "Envie a foto da carteira do CREF."),
});

/** Grava o pedido de conferência. A foto já foi enviada pelo navegador para o bucket cref. */
export async function enviarCref(numero: string, uf: string, caminho: string): Promise<EstadoCref> {
  const r = esquema.safeParse({ numero, uf, caminho });
  if (!r.success) return { erro: r.error.issues[0].message };
  if (!crefValido(r.data.numero, r.data.uf)) return { erro: "Número do CREF inválido. Exemplo: 123456-G." };

  const supabase = await criarClienteServidor();
  const data = { user: await usuarioVerificado(supabase) };
  if (!data.user) return { erro: "Sua sessão expirou. Entre de novo." };

  const { data: antes } = await supabase
    .from("personais").select("slug").eq("id", data.user.id).maybeSingle();

  const { error } = await supabase.rpc("enviar_cref", {
    p_numero: normalizarCref(r.data.numero),
    p_uf: r.data.uf.toUpperCase() || null,
    p_foto_path: r.data.caminho,
  });
  if (error) return { erro: mensagemDeErro(error) };

  // A foto antiga fica no bucket: o dono não apaga nem sobrescreve (evidência imutável).
  // Reenviar tira o selo (verificado -> em análise): a página pública precisa refletir já.
  if (antes?.slug) revalidateTag(tagPerfil(antes.slug), { expire: 0 });
  revalidatePath("/painel/cref");
  revalidatePath("/painel/perfil");
  return { ok: true };
}
