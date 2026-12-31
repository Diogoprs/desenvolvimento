import { z } from 'zod'
import { normalizarTelefone, telefoneValido } from '@/lib/validacao/telefone'

export const esquemaAluno = z.object({
  nome: z.string().trim().min(1, 'Informe o nome do aluno.').max(120, 'O nome pode ter até 120 letras.'),
  whatsapp: z
    .preprocess((v) => (v == null ? '' : v), z.string())
    .superRefine((s, ctx) => {
      if (s.trim() !== '' && !telefoneValido(s)) ctx.addIssue({ code: 'custom', message: 'WhatsApp: digite o DDD e o número.' })
    })
    .transform((s) => (s.trim() === '' ? null : normalizarTelefone(s))),
  obs: z
    .preprocess((v) => (v == null ? '' : v), z.string().trim().max(500, 'As observações podem ter até 500 letras.'))
    .transform((s) => (s === '' ? null : s)),
})

export type EntradaAluno = { nome: string; whatsapp: string; obs: string }

/** Link para abrir a conversa no WhatsApp (Brasil, código 55). */
export function linkWhatsapp(whatsapp: string | null | undefined): string | null {
  if (!whatsapp) return null
  const n = normalizarTelefone(whatsapp)
  return n ? `https://wa.me/55${n}` : null
}

/**
 * Máscara do campo WhatsApp: (11) 91234-5678. Quando o texto cresce de uma vez (colar) e
 * começa com 55 (código do Brasil), tira o 55 antes de cortar em 11 dígitos.
 * Digitando devagar, um número com DDD 55 (RS) continua intacto.
 */
export function mascararWhatsapp(texto: string, anterior = ''): string {
  let d = texto.replace(/\D/g, '')
  const colou = d.length - anterior.replace(/\D/g, '').length > 1
  if (colou && d.length > 11 && d.startsWith('55')) d = d.slice(2)
  d = d.slice(0, 11)
  if (d.length <= 2) return d
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
}

export const esquemaIdAluno = z.string().uuid('Não encontramos este aluno.')
