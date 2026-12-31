import { describe, it, expect } from 'vitest'
import { CAMPOS_OBRIGATORIOS, faltandoParaPublicar, percentualCompleto } from '@/lib/perfil/completo'
import { perfilVazio, type PerfilPersonal } from '@/lib/perfil/tipos'
import { dimensoesReduzidas } from '@/lib/imagem/reduzir'
import { mensagemDeErro } from '@/lib/erros'

const ROTULOS = [
  'Nome', 'Foto de perfil', 'Link do perfil', 'WhatsApp', 'CEP', 'CREF', 'Especialidades',
  'Sobre mim', 'Formas de atendimento', 'Preço da aula', 'Pelo menos 1 tipo de treino',
]

const completo: PerfilPersonal = {
  ...perfilVazio('00000000-0000-0000-0000-000000000001'),
  nome: 'Maria Silva',
  foto_url: 'https://exemplo.test/foto.webp',
  slug: 'maria-silva',
  whatsapp: '11987654321',
  cep: '01310100',
  cidade: 'São Paulo',
  uf: 'SP',
  cref_numero: '012345-G',
  cref_uf: null,
  cref_com_foto: true,
  especialidades: ['Emagrecimento'],
  sobre: 'Personal há 10 anos.',
  atendimento: ['presencial'],
  preco_aula: 120,
}

describe('faltandoParaPublicar', () => {
  it('perfil vazio sem tipos devolve os 11 rótulos na ordem', () => {
    expect(CAMPOS_OBRIGATORIOS).toEqual(ROTULOS)
    expect(faltandoParaPublicar(perfilVazio('x'), 0)).toEqual(ROTULOS)
  })

  it('perfil completo com 1 tipo não falta nada e está 100%', () => {
    expect(faltandoParaPublicar(completo, 1)).toEqual([])
    expect(percentualCompleto(completo, 1)).toBe(100)
  })

  it('sem tipo de treino falta só esse item', () => {
    expect(faltandoParaPublicar(completo, 0)).toEqual(['Pelo menos 1 tipo de treino'])
  })

  it('whatsapp inválido, texto em branco e CREF sem foto contam como faltando', () => {
    const p = { ...completo, whatsapp: '123', sobre: '   ', cref_com_foto: false }
    expect(faltandoParaPublicar(p, 1)).toEqual(['WhatsApp', 'CREF', 'Sobre mim'])
  })

  it('CREF exige número e foto da carteira; a UF é opcional', () => {
    expect(faltandoParaPublicar({ ...completo, cref_uf: null }, 1)).toEqual([])
    expect(faltandoParaPublicar({ ...completo, cref_uf: 'SP' }, 1)).toEqual([])
    expect(faltandoParaPublicar({ ...completo, cref_numero: '  ' }, 1)).toEqual(['CREF'])
    expect(faltandoParaPublicar({ ...completo, cref_numero: null }, 1)).toEqual(['CREF'])
    expect(faltandoParaPublicar({ ...completo, cref_com_foto: false }, 1)).toEqual(['CREF'])
  })

  it('preço zero conta como preenchido', () => {
    expect(faltandoParaPublicar({ ...completo, preco_aula: 0 }, 1)).toEqual([])
  })

  it('percentual é inteiro de 0 a 100', () => {
    expect(percentualCompleto(perfilVazio('x'), 0)).toBe(0)
    expect(percentualCompleto(completo, 0)).toBe(91)
  })
})

describe('dimensoesReduzidas', () => {
  it('não mexe em imagem pequena', () => {
    expect(dimensoesReduzidas(800, 600, 1600)).toEqual({ largura: 800, altura: 600 })
  })
  it('reduz pelo maior lado mantendo a proporção', () => {
    expect(dimensoesReduzidas(4000, 3000, 1600)).toEqual({ largura: 1600, altura: 1200 })
    expect(dimensoesReduzidas(3000, 4000, 1600)).toEqual({ largura: 1200, altura: 1600 })
  })
  it('nunca devolve lado zero', () => {
    expect(dimensoesReduzidas(10000, 1, 1600)).toEqual({ largura: 1600, altura: 1 })
  })
})

describe('mensagemDeErro PERFIL_INCOMPLETO', () => {
  it('lista os campos que faltam', () => {
    expect(mensagemDeErro('PERFIL_INCOMPLETO:Nome,Foto de perfil,CREF')).toBe(
      'Complete o perfil antes de publicar: Nome, Foto de perfil, CREF.',
    )
    expect(mensagemDeErro({ message: 'PERFIL_INCOMPLETO:Sobre mim' })).toBe(
      'Complete o perfil antes de publicar: Sobre mim.',
    )
  })
})
