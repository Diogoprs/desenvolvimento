import { describe, it, expect } from 'vitest'
import { cpfValido, normalizarCpf } from '@/lib/validacao/cpf'
import { normalizarTelefone, telefoneValido } from '@/lib/validacao/telefone'
import { cnpjValido } from '@/lib/validacao/cnpj'
import { crefValido, normalizarCref, rotuloCref } from '@/lib/validacao/cref'
import { normalizarSlug, validarSlug, SLUGS_RESERVADOS } from '@/lib/validacao/slug'

describe('cpf', () => {
  it('valida', () => {
    expect(cpfValido('529.982.247-25')).toBe(true)
    expect(cpfValido('52998224725')).toBe(true)
    expect(cpfValido('111.111.111-11')).toBe(false)
    expect(cpfValido('529.982.247-24')).toBe(false)
    expect(cpfValido('123')).toBe(false)
  })
  it('normaliza', () => {
    expect(normalizarCpf(' 529.982.247-25 ')).toBe('52998224725')
  })
})

describe('telefone', () => {
  it('normaliza', () => {
    expect(normalizarTelefone('+55 (11) 9 0000-1234')).toBe('11900001234')
  })
  it('valida', () => {
    expect(telefoneValido('1140794704')).toBe(true)
    expect(telefoneValido('123')).toBe(false)
  })
})

describe('cref', () => {
  it('valida', () => {
    expect(crefValido('123456-G/SP', 'SP')).toBe(true)
    expect(crefValido('123456-G/RJ', 'SP')).toBe(false)
    expect(crefValido('1234567', 'SP')).toBe(false)
    expect(crefValido('12345', 'XX')).toBe(false)
    expect(crefValido('123456-G', 'SP')).toBe(true)
    expect(crefValido('123456G', 'SP')).toBe(true)
    expect(crefValido('123456-P/SP', 'SP')).toBe(true)
    expect(crefValido('012345', 'SP')).toBe(true)
  })

  it('cref sem UF: valida só o formato do número (e a UF escrita junto, se houver)', () => {
    expect(crefValido('123456-G', '')).toBe(true)
    expect(crefValido('123456-G', '  ')).toBe(true)
    expect(crefValido('123456-G/SP', '')).toBe(true)
    expect(crefValido('123456-G/XX', '')).toBe(false)
    expect(crefValido('1234567', '')).toBe(false)
    expect(crefValido('abc', '')).toBe(false)
  })

  it('rotuloCref mostra a UF só quando existe', () => {
    expect(rotuloCref('123456-G', 'SP')).toBe('123456-G/SP')
    expect(rotuloCref('123456-G', null)).toBe('123456-G')
    expect(rotuloCref('123456-G', '')).toBe('123456-G')
  })

  it('normaliza', () => {
    expect(normalizarCref('123456 - g / sp')).toBe('123456-G/SP')
  })
})

describe('slug', () => {
  it('normaliza', () => {
    expect(normalizarSlug('  João da Silva_Personal ')).toBe('joao-da-silva-personal')
  })
  it('valida', () => {
    expect(validarSlug('admin')).toEqual({ ok: false, motivo: 'reservado' })
    expect(validarSlug('ab')).toEqual({ ok: false, motivo: 'curto' })
    expect(validarSlug('a'.repeat(41))).toEqual({ ok: false, motivo: 'longo' })
    expect(validarSlug('Maria Fit')).toEqual({ ok: false, motivo: 'formato' })
    expect(validarSlug('maria-fit')).toEqual({ ok: true })
    expect(SLUGS_RESERVADOS).toContain('painel')
  })
})

describe("cnpjValido", () => {
  it("aceita um CNPJ válido, com ou sem máscara", () => {
    expect(cnpjValido("11.222.333/0001-81")).toBe(true);
    expect(cnpjValido("11222333000181")).toBe(true);
  });
  it("recusa dígito errado, repetidos e tamanho errado", () => {
    expect(cnpjValido("11.222.333/0001-82")).toBe(false);
    expect(cnpjValido("11111111111111")).toBe(false);
    expect(cnpjValido("123")).toBe(false);
  });
});
