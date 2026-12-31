import { z } from "zod";
import { cpfValido, normalizarCpf } from "./cpf";

export const MSG = {
  nome: "Informe seu nome.",
  email: "Informe um e-mail válido.",
  senha: "A senha precisa ter pelo menos 8 caracteres.",
  cpf: "CPF inválido. Confira os números.",
  aceite: "É preciso aceitar os termos de uso.",
  confirmacao: "As duas senhas precisam ser iguais.",
  /** Resposta única do "Esqueci minha senha": igual para e-mail existente, desconhecido ou erro. */
  esqueci: "Se houver uma conta com esse e-mail, enviamos o link.",
} as const;

const nome = z.string().trim().min(1, MSG.nome).max(120, MSG.nome);
const cpf = z.string().refine(cpfValido, MSG.cpf).transform(normalizarCpf);
const aceite = z.literal(true, { error: MSG.aceite });

export const esquemaCadastro = z.object({
  nome,
  email: z.string().trim().pipe(z.email(MSG.email)),
  senha: z.string().min(8, MSG.senha),
  cpf,
  aceite,
});

export const esquemaEmail = z.object({ email: z.string().trim().pipe(z.email(MSG.email)) });

/** Nova senha (redefinição): a mesma regra mínima do cadastro, digitada duas vezes. */
export const esquemaNovaSenha = z
  .object({ senha: z.string().min(8, MSG.senha), confirmacao: z.string() })
  .refine((d) => d.senha === d.confirmacao, { path: ["confirmacao"], message: MSG.confirmacao });

export const esquemaCompletar = z.object({ nome, cpf, aceite });

/** Formata dígitos como 000.000.000-00 enquanto a pessoa digita. */
export function mascararCpf(s: string): string {
  const d = normalizarCpf(s).slice(0, 11);
  const partes = [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9)].filter(Boolean).join(".");
  return d.length > 9 ? `${partes}-${d.slice(9)}` : partes;
}

/** Só aceita caminhos internos como destino depois da entrada. */
export function destinoSeguro(volta: unknown): string {
  // Lista permitida: começa com uma única "/", sem barra invertida, espaço nem caractere de
  // controle (o parser de URL ignora tab/CR/LF, o que transformaria "/\t/x" em "//x").
  if (typeof volta === "string" && /^\/(?!\/)[^\\\s\u0000-\u001f\u007f]*$/.test(volta)) {
    return volta;
  }
  return "/painel";
}
