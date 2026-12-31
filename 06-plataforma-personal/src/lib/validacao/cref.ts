export const UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const

const FORMATO = /^(\d{1,6})(?:-?([GP]))?(?:\/([A-Z]{2}))?$/

function analisar(numero: string) {
  const t = numero.toUpperCase().replace(/\s+/g, '')
  const m = FORMATO.exec(t)
  if (!m) return null
  return { digitos: m[1], categoria: m[2], uf: m[3] }
}

export function normalizarCref(numero: string): string {
  const a = analisar(numero)
  if (!a) return numero.trim().toUpperCase().replace(/\s+/g, '')
  return a.digitos + (a.categoria ? `-${a.categoria}` : '') + (a.uf ? `/${a.uf}` : '')
}

const ufValida = (uf: string) => (UFS as readonly string[]).includes(uf)

/**
 * Confere o número (e a UF, que é opcional). Sem UF, vale só o formato do número; se o número
 * vier com "/UF", essa UF precisa existir. Mesma regra de enviar_cref no banco (migração 0030).
 */
export function crefValido(numero: string, uf?: string | null): boolean {
  const ufNorm = (uf ?? '').trim().toUpperCase()
  if (ufNorm && !ufValida(ufNorm)) return false
  const a = analisar(numero)
  if (!a) return false
  if (a.uf && (ufNorm ? a.uf !== ufNorm : !ufValida(a.uf))) return false
  return true
}

/** "123456-G/SP", ou só "123456-G" quando não há UF. */
export function rotuloCref(numero: string, uf?: string | null): string {
  return uf?.trim() ? `${numero}/${uf.trim()}` : numero
}
