// Verificação em duas etapas: regras puras, sem servidor, para poder testar.
import { createHash, randomBytes, randomInt } from "node:crypto";

/** Código de 6 dígitos, válido por 10 minutos, até 5 tentativas, reenvio depois de 60 segundos. */
export const DIGITOS = 6;
export const VALIDADE_CODIGO_MS = 10 * 60_000;
export const MAX_TENTATIVAS = 5;
export const REENVIO_MS = 60_000;
/** Limites ao longo do tempo, por conta (janelas móveis): códigos enviados por hora e códigos errados em 24 h. */
export const MAX_ENVIOS_POR_HORA = 5;
export const MAX_FALHAS_POR_DIA = 15;
export const HORA_MS = 60 * 60_000;
export const DIA_MS = 24 * HORA_MS;
/** "Confiar neste aparelho por 30 dias". */
export const DIAS_CONFIANCA = 30;
export const CONFIANCA_MS = DIAS_CONFIANCA * 86_400_000;
/** Cookie httpOnly com o token do aparelho confiável (o banco guarda só o hash). */
export const COOKIE_APARELHO = "tt_aparelho";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Código aleatório de 6 dígitos (gerador criptográfico). */
export function gerarCodigo(): string {
  return String(randomInt(0, 10 ** DIGITOS)).padStart(DIGITOS, "0");
}

/** Aceita espaços no meio ("123 456"); devolve null se não forem 6 dígitos. */
export function normalizarCodigo(valor: unknown): string | null {
  const limpo = String(valor ?? "").replace(/\s+/g, "");
  return new RegExp(`^\\d{${DIGITOS}}$`).test(limpo) ? limpo : null;
}

const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");

/**
 * Hash do código, ligado à conta. O código vale 10 minutos e uma vez só: o hash basta para que um
 * vazamento do banco não revele códigos ainda válidos sem esforço, e o código nunca é guardado.
 */
export function hashCodigo(conta: string, codigo: string): string {
  return sha256(`codigo:${conta}:${codigo}`);
}

/** Token aleatório (256 bits) do aparelho confiável. */
export function gerarTokenAparelho(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return sha256(`aparelho:${token}`);
}

/**
 * session_id do token de acesso do Supabase Auth. Só decodifica: use com um token que acabou de vir do
 * Auth (resposta do login) ou que já foi conferido (getClaims/getUser na mesma requisição).
 */
export function sessionIdDoToken(token: string): string | null {
  const partes = token.split(".");
  if (partes.length !== 3) return null;
  try {
    const carga = JSON.parse(Buffer.from(partes[1], "base64url").toString("utf8")) as { session_id?: unknown };
    return typeof carga.session_id === "string" && UUID.test(carga.session_id) ? carga.session_id : null;
  } catch {
    return null;
  }
}

/** "maria@exemplo.com" -> "ma***@exemplo.com" (para a tela de verificação). */
export function mascararEmail(email: string): string {
  const [nome, dominio] = email.split("@");
  if (!dominio) return "***";
  return `${nome.slice(0, Math.min(2, nome.length))}***@${dominio}`;
}
