// Documentos legais da plataforma: uma lista só, usada pelas páginas, pelo rodapé,
// pelo cadastro e pela checagem de novo aceite no painel.
//
// Para publicar uma versão nova de um documento:
// 1. aqui, suba `versao`, troque `vigenteDesde` (a data da publicação, nunca no futuro) e escreva em
//    `resumoMudanca` o que mudou;
// 2. OBRIGATÓRIO: crie uma migração nova que atualize a tabela `documentos_vigentes` com a mesma versão e
//    a mesma data (ex.: update public.documentos_vigentes set versao = 2, vigente_desde = 'AAAA-MM-DD'
//    where documento = 'termos'). O banco só grava o aceite da versão que está lá: sem a migração, o
//    aceite da versão nova é recusado (ACEITE_INVALIDO). O teste tests/db/aceites.test.ts compara esta lista
//    com a tabela e falha se divergirem;
// 3. aplique a migração e publique o código juntos (entre um e outro, aceites e cadastros com a versão que
//    não é a do banco são recusados).
// Se o documento for obrigatório, quem já tem conta vê a tela /painel/aceitar-termos no próximo acesso ao
// painel e só volta a usar o painel depois de aceitar.

export type IdDocumento = "termos" | "privacidade" | "seguranca" | "servicos-externos" | "cookies";

export type Documento = {
  id: IdDocumento;
  titulo: string;
  /** Texto curto do link no rodapé. */
  rotulo: string;
  caminho: `/${IdDocumento}`;
  versao: number;
  /** AAAA-MM-DD */
  vigenteDesde: string;
  /** Obrigatório = precisa de aceite no cadastro e de novo aceite quando a versão muda. */
  obrigatorio: boolean;
  /** Mostrado na tela de novo aceite. */
  resumoMudanca: string;
};

/** O que o cadastro e a tela de aceite mandam ao banco. */
export type Aceite = { documento: string; versao: number };
/** Linha lida da tabela aceites. */
export type AceiteGravado = Aceite & { aceito_em?: string | null };

/** Tela de novo aceite no painel. */
export const CAMINHO_ACEITAR = "/painel/aceitar-termos";

export const DOCUMENTOS: readonly Documento[] = [
  {
    id: "termos", titulo: "Termos de Uso", rotulo: "Termos de Uso", caminho: "/termos",
    versao: 1, vigenteDesde: "2026-12-12", obrigatorio: true,
    resumoMudanca: "Primeira versão dos Termos de Uso.",
  },
  {
    id: "privacidade", titulo: "Política de Privacidade", rotulo: "Privacidade", caminho: "/privacidade",
    versao: 1, vigenteDesde: "2026-12-12", obrigatorio: true,
    resumoMudanca: "Primeira versão da Política de Privacidade.",
  },
  {
    id: "seguranca", titulo: "Política de Segurança e Resposta a Incidentes", rotulo: "Segurança", caminho: "/seguranca",
    versao: 1, vigenteDesde: "2026-12-12", obrigatorio: false,
    resumoMudanca: "Primeira versão da Política de Segurança.",
  },
  {
    id: "servicos-externos", titulo: "Serviços Externos (suboperadores)", rotulo: "Serviços externos", caminho: "/servicos-externos",
    versao: 1, vigenteDesde: "2026-12-12", obrigatorio: false,
    resumoMudanca: "Primeira versão da lista de serviços externos.",
  },
  {
    id: "cookies", titulo: "Política de Cookies", rotulo: "Cookies", caminho: "/cookies",
    versao: 1, vigenteDesde: "2026-12-12", obrigatorio: false,
    resumoMudanca: "Primeira versão da Política de Cookies.",
  },
];

export function documentoPorId(id: IdDocumento): Documento {
  const d = DOCUMENTOS.find((x) => x.id === id);
  if (!d) throw new Error(`Documento desconhecido: ${id}`);
  return d;
}

/** Aceites dos documentos obrigatórios na versão vigente (o que o cadastro e a tela de aceite gravam). */
export function aceitesAtuais(docs: readonly Documento[] = DOCUMENTOS): Aceite[] {
  return docs.filter((d) => d.obrigatorio).map((d) => ({ documento: d.id, versao: d.versao }));
}

/** Início da vigência: 0h de Brasília do dia `vigenteDesde`. */
export function inicioVigencia(d: Documento): number {
  return Date.parse(`${d.vigenteDesde}T00:00:00-03:00`);
}

/**
 * O aceite vale pela versão vigente do documento: mesma versão e, a partir da v2, feito depois do início
 * da vigência (um aceite com data anterior seria um "pré-aceite" de um texto que ainda não existia; o banco
 * já recusa isso desde a 0037, e esta checagem é a defesa extra). A v1 vale sem olhar a data: as contas
 * antigas receberam o aceite da v1 com a data do cadastro (decisão da Task 16d).
 */
function aceiteVale(a: AceiteGravado, d: Documento): boolean {
  if (a.documento !== d.id || a.versao !== d.versao) return false;
  if (d.versao === 1) return true;
  const em = typeof a.aceito_em === "string" ? Date.parse(a.aceito_em) : NaN;
  return Number.isFinite(em) && em >= inicioVigencia(d);
}

/** Obrigatórios cuja versão vigente a pessoa ainda não aceitou. */
export function documentosPendentes(aceites: readonly AceiteGravado[], docs: readonly Documento[] = DOCUMENTOS): Documento[] {
  return docs.filter((d) => d.obrigatorio && !aceites.some((a) => aceiteVale(a, d)));
}

/**
 * Versões aceitas no formulário de cadastro (guardadas no user_metadata até a confirmação do e-mail; o
 * metadata é controlado pelo cliente). Só devolve a lista se ela trouxer exatamente as versões vigentes
 * de todos os obrigatórios. Em qualquer outro caso (valor ausente ou inválido, versão antiga porque o
 * documento mudou antes da confirmação, versão futura), devolve null: a conta é criada sem aceite e a tela
 * de novo aceite aparece no primeiro acesso ao painel.
 */
export function aceitesDoCadastro(valor: unknown, docs: readonly Documento[] = DOCUMENTOS): Aceite[] | null {
  const atuais = aceitesAtuais(docs);
  if (!Array.isArray(valor) || valor.length !== atuais.length) return null;
  for (const item of valor) {
    if (!item || typeof item !== "object") return null;
    const { documento, versao } = item as Record<string, unknown>;
    if (!atuais.some((a) => a.documento === documento && a.versao === versao)) return null;
  }
  if (!atuais.every((a) => valor.some((v: Record<string, unknown>) => v?.documento === a.documento))) return null;
  return atuais;
}

/** "2026-12-12" -> "12/12/2026" */
export function formatarVigencia(data: string): string {
  const [a, m, d] = data.split("-");
  return `${d}/${m}/${a}`;
}
