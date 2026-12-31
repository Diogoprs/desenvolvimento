// Filtros e páginas das listas do painel gerencial. Usados pelas páginas e pelas rotas CSV,
// para a planilha sair com exatamente o que a tela mostra.

export const POR_PAGINA = 50;

type Params = Record<string, string | string[] | undefined>;

/** Situações do cadastro no filtro. "Encerrado": a conta encerrada pelo personal (guarda de 5 anos, spec 6.14). */
export const SITUACOES_CADASTRO = [
  { valor: "em_analise", rotulo: "Em análise" },
  { valor: "ativo", rotulo: "Ativos" },
  { valor: "desativado", rotulo: "Desativados" },
  { valor: "encerrado", rotulo: "Encerrados" },
] as const;

export const SITUACOES_ALUNO = [
  { valor: "ativo", rotulo: "Ativos" },
  { valor: "arquivado", rotulo: "Arquivados" },
] as const;

export type FiltrosPersonais = { q: string; situacao: string; plano: string; cidade: string; pagina: number };
export type FiltrosAlunos = { q: string; personal: string; situacao: string; pagina: number };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Faixa de plano: "mes_gratis" ou o id de um plano (mesmo formato de admin_salvar_plano).
const FAIXA = /^[a-z0-9_]{1,30}$/;

const primeiro = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v) ?? "";
const texto = (v?: string | string[]) => primeiro(v).trim().slice(0, 80);
const pagina = (v?: string | string[]) => {
  const n = Number.parseInt(primeiro(v), 10);
  return Number.isFinite(n) && n >= 1 && n <= 100000 ? n : 1;
};

export function lerFiltrosPersonais(p: Params): FiltrosPersonais {
  const situacao = primeiro(p.situacao);
  const plano = primeiro(p.plano);
  return {
    q: texto(p.q),
    situacao: SITUACOES_CADASTRO.some((s) => s.valor === situacao) ? situacao : "",
    plano: FAIXA.test(plano) ? plano : "",
    cidade: texto(p.cidade),
    pagina: pagina(p.pagina),
  };
}

export function lerFiltrosAlunos(p: Params): FiltrosAlunos {
  const personal = primeiro(p.personal);
  const situacao = primeiro(p.situacao);
  return {
    q: texto(p.q),
    personal: UUID.test(personal) ? personal : "",
    situacao: SITUACOES_ALUNO.some((s) => s.valor === situacao) ? situacao : "",
    pagina: pagina(p.pagina),
  };
}

/** "?a=1&b=2" sem campos vazios e sem pagina=1 (ou "" se nada sobrar). */
export function paraQuery(filtros: Record<string, string | number>, extra: Record<string, string | number> = {}): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...filtros, ...extra })) {
    if (v === "" || (k === "pagina" && Number(v) <= 1)) continue;
    q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

export function totalPaginas(total: number): number {
  return Math.max(1, Math.ceil(total / POR_PAGINA));
}
