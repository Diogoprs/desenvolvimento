import { telefoneValido } from '@/lib/validacao/telefone'
import type { PerfilPersonal } from './tipos'

// A mesma regra roda no banco (função interna perfil_faltando, migração 0030): mantenha as duas iguais.
// CREF = número + foto da carteira; a UF é opcional (decisão de 2026-12-11).
const REGRAS: ReadonlyArray<{ rotulo: string; ok: (p: PerfilPersonal, qtdTipos: number) => boolean }> = [
  { rotulo: 'Nome', ok: (p) => preenchido(p.nome) },
  { rotulo: 'Foto de perfil', ok: (p) => preenchido(p.foto_url) },
  { rotulo: 'Link do perfil', ok: (p) => preenchido(p.slug) },
  { rotulo: 'WhatsApp', ok: (p) => !!p.whatsapp && telefoneValido(p.whatsapp) },
  { rotulo: 'CEP', ok: (p) => /^\d{8}$/.test(p.cep ?? '') && preenchido(p.cidade) },
  { rotulo: 'CREF', ok: (p) => preenchido(p.cref_numero) && p.cref_com_foto },
  { rotulo: 'Especialidades', ok: (p) => p.especialidades.length > 0 },
  { rotulo: 'Sobre mim', ok: (p) => preenchido(p.sobre) },
  { rotulo: 'Formas de atendimento', ok: (p) => p.atendimento.length > 0 },
  { rotulo: 'Preço da aula', ok: (p) => p.preco_aula !== null && p.preco_aula !== undefined },
  { rotulo: 'Pelo menos 1 tipo de treino', ok: (_p, qtd) => qtd >= 1 },
]

function preenchido(v: string | null | undefined): boolean {
  return typeof v === 'string' && v.trim() !== ''
}

export const CAMPOS_OBRIGATORIOS: readonly string[] = REGRAS.map((r) => r.rotulo)

export function faltandoParaPublicar(p: PerfilPersonal, qtdTiposTreino: number): string[] {
  return REGRAS.filter((r) => !r.ok(p, qtdTiposTreino)).map((r) => r.rotulo)
}

export function percentualCompleto(p: PerfilPersonal, qtdTiposTreino: number): number {
  const total = REGRAS.length
  const faltam = faltandoParaPublicar(p, qtdTiposTreino).length
  return Math.round(((total - faltam) / total) * 100)
}
