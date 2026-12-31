import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { criarClienteServidor } from "@/lib/supabase/server";

export const CAMINHO_VERIFICAR = "/verificar";

/**
 * Verificação em duas etapas: verdadeiro quando a conta tem a verificação ligada e esta
 * sessão ainda não digitou o código. Na dúvida (erro ao consultar), trata como pendente.
 */
async function verificacaoPendente(supabase: SupabaseClient): Promise<boolean> {
  const { data, error } = await supabase.rpc("verificacao_pendente");
  return !!error || data !== false;
}

/**
 * Garante sessão e conta cadastrada. O proxy só faz uma checagem otimista (e não roda quando
 * um redirect sai de uma Server Action), então as páginas protegidas chamam esta função.
 * Com a verificação em duas etapas ligada e a sessão ainda não verificada, leva para /verificar.
 * Com cache(): o layout do painel e a página chamam na mesma renderização e a consulta vai uma vez só.
 */
export const exigirConta = cache(async (): Promise<{ id: string; email: string | undefined }> => {
  await connection();
  const supabase = await criarClienteServidor();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/entrar");
  const [{ data: conta }, pendente] = await Promise.all([
    supabase.from("contas").select("id").eq("id", data.user.id).maybeSingle(),
    verificacaoPendente(supabase),
  ]);
  if (!conta) redirect("/completar-cadastro");
  if (pendente) redirect(CAMINHO_VERIFICAR);
  return { id: data.user.id, email: data.user.email };
});

/**
 * Para as Server Actions e rotas do painel: o usuário logado, ou null sem sessão. Sessão que ainda
 * precisa do código da verificação em duas etapas vai para /verificar (a ação não roda).
 */
export async function usuarioVerificado(supabase: SupabaseClient): Promise<User | null> {
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  if (await verificacaoPendente(supabase)) redirect(CAMINHO_VERIFICAR);
  return data.user;
}

/** Garante que quem acessa é admin; senão devolve para o painel. Use em toda página/action do /admin. */
export async function exigirAdmin(): Promise<{ id: string }> {
  const conta = await exigirConta();
  const supabase = await criarClienteServidor();
  // eh_admin() também exige a sessão verificada quando o admin tem a verificação ligada (0050).
  const { data } = await supabase.rpc("eh_admin");
  if (data !== true) redirect("/painel");
  return { id: conta.id };
}
