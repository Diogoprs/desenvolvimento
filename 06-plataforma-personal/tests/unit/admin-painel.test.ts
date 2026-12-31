import { describe, expect, it } from 'vitest'
import { celulaCsv, gerarCsv, linhasCsvAlunos, linhasCsvPersonais, nomeArquivoCsv } from '@/lib/admin/csv'
import { lerFiltrosAlunos, lerFiltrosPersonais, paraQuery, POR_PAGINA, totalPaginas } from '@/lib/admin/filtros'

describe('CSV do admin', () => {
  it('começa com BOM, separa por ponto e vírgula e termina linhas com CRLF', () => {
    const csv = gerarCsv(['Nome', 'Cidade'], [['Ana', 'Curitiba'], ['Bia', null]])
    expect(csv.startsWith('﻿')).toBe(true)
    expect(csv.slice(1)).toBe('Nome;Cidade\r\nAna;Curitiba\r\nBia;\r\n')
  })

  it('põe aspas quando há separador, aspas ou quebra de linha', () => {
    expect(celulaCsv('a;b')).toBe('"a;b"')
    expect(celulaCsv('diz "oi"')).toBe('"diz ""oi"""')
    expect(celulaCsv('linha\nnova')).toBe('"linha\nnova"')
    expect(celulaCsv(12)).toBe('12')
    expect(celulaCsv(true)).toBe('Sim')
    expect(celulaCsv(false)).toBe('Não')
  })

  it('neutraliza fórmulas (=, +, -, @) para o Excel não executar nada', () => {
    expect(celulaCsv('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`)
    expect(celulaCsv('+5511')).toBe("'+5511")
    expect(celulaCsv('-1')).toBe("'-1")
    expect(celulaCsv('@soma')).toBe("'@soma")
  })

  it('nome do arquivo com o tipo e a data', () => {
    expect(nomeArquivoCsv('personais', '2026-12-12')).toBe('personais-2026-12-12.csv')
  })

  it('a planilha de personais só usa o CPF mascarado', () => {
    const { cabecalho, linhas } = linhasCsvPersonais(
      [{
        id: 'x', nome: 'Ana', cpf_mascarado: '***.456.789-**', slug: 'ana', cidade: 'Curitiba', uf: 'PR',
        cref_status: 'verificado', cref_numero: '123456-G', cref_uf: 'PR', plano_em_vigor: 'plano2', faixa_plano: 'plano2',
        valido_ate: '2026-12-31', publicado: true, despublicado_admin: false, situacao_cadastro: 'ativo',
        criado_em: '2026-11-01T12:00:00Z',
        // Mesmo que algo traga o CPF completo, a planilha não usa.
        cpf: '12345678909',
      } as never],
      (id) => ({ plano2: 'Plano 2' })[id] ?? id,
    )
    expect(cabecalho).toContain('CPF (mascarado)')
    const texto = JSON.stringify(linhas)
    expect(texto).toContain('***.456.789-**')
    expect(texto).not.toContain('12345678909')
    expect(linhas[0]).toEqual([
      'Ana', '***.456.789-**', '/ana', 'Curitiba', 'PR', 'Ativo', true, 'CREF verificado', '123456-G/PR', 'Plano 2', '31/12/2026', '01/11/2026',
    ])
  })

  it('a planilha de alunos mostra o personal e os outros personais da mesma pessoa', () => {
    const { cabecalho, linhas } = linhasCsvAlunos([{
      nome: 'Bia', personal_nome: 'Ana', personal_slug: 'ana', arquivado: true,
      criado_em: '2026-12-02T03:00:00Z', outros_personais: ['Caio', 'Duda'],
    }])
    expect(cabecalho).toEqual(['Aluno', 'Personal', 'Link do personal', 'Situação', 'Também aluno de', 'Cadastrado em'])
    expect(linhas[0]).toEqual(['Bia', 'Ana', '/ana', 'Arquivado', 'Caio, Duda', '02/12/2026'])
  })
})

describe('filtros das listas do admin', () => {
  it('lê os filtros de personais e descarta valores inválidos', () => {
    expect(lerFiltrosPersonais({ q: ' ana ', situacao: 'ativo', plano: 'plano2', cidade: 'Curi', pagina: '3' }))
      .toEqual({ q: 'ana', situacao: 'ativo', plano: 'plano2', cidade: 'Curi', pagina: 3 })
    expect(lerFiltrosPersonais({ situacao: 'xyz', plano: 'DROP;', pagina: '-2' }))
      .toEqual({ q: '', situacao: '', plano: '', cidade: '', pagina: 1 })
    expect(lerFiltrosPersonais({ q: ['a', 'b'], plano: 'mes_gratis' }).plano).toBe('mes_gratis')
    expect(lerFiltrosPersonais({ q: 'x'.repeat(200) }).q).toHaveLength(80)
  })

  it('lê os filtros de alunos', () => {
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e'
    expect(lerFiltrosAlunos({ q: 'bia', personal: id, situacao: 'arquivado', pagina: '2' }))
      .toEqual({ q: 'bia', personal: id, situacao: 'arquivado', pagina: 2 })
    expect(lerFiltrosAlunos({ personal: 'nao-e-uuid', situacao: 'outra' }))
      .toEqual({ q: '', personal: '', situacao: '', pagina: 1 })
  })

  it('monta a query sem campos vazios e sem a página 1', () => {
    expect(paraQuery({ q: 'ana', situacao: '', plano: 'plano1', cidade: '', pagina: 1 })).toBe('?q=ana&plano=plano1')
    expect(paraQuery({ q: '', situacao: '', plano: '', cidade: '', pagina: 1 })).toBe('')
    expect(paraQuery({ q: 'a b', pagina: 1 }, { pagina: 2 })).toBe('?q=a+b&pagina=2')
  })

  it('páginas de 50', () => {
    expect(POR_PAGINA).toBe(50)
    expect(totalPaginas(0)).toBe(1)
    expect(totalPaginas(50)).toBe(1)
    expect(totalPaginas(51)).toBe(2)
  })
})
