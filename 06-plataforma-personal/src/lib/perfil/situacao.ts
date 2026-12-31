import type { SituacaoCadastro } from './tipos'

/** O que é preciso saber de personais para dizer a situação do cadastro e da página. */
export type DadosSituacao = {
  situacao_cadastro: SituacaoCadastro
  situacao_motivo: string | null
  publicado: boolean
  despublicado_admin: boolean
  despublicado_em: string | null
}

export type Tom = 'ok' | 'aviso' | 'erro' | 'neutro'

export type Etiqueta = { texto: string; explicacao: string; tom: Tom; motivo: string | null }

/**
 * A página pública está no ar? Mesma regra de perfil_publico no banco (migração 0033): publicada,
 * sem o bloqueio antigo e com o cadastro ativo. Em análise e desativado ficam fora do ar.
 */
export function paginaNoAr(p: DadosSituacao): boolean {
  return p.publicado && p.situacao_cadastro === 'ativo' && !p.despublicado_admin
}

/** Em análise: a página fica fora do ar e só a Agenda fica bloqueada até o admin aprovar. */
export function emAnalise(p: Pick<DadosSituacao, 'situacao_cadastro'>): boolean {
  return p.situacao_cadastro === 'em_analise'
}

/** Desativado pelo admin (inclui o campo antigo despublicado_admin, de antes da etapa 16c). */
export function desativado(p: DadosSituacao): boolean {
  return p.situacao_cadastro === 'desativado' || (p.situacao_cadastro === 'ativo' && p.despublicado_admin)
}

/**
 * A Agenda fica bloqueada (também no banco, migração 0033) enquanto o cadastro não está aprovado:
 * em análise ou desativado. O resto do painel continua liberado.
 */
export function agendaBloqueada(p: DadosSituacao): boolean {
  return emAnalise(p) || desativado(p)
}

/**
 * Etiqueta mostrada ao personal no Início e no Perfil.
 * "Página ainda não publicada" (nunca publicou) é decisão técnica: o spec não nomeia esse caso.
 */
export function etiquetaSituacao(p: DadosSituacao): Etiqueta {
  if (p.situacao_cadastro === 'em_analise') {
    return {
      texto: 'Cadastro em análise',
      explicacao:
        'Sua página aparece depois da aprovação do administrador. Enquanto isso, você pode preencher tudo no painel; só a Agenda fica bloqueada.',
      tom: 'aviso',
      motivo: null,
    }
  }
  if (desativado(p)) {
    return {
      texto: 'Cadastro desativado',
      explicacao:
        'Sua página está fora do ar e a Agenda fica bloqueada. Corrija o que foi pedido e envie para análise de novo.',
      tom: 'erro',
      motivo: p.situacao_motivo,
    }
  }
  if (p.publicado) {
    return { texto: 'Cadastro ativo', explicacao: 'Sua página está no ar.', tom: 'ok', motivo: null }
  }
  if (p.despublicado_em) {
    return {
      texto: 'Página fora do ar por você',
      explicacao: 'Você tirou sua página do ar. Clique em Publicar quando quiser voltar.',
      tom: 'neutro',
      motivo: null,
    }
  }
  return {
    texto: 'Página ainda não publicada',
    explicacao: 'Complete o perfil e publique, ou envie para análise do administrador.',
    tom: 'neutro',
    motivo: null,
  }
}
