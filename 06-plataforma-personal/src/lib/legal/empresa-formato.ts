// Dados da empresa (controladora dos dados): tipos, valores padrão e formatação.
// Sem acesso ao banco: serve para o servidor e para a tela do admin.

export type Empresa = {
  razaoSocial: string;
  /** Só dígitos. */
  cnpj: string;
  endereco: string;
  emailEncarregado: string;
  /** Rodapé: "Desenvolvido por ...". */
  desenvolvidoPor: string;
};

/** Texto mostrado nas páginas enquanto o campo não foi preenchido pelo admin. */
export const PENDENTE = "[a preencher]";

/** Usado quando a leitura do banco falha (e semente da migração 0034). */
export const EMPRESA_PADRAO: Empresa = {
  razaoSocial: "EMPRESA EXEMPLO LTDA",
  cnpj: "11222333000181",
  endereco: "",
  emailEncarregado: "",
  desenvolvidoPor: "EMPRESA EXEMPLO LTDA",
};

export function mostrar(valor: string): string {
  return valor.trim() === "" ? PENDENTE : valor;
}

export function formatarCnpj(cnpj: string): string {
  const d = cnpj.replace(/\D/g, "");
  if (d.length !== 14) return cnpj;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

/** Falta endereço ou e-mail do encarregado: o admin vê o aviso "Preencha os dados da empresa antes de lançar". */
export function empresaIncompleta(e: Empresa): boolean {
  return e.endereco.trim() === "" || e.emailEncarregado.trim() === "";
}
