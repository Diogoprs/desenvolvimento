"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { mensagemDeErro } from "@/lib/erros";
import { gravarPerfil } from "@/lib/perfil/gravar";
import { errosPorCampo, esquemaBasico, MSG_PERFIL } from "@/lib/perfil/validacao";
import { usuarioVerificado } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";

export type EstadoBoasVindas = { erro?: string; campos?: Record<string, string> };

export async function concluirBoasVindas(_anterior: EstadoBoasVindas, f: FormData): Promise<EstadoBoasVindas> {
  const texto = (n: string) => String(f.get(n) ?? "");
  const r = esquemaBasico.safeParse({
    nome: texto("nome"), foto_url: texto("foto_url"), whatsapp: texto("whatsapp"), cep: texto("cep"),
    cidade: texto("cidade"), uf: texto("uf"), bairro: texto("bairro"), lat: texto("lat"), lng: texto("lng"),
    slug: texto("slug"),
  });
  if (!r.success) return { campos: errosPorCampo(r.error.issues), erro: "Volte e confira os campos destacados." };

  const supabase = await criarClienteServidor();
  const data = { user: await usuarioVerificado(supabase) };
  if (!data.user) return { erro: "Sua sessão expirou. Entre de novo." };

  const erro = await gravarPerfil(supabase, data.user.id, r.data);
  if (erro === MSG_PERFIL.slugEmUso) return { erro, campos: { slug: erro } };
  if (erro) return { erro: mensagemDeErro(erro) };

  revalidatePath("/painel/perfil");
  redirect("/painel/perfil");
}
