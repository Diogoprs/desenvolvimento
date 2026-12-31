import { describe, it, expect } from 'vitest'
import { esquemaBasico, esquemaPerfil, fotoValida } from '@/lib/perfil/validacao'

const SB = 'https://projeto.supabase.co'
const EU = '11111111-1111-1111-1111-111111111111'
const OUTRO = '22222222-2222-2222-2222-222222222222'
const foto = (id: string) => `${SB}/storage/v1/object/public/avatares/${id}/perfil.webp`

const basico = {
  nome: ' Maria ', foto_url: foto(EU), whatsapp: '(11) 98765-4321', cep: '01310-100',
  cidade: 'São Paulo', uf: 'sp', bairro: '', lat: '-23.56', lng: '-46.65', slug: 'João-Silva',
}
const perfil = {
  ...basico, instagram: '@maria', especialidades: ['Funcional'], sobre: '', como_treino: '',
  atendimento: ['online'], regiao: '', preco_aula: '120,50', preco_a_partir: false,
  duracao_padrao_min: '60', cancelamento_horas: '12',
}

describe('esquemaBasico', () => {
  it('aceita e normaliza entrada válida', () => {
    const r = esquemaBasico.safeParse(basico)
    expect(r.success).toBe(true)
    expect(r.data).toMatchObject({
      nome: 'Maria', whatsapp: '11987654321', cep: '01310100', uf: 'SP', bairro: null, lat: -23.56, lng: -46.65,
    })
  })
  it('normaliza o link no servidor: João-Silva vira joao-silva', () => {
    expect(esquemaBasico.parse(basico).slug).toBe('joao-silva')
  })
  it('recusa link curto e reservado', () => {
    expect(esquemaBasico.safeParse({ ...basico, slug: 'ab' }).success).toBe(false)
    expect(esquemaBasico.safeParse({ ...basico, slug: 'admin' }).success).toBe(false)
  })
  it('recusa CEP e WhatsApp inválidos', () => {
    expect(esquemaBasico.safeParse({ ...basico, cep: '123' }).success).toBe(false)
    expect(esquemaBasico.safeParse({ ...basico, whatsapp: '12345' }).success).toBe(false)
  })
  it('recusa nome vazio e UF inválida', () => {
    expect(esquemaBasico.safeParse({ ...basico, nome: '  ' }).success).toBe(false)
    expect(esquemaBasico.safeParse({ ...basico, uf: 'SPP' }).success).toBe(false)
  })
})

describe('esquemaPerfil', () => {
  it('aceita entrada válida e lê o preço em formato brasileiro', () => {
    const r = esquemaPerfil.safeParse(perfil)
    expect(r.success).toBe(true)
    expect(r.data).toMatchObject({ preco_aula: 120.5, instagram: 'maria', sobre: null, atendimento: ['online'] })
  })
  it('recusa preço inválido e atendimento desconhecido', () => {
    expect(esquemaPerfil.safeParse({ ...perfil, preco_aula: 'abc' }).success).toBe(false)
    expect(esquemaPerfil.safeParse({ ...perfil, atendimento: ['teletransporte'] }).success).toBe(false)
  })
})

describe('fotoValida', () => {
  it('aceita a pasta do próprio personal (com ?v=)', () => {
    expect(fotoValida(foto(EU), EU, SB)).toBe(true)
    expect(fotoValida(`${foto(EU)}?v=1`, EU, SB)).toBe(true)
  })
  it('recusa pasta de outro, host externo, subpasta e sem configuração', () => {
    expect(fotoValida(foto(OUTRO), EU, SB)).toBe(false)
    expect(fotoValida('https://evil.example/x.png', EU, SB)).toBe(false)
    expect(fotoValida(`https://evil.example/storage/v1/object/public/avatares/${EU}/x.png`, EU, SB)).toBe(false)
    expect(fotoValida(`${SB}/storage/v1/object/public/avatares/${EU}/../${OUTRO}/x.webp`, EU, SB)).toBe(false)
    expect(fotoValida(foto(EU), EU, undefined)).toBe(false)
  })
})
