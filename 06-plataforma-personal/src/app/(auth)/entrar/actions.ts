"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { criarClienteServidor } from "@/lib/supabase/server";
import { destinoSeguro } from "@/lib/validacao/cadastro";
import { CAMINHO_ACEITAR, documentosPendentes, type AceiteGravado } from "@/lib/legal/documentos";
import { registrarAcesso } from "@/lib/legal/registrar-acesso";
import { MSG_CONTA_ENCERRADA } from "@/lib/conta/encerrar";
import { verificacaoAposLogin } from "@/lib/segundo-fator/servidor";

export type EstadoEntrada = { erro?: string };

export async function entrar(_anterior: EstadoEntrada, dados: FormData): Promise<EstadoEntrada> {
  const email = String(dados.get("email") ?? "").trim();
  const senha = String(dados.get("senha") ?? "");
  if (!email || !senha) return { erro: "Informe e-mail e senha." };

  const supabase = await criarClienteServidor();
  const { data: entrada, error } = await supabase.auth.signInWithPassword({ email, password: senha });
  if (error) {
    if (error.code === "email_not_confirmed") return { erro: "Confirme seu e-mail antes de entrar." };
    // Conta encerrada: o login fica banido pela Admin API.
    if (error.code === "user_banned") return { erro: MSG_CONTA_ENCERRADA };
    return { erro: "E-mail ou senha incorretos." };
  }

  // O proxy não roda no redirect de uma Server Action, então decidimos o destino aqui.
  const { data } = await supabase.auth.getUser();
  // Registro de acesso (Marco Civil, art. 15).
  if (data.user) await registrarAcesso(data.user.id, "login", await headers());
  const { data: conta } = await supabase
    .from("contas").select("id, encerrada_em, aceites(documento, versao, aceito_em)").eq("id", data.user?.id ?? "").maybeSingle();
  if (!conta) redirect("/completar-cadastro");
  // Segunda barreira, se o banimento falhou: conta encerrada não entra.
  if ((conta as { encerrada_em?: string | null }).encerrada_em) {
    await supabase.auth.signOut({ scope: "local" });
    return { erro: MSG_CONTA_ENCERRADA };
  }
  const destino = destinoSeguro(dados.get("volta"));
  // Verificação em duas etapas, antes do aceite: aparelho confiável segue; senão o código vai
  // por e-mail e a pessoa digita em /verificar (que aplica a trava de aceite depois).
  let verificar: string | null;
  try {
    verificar = await verificacaoAposLogin({
      conta: conta.id as string, email: data.user?.email, accessToken: entrada.session?.access_token, destino,
    });
  } catch {
    // Na dúvida, a tela de verificação decide (o proxy deixa passar quem não precisa do código).
    verificar = `/verificar?volta=${encodeURIComponent(destino)}`;
  }
  if (verificar) redirect(verificar);
  // Mesma trava do proxy (que não roda aqui): versão nova pendente leva à tela de aceite antes do painel.
  // Com a verificação ligada, os aceites lidos acima vieram vazios (a sessão ainda estava pendente e o
  // banco esconde tudo, 0051): lê de novo, agora com a sessão verificada pelo aparelho confiável.
  let aceites = (conta as { aceites?: AceiteGravado[] | null }).aceites;
  if (Array.isArray(aceites) && aceites.length === 0) {
    const { data: lidos } = await supabase.from("aceites").select("documento, versao, aceito_em").eq("conta_id", conta.id as string);
    aceites = (lidos as AceiteGravado[] | null) ?? aceites;
  }
  if (/^\/painel([/?#]|$)/.test(destino) && Array.isArray(aceites) && documentosPendentes(aceites).length > 0) {
    redirect(CAMINHO_ACEITAR);
  }
  redirect(destino);
}
