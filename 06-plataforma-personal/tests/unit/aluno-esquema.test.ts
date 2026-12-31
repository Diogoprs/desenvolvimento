import { describe, it, expect } from 'vitest'
import { esquemaAluno, linkWhatsapp } from '@/lib/alunos/esquema'

describe('esquemaAluno', () => {
  it('guarda o WhatsApp só com dígitos', () => {
    const r = esquemaAluno.safeParse({ nome: ' Ana ', whatsapp: '(11) 91234-5678', obs: '' })
    expect(r.success && r.data).toEqual({ nome: 'Ana', whatsapp: '11912345678', obs: null })
  })
  it('tira o 55 do início', () => {
    const r = esquemaAluno.safeParse({ nome: 'Ana', whatsapp: '+55 (11) 91234-5678', obs: 'Joelho' })
    expect(r.success && r.data.whatsapp).toBe('11912345678')
  })
  it('WhatsApp é opcional', () => {
    const r = esquemaAluno.safeParse({ nome: 'Ana', whatsapp: '', obs: '' })
    expect(r.success && r.data.whatsapp).toBeNull()
  })
  it('recusa WhatsApp inválido', () => {
    const r = esquemaAluno.safeParse({ nome: 'Ana', whatsapp: '123', obs: '' })
    expect(r.success).toBe(false)
    expect(!r.success && r.error.issues[0].message).toBe('WhatsApp: digite o DDD e o número.')
  })
  it('exige nome e limita tamanhos', () => {
    const a = esquemaAluno.safeParse({ nome: '  ', whatsapp: '', obs: '' })
    expect(!a.success && a.error.issues[0].message).toBe('Informe o nome do aluno.')
    expect(esquemaAluno.safeParse({ nome: 'x'.repeat(121), whatsapp: '', obs: '' }).success).toBe(false)
    expect(esquemaAluno.safeParse({ nome: 'Ana', whatsapp: '', obs: 'x'.repeat(501) }).success).toBe(false)
  })
})

describe('linkWhatsapp', () => {
  it('monta o link com 55 e dígitos', () => {
    expect(linkWhatsapp('11912345678')).toBe('https://wa.me/5511912345678')
    expect(linkWhatsapp('(11) 91234-5678')).toBe('https://wa.me/5511912345678')
  })
  it('sem número, sem link', () => {
    expect(linkWhatsapp(null)).toBeNull()
    expect(linkWhatsapp('')).toBeNull()
  })
})

import { mascararWhatsapp, esquemaIdAluno } from '@/lib/alunos/esquema'

describe('mascararWhatsapp', () => {
  it('colar com +55 não corta o número', () => {
    expect(mascararWhatsapp('+55 (11) 91234-5678', '')).toBe('(11) 91234-5678')
    expect(mascararWhatsapp('5511912345678', '')).toBe('(11) 91234-5678')
  })
  it('digitando, DDD 55 continua intacto', () => {
    expect(mascararWhatsapp('55912345678', '(55) 9123-456')).toBe('(55) 91234-5678')
    expect(mascararWhatsapp('559123456789', '(55) 91234-5678')).toBe('(55) 91234-5678')
  })
  it('máscara parcial', () => {
    expect(mascararWhatsapp('119', '')).toBe('(11) 9')
    expect(mascararWhatsapp('1191234', '')).toBe('(11) 9123-4')
  })
})

describe('esquemaIdAluno', () => {
  it('só aceita uuid', () => {
    expect(esquemaIdAluno.safeParse('nao-e-uuid').success).toBe(false)
    expect(esquemaIdAluno.safeParse('3f2b8c1e-8a5d-4f6e-9b1c-2d3e4f5a6b7c').success).toBe(true)
  })
})
