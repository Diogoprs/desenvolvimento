import { describe, expect, it } from 'vitest'
import { dimensoesReduzidas, reduzirImagem } from '@/lib/imagem/reduzir'

describe('dimensoesReduzidas', () => {
  it('reduz foto de celular deitada pelo maior lado', () => {
    expect(dimensoesReduzidas(4032, 3024, 1600)).toEqual({ largura: 1600, altura: 1200 })
  })
  it('não aumenta imagem pequena', () => {
    expect(dimensoesReduzidas(800, 600, 1600)).toEqual({ largura: 800, altura: 600 })
  })
  it('reduz foto em pé pelo maior lado', () => {
    expect(dimensoesReduzidas(3024, 4032, 1600)).toEqual({ largura: 1200, altura: 1600 })
  })
})

describe('reduzirImagem', () => {
  it('recusa arquivo que não é imagem', async () => {
    const arquivo = new File(['texto'], 'nota.txt', { type: 'text/plain' })
    await expect(reduzirImagem(arquivo)).rejects.toThrow('NAO_E_IMAGEM')
  })
  it('recusa arquivo sem tipo', async () => {
    await expect(reduzirImagem(new File(['x'], 'sem-tipo'))).rejects.toThrow('NAO_E_IMAGEM')
  })
})
