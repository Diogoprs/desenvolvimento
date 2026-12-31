"use server";

import { redirect } from "next/navigation";
import { criarClienteServidor } from "@/lib/supabase/server";
import { mensagemDeErro } from "@/lib/erros";
import { esquemaCompletar } from "@/lib/validacao/cadastro";
import { aceitesAtuais } from "@/lib/legal/documentos";
import { headers } from "next/headers";
import { verificarContaEncerradaNucleo } from "@/lib/conta/consulta-encerrada";
import { ipDaRequisicao } from "@/lib/legal/acesso";
import { criarClienteAdmin } from "@/lib/supabase/admin";

export type EstadoForm = { erro?: string; campos?: Record<string, string> };

/** Conclui o cadastro de quem já tem login mas ainda não tem conta (nome, CPF e aceite). */
export async function completarCadastro(_anterior: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const entrada = {
    nome: String(dados.get("nome") ?? ""),
    cpf: String(dados.get("cpf") ?? ""),
    aceite: dados.get("aceite") === "on",
  };
  const r = esquemaCompletar.safeParse(entrada);
  if (!r.success) {
    const campos: Record<string, string> = {};
    for (const i of r.error.issues) campos[String(i.path[0])] ??= i.message;
    return { campos };
  }

  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("registrar_conta", {
    p_nome: r.data.nome,
    p_cpf: r.data.cpf,
    p_aceite: true,
    p_personal: true,
    // Aceite versionado dos Termos e da Privacidade, na mesma transação da conta (migração 0034).
    p_docs: aceitesAtuais(),
  });
  if (error) return { erro: mensagemDeErro(error) };
  redirect("/painel");
}

/**
 * Antes de criar o login: o e-mail ou o CPF é de uma conta encerrada? Então o cadastro para
 * com uma mensagem genérica (não diz se foi o e-mail ou o CPF) e pede para falar com o suporte. Cada
 * consulta conta no limite por IP e por dado (0057). Falha na consulta não bloqueia o cadastro: o banco
 * recusa o CPF encerrado de novo (registrar_conta).
 */
export async function verificarContaEncerrada(email: string, cpf: string): Promise<{ erro?: string }> {
  const db = criarClienteAdmin();
  return verificarContaEncerradaNucleo(
    { ip: ipDaRequisicao(await headers()), email, cpf },
    {
      segredo: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
      async consumir(chaves) {
        const { data, error } = await db.rpc("consumir_consulta_cadastro", {
          p_chaves: chaves.map((c) => c.chave),
          p_limites: chaves.map((c) => c.limite),
        });
        if (error) throw new Error("FALHA_LIMITE");
        return data === true;
      },
      async encerradaPor(e, c) {
        const { data, error } = await db.rpc("conta_encerrada_por", { p_email: e, p_cpf: c });
        if (error) throw new Error("FALHA_CONSULTA");
        return data === true;
      },
    },
  );
}
