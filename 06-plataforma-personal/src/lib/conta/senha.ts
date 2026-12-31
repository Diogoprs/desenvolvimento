import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { mensagemDeErro } from "@/lib/erros";
import { usuarioVerificado } from "@/lib/auth";
import { registrarAcesso } from "@/lib/legal/registrar-acesso";
import { encerrarConfianca } from "@/lib/segundo-fator/servidor";
import { criarClienteServidor } from "@/lib/supabase/server";
import { esquemaNovaSenha } from "@/lib/validacao/cadastro";

export type ResultadoSenha = { ok?: true; erro?: string; campos?: Record<string, string> };

/**
 * Grava a nova senha da sessão atual (usada pelo "Criar nova senha" e pela tela Minha conta).
 * Campos do formulário: `senha` e `confirmacao`.
 * `reautenticar` (Minha conta, Task H2): confere a identidade depois de validar a senha nova e antes de
 * gravar; devolve null para seguir ou o erro. O "Criar nova senha" (link do e-mail) não usa.
 */
export async function gravarNovaSenha(
  dados: FormData,
  msgSemSessao: string,
  opc?: { reautenticar?: (supabase: SupabaseClient, usuario: User) => Promise<{ erro?: string; campos?: Record<string, string> } | null> },
): Promise<ResultadoSenha> {
  const r = esquemaNovaSenha.safeParse({
    senha: String(dados.get("senha") ?? ""),
    confirmacao: String(dados.get("confirmacao") ?? ""),
  });
  if (!r.success) {
    const campos: Record<string, string> = {};
    for (const i of r.error.issues) campos[String(i.path[0])] ??= i.message;
    return { campos };
  }

  const supabase = await criarClienteServidor();
  // Com a verificação em duas etapas ligada, só uma sessão verificada troca a senha.
  const data = { user: await usuarioVerificado(supabase) };
  if (!data.user) return { erro: msgSemSessao };
  if (opc?.reautenticar) {
    const prova = await opc.reautenticar(supabase, data.user);
    if (prova) return prova;
  }
  const { error } = await supabase.auth.updateUser({ password: r.data.senha });
  if (error) return { erro: mensagemDeErro(error) };
  await registrarAcesso(data.user.id, "troca_senha", await headers());
  // Quem troca a senha por suspeita de invasão precisa derrubar as outras sessões. O Auth do projeto já
  // faz isso no updateUser (visto no e2e); o pedido explícito garante o mesmo se esse comportamento
  // mudar. Esta sessão continua. A senha já mudou: uma falha aqui só fica registrada.
  const { error: erroSair } = await supabase.auth.signOut({ scope: "others" });
  if (erroSair) console.error("gravarNovaSenha: falha ao encerrar as outras sessões", erroSair.message);
  // Trocar a senha encerra a confiança dos aparelhos: o próximo login pede o código.
  try {
    await encerrarConfianca(data.user.id);
  } catch {
    console.error("gravarNovaSenha: falha ao apagar os aparelhos confiáveis");
  }
  return { ok: true };
}
