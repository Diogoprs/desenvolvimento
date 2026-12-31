// "Conta encerrada?" antes do cadastro, sem virar oráculo de e-mail ou CPF:
// - a mensagem é a mesma para e-mail e CPF (não diz qual dos dois bateu);
// - cada consulta conta no banco (consultas_cadastro, 0057) por IP e por dado consultado, numa janela de
//   1 hora. As chaves são resumos HMAC (nunca o dado em claro).
//   * IP passou do limite: o cadastro para ("Muitas tentativas…"); isso só atinge o próprio IP.
//   * e-mail ou CPF passou do limite: a consulta não é feita e o cadastro SEGUE (nada é respondido sobre a
//     conta). Parar o cadastro aqui deixaria alguém travar o CPF ou o e-mail de outra pessoa (revisão, I1).
// - qualquer falha deixa o cadastro seguir sem consultar: o banco recusa o CPF encerrado de novo
//   (registrar_conta, CONTA_ENCERRADA).
// Dependências injetáveis para o teste; as reais ficam em src/app/(auth)/cadastro/actions.ts.
import { createHmac } from "node:crypto";

import { MSG_CADASTRO_RECUSADO } from "./encerrar";

export { MSG_CADASTRO_RECUSADO };
export const MSG_MUITAS_CONSULTAS = "Muitas tentativas de cadastro seguidas. Espere uma hora e tente de novo.";

/** Consultas por hora: por IP (qualquer dado) e por e-mail ou CPF (qualquer IP). */
export const LIMITE_CONSULTAS_POR_IP = 30;
export const LIMITE_CONSULTAS_POR_DADO = 10;

export type ChaveConsulta = { chave: string; limite: number };

export type DepsConsultaEncerrada = {
  /** Segredo do servidor para o HMAC das chaves. Vazio: não consulta. */
  segredo: string;
  /** Confere e conta a consulta em todas as chaves (consumir_consulta_cadastro). false = passou do limite. */
  consumir(chaves: ChaveConsulta[]): Promise<boolean>;
  /** O e-mail ou o CPF é de uma conta encerrada (conta_encerrada_por)? */
  encerradaPor(email: string | null, cpf: string | null): Promise<boolean>;
};

const resumo = (segredo: string, tipo: string, valor: string) =>
  `${tipo}:${createHmac("sha256", segredo).update(`${tipo}:${valor}`).digest("hex")}`;

/** Chaves do limite: o IP (se houver) e cada dado informado. */
export function chavesDaConsulta(e: { ip: string | null; email: string | null; cpf: string | null }, segredo: string): ChaveConsulta[] {
  const chaves: ChaveConsulta[] = [];
  if (e.ip) chaves.push({ chave: resumo(segredo, "ip", e.ip), limite: LIMITE_CONSULTAS_POR_IP });
  const email = (e.email ?? "").trim().toLowerCase();
  if (email) chaves.push({ chave: resumo(segredo, "email", email), limite: LIMITE_CONSULTAS_POR_DADO });
  if (e.cpf) chaves.push({ chave: resumo(segredo, "cpf", e.cpf), limite: LIMITE_CONSULTAS_POR_DADO });
  return chaves;
}

export async function verificarContaEncerradaNucleo(
  entrada: { ip: string | null; email: string; cpf: string },
  d: DepsConsultaEncerrada,
): Promise<{ erro?: string }> {
  const email = String(entrada.email ?? "").trim().slice(0, 320);
  const cpf = String(entrada.cpf ?? "").replace(/\D/g, "").slice(0, 11);
  if (!email && !cpf) return {};
  if (!d.segredo) return {};
  const chaves = chavesDaConsulta({ ip: entrada.ip, email: email || null, cpf: cpf || null }, d.segredo);
  const doIp = chaves.filter((c) => c.chave.startsWith("ip:"));
  const dosDados = chaves.filter((c) => !c.chave.startsWith("ip:"));
  try {
    // Duas contagens separadas, para distinguir o limite do IP do limite dos dados.
    if (doIp.length > 0 && !(await d.consumir(doIp))) return { erro: MSG_MUITAS_CONSULTAS };
    if (!(await d.consumir(dosDados))) return {};
  } catch {
    return {};
  }
  try {
    return (await d.encerradaPor(email || null, cpf || null)) ? { erro: MSG_CADASTRO_RECUSADO } : {};
  } catch {
    return {};
  }
}
