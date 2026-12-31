// Escolha do aviso de cookies. A escolha fica num cookie necessário, `cookies_escolha`.
// Hoje a plataforma só usa cookies necessários (sessão de login do Supabase e esta escolha).
// Qualquer cookie ou script não essencial que entrar no futuro (ex.: métricas) só pode ser ligado
// quando podeUsarCookiesNaoEssenciais() for verdadeiro.

export const COOKIE_ESCOLHA = "cookies_escolha";
export type EscolhaCookies = "aceitos" | "necessarios";
/** Validade da escolha: 1 ano (em segundos). */
export const VALIDADE_ESCOLHA_S = 365 * 24 * 60 * 60;

export function lerEscolhaCookies(cabecalho: string): EscolhaCookies | null {
  for (const parte of cabecalho.split(";")) {
    const [nome, ...resto] = parte.trim().split("=");
    if (nome === COOKIE_ESCOLHA) {
      const valor = resto.join("=");
      return valor === "aceitos" || valor === "necessarios" ? valor : null;
    }
  }
  return null;
}

/**
 * Verdadeiro só se a pessoa clicou em "Aceitar". No navegador, sem argumento, lê document.cookie;
 * no servidor, passe o cabeçalho Cookie.
 */
export function podeUsarCookiesNaoEssenciais(cabecalho?: string): boolean {
  const fonte = cabecalho ?? (typeof document === "undefined" ? "" : document.cookie);
  return lerEscolhaCookies(fonte) === "aceitos";
}
