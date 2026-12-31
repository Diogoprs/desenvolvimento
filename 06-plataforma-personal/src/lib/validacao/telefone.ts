export function normalizarTelefone(s: string): string {
  const d = s.replace(/\D/g, '')
  return d.length > 11 && d.startsWith('55') ? d.slice(2) : d
}

export function telefoneValido(s: string): boolean {
  const n = normalizarTelefone(s)
  return n.length === 10 || n.length === 11
}
