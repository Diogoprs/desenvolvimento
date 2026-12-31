import { describe, expect, it } from 'vitest'
import {
  DOCUMENTOS, aceitesAtuais, aceitesDoCadastro, documentoPorId, documentosPendentes, formatarVigencia,
  type Documento,
} from '@/lib/legal/documentos'
import { EMPRESA_PADRAO, PENDENTE, empresaIncompleta, formatarCnpj, mostrar } from '@/lib/legal/empresa-formato'
import { validarSlug } from '@/lib/validacao/slug'
import { COOKIE_ESCOLHA, lerEscolhaCookies, podeUsarCookiesNaoEssenciais } from '@/lib/legal/cookies'

describe('documentos legais', () => {
  it('tem os 5 documentos, com Termos e Privacidade obrigatórios', () => {
    expect(DOCUMENTOS.map((d) => d.id)).toEqual(['termos', 'privacidade', 'seguranca', 'servicos-externos', 'cookies'])
    expect(DOCUMENTOS.filter((d) => d.obrigatorio).map((d) => d.id)).toEqual(['termos', 'privacidade'])
    for (const d of DOCUMENTOS) {
      expect(d.caminho).toBe(`/${d.id}`)
      expect(d.versao).toBeGreaterThanOrEqual(1)
      expect(d.vigenteDesde).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(d.resumoMudanca.length).toBeGreaterThan(0)
    }
    expect(documentoPorId('cookies').titulo).toBe('Política de Cookies')
  })

  it('aceitesAtuais devolve só os obrigatórios na versão vigente', () => {
    expect(aceitesAtuais()).toEqual([
      { documento: 'termos', versao: documentoPorId('termos').versao },
      { documento: 'privacidade', versao: documentoPorId('privacidade').versao },
    ])
  })

  it('pendentes: sem aceite, os dois obrigatórios; com a versão atual, nenhum', () => {
    expect(documentosPendentes([]).map((d) => d.id)).toEqual(['termos', 'privacidade'])
    expect(documentosPendentes(aceitesAtuais())).toEqual([])
    // Aceites de documentos não obrigatórios não importam.
    expect(documentosPendentes([...aceitesAtuais(), { documento: 'cookies', versao: 9 }])).toEqual([])
  })

  it('subir a versão de um obrigatório deixa só ele pendente', () => {
    const docs: Documento[] = DOCUMENTOS.map((d) => (d.id === 'termos' ? { ...d, versao: d.versao + 1, vigenteDesde: '2027-03-01' } : d))
    const pend = documentosPendentes(aceitesAtuais(), docs)
    expect(pend.map((d) => d.id)).toEqual(['termos'])
    // Aceitou a nova depois da vigência: nada pendente. Ter aceito outra versão (ex.: maior) não vale pela atual.
    expect(documentosPendentes([...aceitesAtuais(), { documento: 'termos', versao: docs[0].versao, aceito_em: '2027-03-01T03:00:00Z' }], docs)).toEqual([])
    expect(documentosPendentes([{ documento: 'termos', versao: 99, aceito_em: '2027-04-01T00:00:00Z' }, { documento: 'privacidade', versao: 1 }], docs).map((d) => d.id)).toEqual(['termos'])
  })

  it('aceite de versão > 1 com data anterior à vigência (pré-aceite) não vale', () => {
    const docs: Documento[] = DOCUMENTOS.map((d) => (d.id === 'termos' ? { ...d, versao: 2, vigenteDesde: '2027-03-01' } : d))
    const priv = { documento: 'privacidade', versao: 1 }
    // Vigência começa à 0h de Brasília (03:00 UTC).
    expect(documentosPendentes([priv, { documento: 'termos', versao: 2, aceito_em: '2027-03-01T02:59:59Z' }], docs).map((d) => d.id)).toEqual(['termos'])
    expect(documentosPendentes([priv, { documento: 'termos', versao: 2, aceito_em: '2026-12-12T10:00:00Z' }], docs).map((d) => d.id)).toEqual(['termos'])
    expect(documentosPendentes([priv, { documento: 'termos', versao: 2 }], docs).map((d) => d.id)).toEqual(['termos'])
    expect(documentosPendentes([priv, { documento: 'termos', versao: 2, aceito_em: 'lixo' }], docs).map((d) => d.id)).toEqual(['termos'])
    expect(documentosPendentes([priv, { documento: 'termos', versao: 2, aceito_em: '2027-03-01T03:00:00Z' }], docs)).toEqual([])
    // A v1 vale sem olhar a data: contas antigas receberam a v1 com a data do cadastro (decisão da 16d).
    expect(documentosPendentes([{ documento: 'termos', versao: 1, aceito_em: '2026-01-01T00:00:00Z' }, { ...priv, aceito_em: '2026-01-01T00:00:00Z' }])).toEqual([])
  })

  it('subir a versão de um não obrigatório não pede novo aceite', () => {
    const docs: Documento[] = DOCUMENTOS.map((d) => (d.id === 'cookies' ? { ...d, versao: d.versao + 1 } : d))
    expect(documentosPendentes(aceitesAtuais(), docs)).toEqual([])
  })

  it('aceitesDoCadastro grava só se o cadastro viu exatamente as versões vigentes; senão, nada (tela de aceite)', () => {
    expect(aceitesDoCadastro([{ documento: 'termos', versao: 1 }, { documento: 'privacidade', versao: 1 }]))
      .toEqual([{ documento: 'termos', versao: 1 }, { documento: 'privacidade', versao: 1 }])
    expect(aceitesDoCadastro(undefined)).toBeNull()
    expect(aceitesDoCadastro('x')).toBeNull()
    expect(aceitesDoCadastro([{ documento: 'outro', versao: 1 }])).toBeNull()
    expect(aceitesDoCadastro([{ documento: 'termos', versao: 0 }, { documento: 'privacidade', versao: 1 }])).toBeNull()
    // Versão futura no metadata (pré-aceite) ou versão antiga (mudou antes da confirmação): nada.
    expect(aceitesDoCadastro([{ documento: 'termos', versao: 2 }, { documento: 'privacidade', versao: 1 }])).toBeNull()
    const docs: Documento[] = DOCUMENTOS.map((d) => (d.id === 'termos' ? { ...d, versao: 2 } : d))
    expect(aceitesDoCadastro([{ documento: 'termos', versao: 1 }, { documento: 'privacidade', versao: 1 }], docs)).toBeNull()
    // Precisa trazer os dois obrigatórios.
    expect(aceitesDoCadastro([{ documento: 'termos', versao: 1 }])).toBeNull()
  })

  it('formata a vigência em DD/MM/AAAA', () => {
    expect(formatarVigencia('2026-12-12')).toBe('12/12/2026')
  })
})

describe('dados da empresa', () => {
  it('padrão: empresa, CNPJ e campos a preencher', () => {
    expect(EMPRESA_PADRAO.razaoSocial).toBe('EMPRESA EXEMPLO LTDA')
    expect(EMPRESA_PADRAO.cnpj).toBe('11222333000181')
    expect(EMPRESA_PADRAO.endereco).toBe('')
    expect(EMPRESA_PADRAO.emailEncarregado).toBe('')
    expect(EMPRESA_PADRAO.desenvolvidoPor).toBe('EMPRESA EXEMPLO LTDA')
    expect(PENDENTE).toBe('[a preencher]')
  })
  it('mostrar troca vazio por [a preencher]', () => {
    expect(mostrar('')).toBe('[a preencher]')
    expect(mostrar('  ')).toBe('[a preencher]')
    expect(mostrar('Rua A, 1')).toBe('Rua A, 1')
  })
  it('formata o CNPJ', () => {
    expect(formatarCnpj('11222333000181')).toBe('11.222.333/0001-81')
    expect(formatarCnpj('123')).toBe('123')
  })
  it('incompleta enquanto faltar endereço ou e-mail do encarregado', () => {
    expect(empresaIncompleta(EMPRESA_PADRAO)).toBe(true)
    expect(empresaIncompleta({ ...EMPRESA_PADRAO, endereco: 'Rua A' })).toBe(true)
    expect(empresaIncompleta({ ...EMPRESA_PADRAO, endereco: 'Rua A', emailEncarregado: 'dpo@x.com' })).toBe(false)
  })
})

describe('cookies', () => {
  it('lê a escolha do cookie', () => {
    expect(COOKIE_ESCOLHA).toBe('cookies_escolha')
    expect(lerEscolhaCookies('a=1; cookies_escolha=aceitos; b=2')).toBe('aceitos')
    expect(lerEscolhaCookies('cookies_escolha=necessarios')).toBe('necessarios')
    expect(lerEscolhaCookies('cookies_escolha=lixo')).toBeNull()
    expect(lerEscolhaCookies('')).toBeNull()
  })
  it('só libera não essenciais com aceite', () => {
    expect(podeUsarCookiesNaoEssenciais('a=1; cookies_escolha=aceitos')).toBe(true)
    expect(podeUsarCookiesNaoEssenciais('cookies_escolha=necessarios')).toBe(false)
    expect(podeUsarCookiesNaoEssenciais('')).toBe(false)
  })
})

describe('links reservados', () => {
  it('nenhum personal pega o link de uma página legal', () => {
    for (const d of DOCUMENTOS) expect(validarSlug(d.id)).toEqual({ ok: false, motivo: 'reservado' })
  })
})
