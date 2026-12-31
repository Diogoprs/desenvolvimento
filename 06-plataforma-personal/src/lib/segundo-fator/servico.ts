// Verificação em duas etapas: envio e conferência do código e aparelhos confiáveis.
// Dependências injetáveis (repositório, canal de envio, relógio) para testar sem banco nem e-mail;
// as reais ficam em servidor.ts. O canal é uma interface: e-mail agora, WhatsApp depois.
import { timingSafeEqual } from "node:crypto";
import {
  CONFIANCA_MS, DIA_MS, HORA_MS, MAX_ENVIOS_POR_HORA, MAX_FALHAS_POR_DIA, MAX_TENTATIVAS, REENVIO_MS, VALIDADE_CODIGO_MS,
  gerarCodigo, gerarTokenAparelho, hashCodigo, hashToken, normalizarCodigo,
} from "./regras";

/** 'entrar': depois da senha (ou do Google). 'ligar': confirma o e-mail antes de ligar a verificação. */
export type Finalidade = "entrar" | "ligar";

export type CodigoGuardado = {
  id: string;
  hash: string;
  expiraEm: Date;
  criadoEm: Date;
  tentativas: number;
  usado: boolean;
};

export type AparelhoGuardado = { conta: string; expiraEm: Date };

/** envio: um código enviado; falha: um código errado. Base dos limites por hora e por dia. */
export type TipoEvento = "envio" | "falha";

export type RepoSegundoFator = {
  /** O código mais recente da conta para a finalidade (usado ou não). */
  ultimoCodigo(conta: string, finalidade: Finalidade): Promise<CodigoGuardado | null>;
  /** Apaga os códigos anteriores da conta para a finalidade e grava o novo. */
  gravarCodigo(conta: string, finalidade: Finalidade, hash: string, expiraEm: Date, criadoEm: Date): Promise<void>;
  descartarCodigos(conta: string, finalidade: Finalidade): Promise<void>;
  /** Soma uma tentativa só se ainda estiver em `antes` (compare-and-set). Falso: outra tentativa chegou antes. */
  contarTentativa(id: string, antes: number): Promise<boolean>;
  /** Marca como usado só se ainda não estiver. Falso: já foi usado. */
  marcarUsado(id: string): Promise<boolean>;
  gravarAparelho(conta: string, hash: string, expiraEm: Date): Promise<void>;
  buscarAparelho(hash: string): Promise<AparelhoGuardado | null>;
  apagarAparelhos(conta: string): Promise<void>;
  /** Quantos eventos do tipo a conta teve desde o instante dado (todas as finalidades). */
  contarEventos(conta: string, tipo: TipoEvento, desde: Date): Promise<number>;
  registrarEvento(conta: string, tipo: TipoEvento, em: Date): Promise<void>;
};

/** Canal de envio do código. `destino`: e-mail hoje; telefone quando houver WhatsApp. */
export type CanalCodigo = {
  enviarCodigo(dados: { destino: string; codigo: string; finalidade: Finalidade; conta: string }): Promise<void>;
};

export type ResultadoEnvio =
  | { ok: true }
  | { ok: false; motivo: "aguarde"; segundos: number }
  | { ok: false; motivo: "falha_envio" }
  | { ok: false; motivo: "limite" };

export type ResultadoConferencia =
  | { resultado: "ok" }
  | { resultado: "errado"; restantes: number }
  | { resultado: "expirado" | "bloqueado" | "sem_codigo" | "formato" | "tente_de_novo" | "limite" };

export const MSG_LIMITE = "Muitas tentativas. Tente de novo mais tarde.";

export function mensagemConferencia(r: ResultadoConferencia): string {
  switch (r.resultado) {
    case "ok": return "";
    case "errado":
      return `Código incorreto. ${r.restantes === 1 ? "Resta 1 tentativa." : `Restam ${r.restantes} tentativas.`}`;
    case "expirado": return "Este código expirou. Peça um novo código.";
    case "bloqueado": return "Muitas tentativas com este código. Peça um novo código.";
    case "sem_codigo": return "Não há código válido. Peça um novo código.";
    case "formato": return "Digite os 6 dígitos do código.";
    case "tente_de_novo": return "Não conseguimos conferir agora. Tente de novo.";
    case "limite": return MSG_LIMITE;
  }
}

export function mensagemEnvio(r: ResultadoEnvio): string {
  if (r.ok) return "";
  if (r.motivo === "aguarde") return `Aguarde ${r.segundos} segundos para pedir outro código.`;
  if (r.motivo === "limite") return MSG_LIMITE;
  return "Não conseguimos enviar o código agora. Tente de novo em instantes.";
}

function mesmoHash(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

export function criarServicoSegundoFator(deps: { repo: RepoSegundoFator; canal: CanalCodigo; agora?: () => Date }) {
  const { repo, canal } = deps;
  const agora = deps.agora ?? (() => new Date());

  /** Passou de 15 códigos errados nas últimas 24 h? (Vale para enviar e para conferir.) */
  async function falhasEsgotadas(conta: string, t: Date): Promise<boolean> {
    return (await repo.contarEventos(conta, "falha", new Date(t.getTime() - DIA_MS))) >= MAX_FALHAS_POR_DIA;
  }

  async function enviarCodigo(p: { conta: string; destino: string; finalidade: Finalidade }): Promise<ResultadoEnvio> {
    const t = agora();
    if (await falhasEsgotadas(p.conta, t)) return { ok: false, motivo: "limite" };
    if ((await repo.contarEventos(p.conta, "envio", new Date(t.getTime() - HORA_MS))) >= MAX_ENVIOS_POR_HORA) {
      return { ok: false, motivo: "limite" };
    }
    const ultimo = await repo.ultimoCodigo(p.conta, p.finalidade);
    if (ultimo) {
      const falta = ultimo.criadoEm.getTime() + REENVIO_MS - t.getTime();
      if (falta > 0) return { ok: false, motivo: "aguarde", segundos: Math.ceil(falta / 1000) };
    }
    const codigo = gerarCodigo();
    await repo.gravarCodigo(p.conta, p.finalidade, hashCodigo(p.conta, codigo), new Date(t.getTime() + VALIDADE_CODIGO_MS), t);
    try {
      await canal.enviarCodigo({ destino: p.destino, codigo, finalidade: p.finalidade, conta: p.conta });
    } catch {
      // O código não chegou: descarta para a pessoa poder pedir de novo na hora (sem os 60 s).
      await repo.descartarCodigos(p.conta, p.finalidade);
      return { ok: false, motivo: "falha_envio" };
    }
    await repo.registrarEvento(p.conta, "envio", t);
    return { ok: true };
  }

  async function conferirCodigo(p: { conta: string; finalidade: Finalidade; codigo: unknown }): Promise<ResultadoConferencia> {
    const codigo = normalizarCodigo(p.codigo);
    if (!codigo) return { resultado: "formato" };
    const t = agora();
    if (await falhasEsgotadas(p.conta, t)) return { resultado: "limite" };
    const c = await repo.ultimoCodigo(p.conta, p.finalidade);
    if (!c || c.usado) return { resultado: "sem_codigo" };
    if (t.getTime() >= c.expiraEm.getTime()) return { resultado: "expirado" };
    const antes = c.tentativas;
    if (antes >= MAX_TENTATIVAS) return { resultado: "bloqueado" };
    // Conta a tentativa antes de comparar: duas tentativas ao mesmo tempo não passam do limite.
    if (!(await repo.contarTentativa(c.id, antes))) return { resultado: "tente_de_novo" };
    if (mesmoHash(c.hash, hashCodigo(p.conta, codigo))) {
      return (await repo.marcarUsado(c.id)) ? { resultado: "ok" } : { resultado: "sem_codigo" };
    }
    await repo.registrarEvento(p.conta, "falha", t);
    if (await falhasEsgotadas(p.conta, t)) return { resultado: "limite" };
    const restantes = MAX_TENTATIVAS - (antes + 1);
    return restantes <= 0 ? { resultado: "bloqueado" } : { resultado: "errado", restantes };
  }

  async function confiarAparelho(conta: string): Promise<{ token: string; expiraEm: Date }> {
    const token = gerarTokenAparelho();
    const expiraEm = new Date(agora().getTime() + CONFIANCA_MS);
    await repo.gravarAparelho(conta, hashToken(token), expiraEm);
    return { token, expiraEm };
  }

  async function aparelhoConfiavel(conta: string, token: string | undefined | null): Promise<boolean> {
    if (!token) return false;
    const a = await repo.buscarAparelho(hashToken(token));
    return !!a && a.conta === conta && a.expiraEm.getTime() > agora().getTime();
  }

  return {
    enviarCodigo,
    conferirCodigo,
    confiarAparelho,
    aparelhoConfiavel,
    esquecerAparelhos: (conta: string) => repo.apagarAparelhos(conta),
  };
}

export type ServicoSegundoFator = ReturnType<typeof criarServicoSegundoFator>;
