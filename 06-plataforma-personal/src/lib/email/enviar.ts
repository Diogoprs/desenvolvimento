import "server-only";
import { enviarEmailResend } from "./resend";
import type { MensagemEmail } from "./tipos";

/**
 * Envia um e-mail transacional. Com RESEND_API_KEY e EMAIL_REMETENTE, pelo Resend. Sem a chave, fora de
 * produção, só registra no log do servidor (o desenvolvimento funciona sem conta no Resend). Sem a chave
 * em produção, falha: nada é registrado no log (o e-mail pode ter um código).
 */
export async function enviarEmail(msg: MensagemEmail): Promise<void> {
  const chave = process.env.RESEND_API_KEY;
  const remetente = process.env.EMAIL_REMETENTE;
  if (chave && remetente) return enviarEmailResend(msg, { chave, remetente });
  if (process.env.NODE_ENV === "production") throw new Error("EMAIL_NAO_CONFIGURADO");
  console.info(`[e-mail de teste, sem RESEND_API_KEY] para ${msg.para}\nAssunto: ${msg.assunto}\n${msg.texto}`);
}
