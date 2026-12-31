import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DOCUMENTOS } from '@/lib/legal/documentos'
import { clienteAnonimo, clienteServico, criarPersonalTeste, criarUsuarioTeste, gerarCpfValido, limparTeste } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>

const s = clienteServico()
const DOCS = [{ documento: 'termos', versao: 1 }, { documento: 'privacidade', versao: 1 }]
let a: Personal
let b: Personal
let admin: Personal
let empresaOriginal: Record<string, unknown> | null = null

beforeAll(async () => {
  a = await criarPersonalTeste()
  b = await criarPersonalTeste()
  admin = await criarPersonalTeste()
  expect((await s.from('papeis').insert({ conta_id: admin.id, papel: 'admin' })).error).toBeNull()
  const { data } = await s.from('empresa_config').select('razao_social, cnpj, endereco, email_encarregado, desenvolvido_por').single()
  empresaOriginal = data
})

afterAll(async () => {
  // Banco compartilhado: devolve os dados da empresa como estavam.
  if (empresaOriginal) await s.from('empresa_config').update(empresaOriginal).eq('id', true)
  await limparTeste()
})

describe('aceites', () => {
  it('registrar_conta com p_docs grava a conta e o aceite versionado juntos', async () => {
    const u = await criarUsuarioTeste()
    const { error } = await u.cliente.rpc('registrar_conta', {
      p_nome: 'Com Aceite', p_cpf: gerarCpfValido(), p_aceite: true, p_personal: true, p_docs: DOCS,
    })
    expect(error).toBeNull()
    const { data } = await u.cliente.from('aceites').select('documento, versao, aceito_em').order('documento')
    expect(data?.map((l) => [l.documento, l.versao])).toEqual([['privacidade', 1], ['termos', 1]])
    expect(data?.[0].aceito_em).toBeTruthy()
    // Chamar de novo (callback + completar) não duplica nem falha.
    const de2 = await u.cliente.rpc('registrar_conta', {
      p_nome: 'Com Aceite', p_cpf: (await s.from('contas').select('cpf').eq('id', u.id).single()).data!.cpf,
      p_aceite: true, p_personal: true, p_docs: DOCS,
    })
    expect(de2.error).toBeNull()
    expect((await u.cliente.from('aceites').select('versao')).data).toHaveLength(2)
  })

  it('lista inválida em registrar_conta não cria a conta', async () => {
    const u = await criarUsuarioTeste()
    const { error } = await u.cliente.rpc('registrar_conta', {
      p_nome: 'Lista Ruim', p_cpf: gerarCpfValido(), p_aceite: true, p_personal: true,
      p_docs: [{ documento: 'Termos!', versao: 1 }],
    })
    expect(error?.message).toContain('ACEITE_INVALIDO')
    expect((await s.from('contas').select('id').eq('id', u.id)).data).toEqual([])
  })

  it('documentos_vigentes no banco é igual a documentos.ts (subir versão exige migração)', async () => {
    const { data, error } = await clienteAnonimo().from('documentos_vigentes').select('documento, versao, vigente_desde, obrigatorio').order('documento')
    expect(error).toBeNull()
    const esperado = DOCUMENTOS
      .map((d) => ({ documento: d.id, versao: d.versao, vigente_desde: d.vigenteDesde, obrigatorio: d.obrigatorio }))
      .sort((x, y) => x.documento.localeCompare(y.documento))
    expect(data).toEqual(esperado)
    // Ninguém além da migração altera.
    expect((await a.cliente.from('documentos_vigentes').update({ versao: 2 }).eq('documento', 'termos').select()).data ?? []).toEqual([])
    expect((await clienteAnonimo().from('documentos_vigentes').insert({ documento: 'novo', versao: 1, vigente_desde: '2026-01-01', obrigatorio: true })).error).not.toBeNull()
    expect((await s.from('documentos_vigentes').select('versao').eq('documento', 'termos').single()).data?.versao).toBe(DOCUMENTOS[0].versao)
  })

  it('aceitar_documentos aceita só a versão vigente: futura e antiga são recusadas', async () => {
    const p = await criarPersonalTeste()
    const vigente = DOCUMENTOS.find((d) => d.id === 'termos')!.versao
    const futura = await p.cliente.rpc('aceitar_documentos', { p_docs: [{ documento: 'termos', versao: vigente + 1 }] })
    expect(futura.error?.message).toContain('ACEITE_INVALIDO')
    const bemFutura = await p.cliente.rpc('aceitar_documentos', { p_docs: [{ documento: 'privacidade', versao: 1000 }] })
    expect(bemFutura.error?.message).toContain('ACEITE_INVALIDO')
    // Versão antiga (com a v1 vigente, a "anterior" é a 0, também recusada).
    const antiga = await p.cliente.rpc('aceitar_documentos', { p_docs: [{ documento: 'termos', versao: vigente - 1 }] })
    expect(antiga.error?.message).toContain('ACEITE_INVALIDO')
    // Documento não obrigatório ou desconhecido.
    expect((await p.cliente.rpc('aceitar_documentos', { p_docs: [{ documento: 'cookies', versao: 1 }] })).error?.message).toContain('ACEITE_INVALIDO')
    expect((await p.cliente.rpc('aceitar_documentos', { p_docs: [{ documento: 'qualquer-coisa', versao: 1 }] })).error?.message).toContain('ACEITE_INVALIDO')
    // Um item ruim recusa a lista inteira.
    expect((await p.cliente.rpc('aceitar_documentos', { p_docs: [...DOCS, { documento: 'termos', versao: vigente + 1 }] })).error?.message).toContain('ACEITE_INVALIDO')
    const { data } = await s.from('aceites').select('documento, versao').eq('conta_id', p.id)
    expect(data?.every((l) => l.versao === vigente)).toBe(true)
    // A vigente é aceita.
    expect((await p.cliente.rpc('aceitar_documentos', { p_docs: DOCS })).error).toBeNull()
  })

  it('registrar_conta recusa versão que não é a vigente e não cria a conta', async () => {
    for (const versao of [2, 1000, 0]) {
      const u = await criarUsuarioTeste()
      const { error } = await u.cliente.rpc('registrar_conta', {
        p_nome: 'Versão Errada', p_cpf: gerarCpfValido(), p_aceite: true, p_personal: true,
        p_docs: [{ documento: 'termos', versao }, { documento: 'privacidade', versao: 1 }],
      })
      expect(error?.message).toContain('ACEITE_INVALIDO')
      expect((await s.from('contas').select('id').eq('id', u.id)).data).toEqual([])
    }
  })

  it('o próprio aceita e lê só os seus; não grava direto', async () => {
    const r = await a.cliente.rpc('aceitar_documentos', { p_docs: DOCS })
    expect(r.error).toBeNull()
    const meus = await a.cliente.from('aceites').select('conta_id, documento, versao')
    expect(meus.data?.some((l) => l.documento === 'termos' && l.versao === 1)).toBe(true)
    expect(meus.data?.every((l) => l.conta_id === a.id)).toBe(true)
    // b não vê os de a.
    const outro = await b.cliente.from('aceites').select('conta_id').eq('conta_id', a.id)
    expect(outro.data).toEqual([])
    // Sem insert, update ou delete direto.
    expect((await a.cliente.from('aceites').insert({ conta_id: a.id, documento: 'termos', versao: 3 })).error).not.toBeNull()
    await a.cliente.from('aceites').update({ versao: 9 }).eq('conta_id', a.id)
    await a.cliente.from('aceites').delete().eq('conta_id', a.id)
    const depois = await s.from('aceites').select('versao').eq('conta_id', a.id).eq('documento', 'termos').order('versao')
    expect(depois.data?.map((l) => l.versao)).toEqual([1])
  })

  it('aceitar_documentos recusa lista inválida', async () => {
    for (const p_docs of [[], {}, [{ documento: 'termos' }], [{ documento: 'termos', versao: 0 }], [{ documento: 'termos', versao: '1' }], [{ documento: 'x y', versao: 1 }]]) {
      const r = await a.cliente.rpc('aceitar_documentos', { p_docs })
      expect(r.error?.message).toContain('ACEITE_INVALIDO')
    }
  })

  it('anônimo não lê nem aceita', async () => {
    const anon = clienteAnonimo()
    const leitura = await anon.from('aceites').select('conta_id')
    expect(leitura.error !== null || (leitura.data ?? []).length === 0).toBe(true)
    expect((await anon.rpc('aceitar_documentos', { p_docs: DOCS })).error).not.toBeNull()
    expect((await anon.rpc('gravar_aceites', { p_conta: a.id, p_docs: DOCS })).error).not.toBeNull()
  })

  it('ninguém chama a função interna gravar_aceites', async () => {
    const r = await b.cliente.rpc('gravar_aceites', { p_conta: a.id, p_docs: DOCS })
    expect(r.error).not.toBeNull()
  })

  it('excluir a conta leva os aceites (cascade)', async () => {
    const p = await criarPersonalTeste()
    expect((await p.cliente.rpc('aceitar_documentos', { p_docs: DOCS })).error).toBeNull()
    expect((await s.auth.admin.deleteUser(p.id)).error).toBeNull()
    expect((await s.from('aceites').select('conta_id').eq('conta_id', p.id)).data).toEqual([])
  })
})

describe('empresa_config', () => {
  it('anônimo e logado leem os dados públicos', async () => {
    const anon = await clienteAnonimo().from('empresa_config').select('razao_social, cnpj, endereco, email_encarregado').single()
    expect(anon.error).toBeNull()
    expect(anon.data?.cnpj).toMatch(/^\d{14}$/)
    const logado = await a.cliente.from('empresa_config').select('razao_social').single()
    expect(logado.error).toBeNull()
  })

  it('ninguém grava direto; quem não é admin não salva pela RPC', async () => {
    expect((await clienteAnonimo().from('empresa_config').update({ razao_social: 'X' }).eq('id', true)).error).not.toBeNull()
    expect((await a.cliente.from('empresa_config').update({ razao_social: 'X' }).eq('id', true)).error).not.toBeNull()
    const args = { p_razao_social: 'Invasora', p_cnpj: '11222333000181', p_endereco: 'x', p_email_encarregado: 'a@b.co', p_desenvolvido_por: 'X' }
    expect((await a.cliente.rpc('admin_salvar_empresa', args)).error?.message).toContain('SEM_PERMISSAO')
    expect((await clienteAnonimo().rpc('admin_salvar_empresa', args)).error).not.toBeNull()
    const { data } = await s.from('empresa_config').select('razao_social').single()
    expect(data?.razao_social).not.toBe('Invasora')
  })

  it('o admin salva; CNPJ e e-mail são conferidos', async () => {
    const ok = await admin.cliente.rpc('admin_salvar_empresa', {
      p_razao_social: ' EMPRESA EXEMPLO LTDA ', p_cnpj: '11.222.333/0001-81',
      p_endereco: 'Rua Teste, 100 - Curitiba/PR', p_email_encarregado: 'DPO@Exemplo.com', p_desenvolvido_por: ' Estúdio Teste ',
    })
    expect(ok.error).toBeNull()
    const { data } = await clienteAnonimo().from('empresa_config').select('razao_social, cnpj, endereco, email_encarregado, desenvolvido_por').single()
    expect(data).toEqual({ razao_social: 'EMPRESA EXEMPLO LTDA', cnpj: '11222333000181', endereco: 'Rua Teste, 100 - Curitiba/PR', email_encarregado: 'dpo@exemplo.com', desenvolvido_por: 'Estúdio Teste' })

    const cnpjRuim = await admin.cliente.rpc('admin_salvar_empresa', { p_razao_social: 'X', p_cnpj: '11222333000182', p_endereco: '', p_email_encarregado: '', p_desenvolvido_por: 'EMPRESA EXEMPLO LTDA' })
    expect(cnpjRuim.error?.message).toContain('CNPJ_INVALIDO')
    const emailRuim = await admin.cliente.rpc('admin_salvar_empresa', { p_razao_social: 'X', p_cnpj: '11222333000181', p_endereco: '', p_email_encarregado: 'sem-arroba', p_desenvolvido_por: 'X' })
    expect(emailRuim.error?.message).toContain('EMPRESA_EMAIL_INVALIDO')
    const devVazio = await admin.cliente.rpc('admin_salvar_empresa', { p_razao_social: 'X', p_cnpj: '11222333000181', p_endereco: '', p_email_encarregado: '', p_desenvolvido_por: ' ' })
    expect(devVazio.error?.message).toContain('EMPRESA_DESENVOLVEDOR_INVALIDO')
    // Vazios são aceitos (a página mostra "[a preencher]").
    const vazios = await admin.cliente.rpc('admin_salvar_empresa', { p_razao_social: 'EMPRESA EXEMPLO LTDA', p_cnpj: '11222333000181', p_endereco: '', p_email_encarregado: '', p_desenvolvido_por: 'EMPRESA EXEMPLO LTDA' })
    expect(vazios.error).toBeNull()
  })
})
