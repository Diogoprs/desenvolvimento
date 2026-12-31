// Contador de acessos: só totais por dia, página e origem. Não guarda IP, aparelho nem cookie.
const ROBOS = /bot|crawl|spider|slurp|preview|headless|lighthouse|curl|wget|python|monitor/i;
const ORIGENS = [
  ['Google', /(^|\.)google\./],
  ['Bing', /(^|\.)bing\.com$/],
  ['LinkedIn', /(^|\.)(linkedin\.com|lnkd\.in)$/],
  ['Instagram', /(^|\.)instagram\.com$/],
  ['Facebook', /(^|\.)(facebook\.com|fb\.me)$/],
  ['WhatsApp', /(^|\.)(whatsapp\.com|wa\.me)$/],
];

export function lerOrigem(endereco, proprio) {
  if (!endereco) return 'Direto';
  try {
    const { hostname } = new URL(endereco);
    if (hostname === proprio) return 'Direto';
    return ORIGENS.find(([, r]) => r.test(hostname))?.[0] ?? 'Outros sites';
  } catch { return 'Outros sites'; }
}

// Devolve o que deve ser somado no banco, ou null quando a visita não conta.
export function lerVisita({ pagina, origem, entrada, navegador }, { paginas, site }) {
  if (!paginas.includes(pagina) || ROBOS.test(navegador ?? 'bot')) return null;
  const chegou = entrada === true;
  return { pagina, origem: chegou ? lerOrigem(origem, site) : 'Navegação', entrada: chegou };
}
