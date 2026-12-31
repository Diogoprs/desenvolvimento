// Traduz falhas do pagamento (Asaas, rede, banco) para mensagens amigáveis.
// Nunca mostra o texto cru do Asaas nem do JS, e o log não leva CPF, e-mail nem payload.
import { ErroAsaas } from "@/lib/asaas/cliente";
import { mensagemDeErro } from "@/lib/erros";

export const MSG_PAGAMENTO_FORA_DO_AR =
  "Não foi possível falar com o serviço de pagamento agora. Tente de novo em instantes.";
export const MSG_CPF_RECUSADO =
  "O serviço de pagamento não aceitou o CPF ou CNPJ. Confira os números (ou informe um CNPJ válido) e tente de novo.";
export const MSG_EMAIL_RECUSADO =
  "O serviço de pagamento não aceitou o e-mail da sua conta. Confira o e-mail em Minha conta e tente de novo.";

type Registro = (msg: string, info: Record<string, unknown>) => void;

/** Mensagem para a tela. Códigos do app (ex.: "SEM_ASSINATURA") passam por mensagemDeErro. */
export function mensagemFalhaPagamento(e: unknown, registrar: Registro = (m, i) => console.error(m, i)): string {
  const msg = e instanceof Error ? e.message : "";
  if (/^[A-Z_]+$/.test(msg)) return mensagemDeErro(msg);

  if (e instanceof ErroAsaas) {
    registrar("asaas: chamada recusada", { status: e.status, codigo: e.codigo || null });
    if (e.status === 400) {
      const alvo = `${e.codigo} ${e.descricao}`;
      if (/cpf|cnpj/i.test(alvo)) return MSG_CPF_RECUSADO;
      if (/e-?mail/i.test(alvo)) return MSG_EMAIL_RECUSADO;
    }
    return MSG_PAGAMENTO_FORA_DO_AR;
  }

  registrar("asaas: falha inesperada", { tipo: e instanceof Error ? e.name : typeof e });
  return MSG_PAGAMENTO_FORA_DO_AR;
}
