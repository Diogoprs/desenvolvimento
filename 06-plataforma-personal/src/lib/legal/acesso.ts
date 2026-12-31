// Registros de acesso à aplicação (Marco Civil da Internet, art. 15): leitura do IP e do navegador
// a partir dos cabeçalhos da requisição. Sem dependência de servidor, para poder testar.
import { isIP } from "node:net";

export type EventoAcesso = "login" | "logout" | "troca_senha";

const MAX_USER_AGENT = 500;

function limparIp(valor: string | null | undefined): string | null {
  let ip = (valor ?? "").trim();
  if (!ip) return null;
  // IPv4 com porta (203.0.113.7:51234).
  const comPorta = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(ip);
  if (comPorta) ip = comPorta[1];
  return isIP(ip) ? ip : null;
}

/** IP de quem fez a requisição: primeiro endereço do x-forwarded-for; senão, x-real-ip. Inválido vira null. */
export function ipDaRequisicao(cabecalhos: Headers): string | null {
  const encaminhado = (cabecalhos.get("x-forwarded-for") ?? "").split(",")[0];
  return limparIp(encaminhado) ?? limparIp(cabecalhos.get("x-real-ip"));
}

/** Navegador (user agent), cortado em 500 caracteres. */
export function userAgentDaRequisicao(cabecalhos: Headers): string | null {
  const ua = (cabecalhos.get("user-agent") ?? "").trim();
  return ua ? ua.slice(0, MAX_USER_AGENT) : null;
}
