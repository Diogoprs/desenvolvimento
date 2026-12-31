import { describe, expect, it } from 'vitest'
import { agendaBloqueada, emAnalise, etiquetaSituacao, paginaNoAr } from '@/lib/perfil/situacao'
import { mensagemDeErro } from '@/lib/erros'

const base = { situacao_cadastro: 'ativo' as const, situacao_motivo: null, publicado: true, despublicado_admin: false, despublicado_em: null }

describe('etiquetaSituacao', () => {
  it('ativo e publicado: Cadastro ativo', () => {
    expect(etiquetaSituacao(base)).toMatchObject({ texto: 'Cadastro ativo', tom: 'ok', motivo: null })
  })

  it('em análise: Cadastro em análise', () => {
    expect(etiquetaSituacao({ ...base, situacao_cadastro: 'em_analise' })).toMatchObject({ texto: 'Cadastro em análise', tom: 'aviso' })
  })

  it('desativado: Cadastro desativado com o motivo', () => {
    const e = etiquetaSituacao({ ...base, situacao_cadastro: 'desativado', situacao_motivo: 'Foto não é sua' })
    expect(e).toMatchObject({ texto: 'Cadastro desativado', tom: 'erro', motivo: 'Foto não é sua' })
  })

  it('o campo antigo despublicado_admin também conta como desativado', () => {
    expect(etiquetaSituacao({ ...base, despublicado_admin: true }).texto).toBe('Cadastro desativado')
  })

  it('tirou do ar ele mesmo: Página fora do ar por você', () => {
    expect(etiquetaSituacao({ ...base, publicado: false, despublicado_em: '2026-12-11T10:00:00Z' }))
      .toMatchObject({ texto: 'Página fora do ar por você', tom: 'neutro' })
  })

  it('nunca publicou: Página ainda não publicada', () => {
    expect(etiquetaSituacao({ ...base, publicado: false }).texto).toBe('Página ainda não publicada')
  })

  it('todas têm uma explicação curta', () => {
    for (const s of ['ativo', 'em_analise', 'desativado'] as const) {
      expect(etiquetaSituacao({ ...base, situacao_cadastro: s }).explicacao.length).toBeGreaterThan(10)
    }
  })
})

describe('paginaNoAr', () => {
  it('só publicado, ativo e sem bloqueio antigo (em análise fica fora do ar)', () => {
    expect(paginaNoAr(base)).toBe(true)
    expect(paginaNoAr({ ...base, publicado: false })).toBe(false)
    expect(paginaNoAr({ ...base, situacao_cadastro: 'em_analise' })).toBe(false)
    expect(paginaNoAr({ ...base, situacao_cadastro: 'em_analise', publicado: false })).toBe(false)
    expect(paginaNoAr({ ...base, situacao_cadastro: 'desativado' })).toBe(false)
    expect(paginaNoAr({ ...base, despublicado_admin: true })).toBe(false)
  })
})

describe('emAnalise e agendaBloqueada', () => {
  it('emAnalise: só a situação em análise', () => {
    expect(emAnalise({ situacao_cadastro: 'em_analise' })).toBe(true)
    expect(emAnalise({ situacao_cadastro: 'ativo' })).toBe(false)
    expect(emAnalise({ situacao_cadastro: 'desativado' })).toBe(false)
  })

  it('a Agenda fica bloqueada em análise e desativado; ativo usa a agenda mesmo fora do ar', () => {
    expect(agendaBloqueada({ ...base, situacao_cadastro: 'em_analise' })).toBe(true)
    expect(agendaBloqueada({ ...base, situacao_cadastro: 'desativado' })).toBe(true)
    expect(agendaBloqueada({ ...base, despublicado_admin: true })).toBe(true)
    expect(agendaBloqueada(base)).toBe(false)
    expect(agendaBloqueada({ ...base, publicado: false })).toBe(false)
  })

  it('a etiqueta de em análise diz que a página só aparece depois da aprovação', () => {
    expect(etiquetaSituacao({ ...base, situacao_cadastro: 'em_analise' }).explicacao).toContain('aparece depois da aprovação')
  })
})

describe('mensagens dos códigos novos', () => {
  it('traduz os erros da situação do cadastro', () => {
    expect(mensagemDeErro({ message: 'CADASTRO_DESATIVADO' })).toBe(
      'Seu cadastro está desativado. Corrija o que foi pedido e envie para análise.',
    )
    expect(mensagemDeErro({ message: 'ANALISE_SEM_NOME_OU_LINK' })).toBe(
      'Para enviar para análise, preencha pelo menos o nome e o link do perfil.',
    )
    expect(mensagemDeErro({ message: 'SITUACAO_MUDOU' })).toBe(
      'A situação deste cadastro mudou. Recarregue a página e confira de novo.',
    )
    expect(mensagemDeErro({ message: 'SITUACAO_INVALIDA' })).toBe('Escolha uma situação da lista.')
    expect(mensagemDeErro({ message: 'CADASTRO_EM_ANALISE' })).toBe(
      'Disponível depois que o administrador aprovar seu cadastro.',
    )
    expect(mensagemDeErro({ message: 'CADASTRO_JA_ATIVO' })).toBe(
      'Seu cadastro já está ativo e a página está no ar.',
    )
    expect(mensagemDeErro({ message: 'MOTIVO_OBRIGATORIO' })).toBe('Escreva o motivo.')
  })
})
