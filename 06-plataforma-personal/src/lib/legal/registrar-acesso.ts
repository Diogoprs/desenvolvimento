import "server-only";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { ipDaRequisicao, userAgentDaRequisicao, type EventoAcesso } from "./acesso";

/**
 * Grava um registro de acesso (conta, evento, IP, navegador, data e hora) na tabela registros_acesso,
 * guardada por 6 meses (Marco Civil da Internet, art. 15; Política de Privacidade, itens 3 e 5).
 * O navegador não tem acesso à tabela: a gravação é feita aqui, no servidor, com a service_role.
 * Chamada na entrada com senha, no /auth/callback (link do e-mail e Google), na saída e na
 * troca de senha. Uma falha aqui não impede a ação da pessoa: fica no log do servidor.
 */
export async function registrarAcesso(contaId: string, evento: EventoAcesso, cabecalhos: Headers): Promise<void> {
  try {
    const { error } = await criarClienteAdmin().from("registros_acesso").insert({
      conta_id: contaId,
      evento,
      ip: ipDaRequisicao(cabecalhos),
      user_agent: userAgentDaRequisicao(cabecalhos),
    });
    if (error) console.error("registrarAcesso: falha ao gravar", evento, error.message);
  } catch (e) {
    console.error("registrarAcesso: falha ao gravar", evento, e instanceof Error ? e.message : e);
  }
}
