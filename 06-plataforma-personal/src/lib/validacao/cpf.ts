export function normalizarCpf(s: string): string {
  return s.replace(/\D/g, '')
}

function digito(base: string): number {
  let soma = 0
  for (let i = 0; i < base.length; i++) {
    soma += Number(base[i]) * (base.length + 1 - i)
  }
  const resto = (soma * 10) % 11
  return resto === 10 ? 0 : resto
}

export function cpfValido(s: string): boolean {
  const cpf = normalizarCpf(s)
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false
  const d1 = digito(cpf.slice(0, 9))
  const d2 = digito(cpf.slice(0, 9) + d1)
  return cpf === cpf.slice(0, 9) + d1 + d2
}

/** CPF para mostrar na tela: só os 6 dígitos do meio (***.982.247-**). */
export function ocultarCpf(s: string): string {
  const cpf = normalizarCpf(s)
  if (cpf.length !== 11) return '***.***.***-**'
  return `***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`
}
