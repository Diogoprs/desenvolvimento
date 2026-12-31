"use server";

import { redirect } from "next/navigation";
import { gravarNovaSenha } from "@/lib/conta/senha";
import { CAMINHO_ACEITAR, documentosPendentes, type AceiteGravado } from "@/lib/legal/documentos";
import { criarClienteServidor } from "@/lib/supabase/server";

export type EstadoRedefinir = { erro?: string; campos?: Record<string, string> };

/** Define a nova senha de quem chegou pelo link de recuperação (a sessão vem do /auth/callback). */
export async function redefinirSenha(_anterior: EstadoRedefinir, dados: FormData): Promise<EstadoRedefinir> {
  const r = await gravarNovaSenha(dados, "Este link expirou. Peça um novo em Esqueci minha senha.");
  if (!r.ok) return { erro: r.erro, campos: r.campos };
  // O proxy não roda no redirect de uma Server Action: mesma trava de novo aceite do login.
  const supabase = await criarClienteServidor();
  const { data } = await supabase.auth.getUser();
  const { data: aceites } = await supabase
    .from("aceites").select("documento, versao, aceito_em").eq("conta_id", data.user?.id ?? "");
  if (Array.isArray(aceites) && documentosPendentes(aceites as AceiteGravado[]).length > 0) redirect(CAMINHO_ACEITAR);
  redirect("/painel");
}
