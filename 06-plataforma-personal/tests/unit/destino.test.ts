import { describe, it, expect } from 'vitest'
import { destinoSeguro } from '@/lib/validacao/cadastro'

describe('destinoSeguro', () => {
  it('aceita caminhos internos', () => {
    expect(destinoSeguro('/painel/agenda?x=1')).toBe('/painel/agenda?x=1')
    expect(destinoSeguro('/painel')).toBe('/painel')
  })
  it.each([
    ['tab', '/\t/evil.com'],
    ['LF', '/\n/evil.com'],
    ['CR', '/\r/evil.com'],
    ['barras duplas', '//x'],
    ['barra invertida', '/' + String.fromCharCode(92) + 'x'],
    ['URL absoluta', 'https://x'],
    ['vazio', ''],
    ['espaço', '/ /x'],
    ['nulo', null],
  ])('recusa %s', (_n, v) => {
    expect(destinoSeguro(v)).toBe('/painel')
  })
})
