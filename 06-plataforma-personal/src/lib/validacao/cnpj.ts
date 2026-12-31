export function normalizarCnpj(s: string): string {
  return s.replace(/\D/g, "");
}

function digito(base: string): number {
  const pesos = base.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const soma = [...base].reduce((t, c, i) => t + Number(c) * pesos[i], 0);
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

export function cnpjValido(s: string): boolean {
  const d = normalizarCnpj(s);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const d1 = digito(d.slice(0, 12));
  return d1 === Number(d[12]) && digito(d.slice(0, 13)) === Number(d[13]);
}
