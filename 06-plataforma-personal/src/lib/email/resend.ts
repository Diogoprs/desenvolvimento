// Envio de e-mail pelo Resend (API HTTP, sem SDK). A chave fica só no servidor (RESEND_API_KEY).
import type { MensagemEmail } from "./tipos";

export const URL_RESEND = "https://api.resend.com/emails";

export async function enviarEmailResend(
  msg: MensagemEmail,
  cfg: { chave: string; remetente: string; fetch?: typeof fetch },
): Promise<void> {
  const f = cfg.fetch ?? fetch;
  const resposta = await f(URL_RESEND, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.chave}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: cfg.remetente, to: [msg.para], subject: msg.assunto, text: msg.texto, html: msg.html }),
    signal: AbortSignal.timeout(10_000),
  });
  // Só o status na mensagem: nunca a chave nem o corpo da resposta.
  if (!resposta.ok) throw new Error(`Resend respondeu ${resposta.status}`);
}
