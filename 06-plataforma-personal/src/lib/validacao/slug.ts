export const SLUGS_RESERVADOS: readonly string[] = [
  'admin', 'painel', 'entrar', 'cadastro', 'completar-cadastro', 'api', 'auth', 'termos',
  'planos', 'sobre', 'ajuda', 'busca', 'aluno', 'alunos', 'personal', 'personais',
  // Páginas legais: rotas fixas que esconderiam um perfil com o mesmo link.
  'privacidade', 'seguranca', 'servicos-externos', 'cookies',
]

export function normalizarSlug(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
}

export type ResultadoSlug =
  | { ok: true }
  | { ok: false; motivo: 'curto' | 'longo' | 'reservado' | 'formato' }

export function validarSlug(s: string): ResultadoSlug {
  if (s !== normalizarSlug(s)) return { ok: false, motivo: 'formato' }
  if (s.length < 3) return { ok: false, motivo: 'curto' }
  if (s.length > 40) return { ok: false, motivo: 'longo' }
  if (SLUGS_RESERVADOS.includes(s)) return { ok: false, motivo: 'reservado' }
  return { ok: true }
}
