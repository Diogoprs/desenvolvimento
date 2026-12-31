import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { clienteAnonimo, clienteServico, criarPersonalTeste, forcarPlanoGratis, limparTeste } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>

const s = clienteServico()
const slug = `adm-${Date.now().toString(36)}`
let admin: Personal
let p: Personal
let comum: Personal

beforeAll(async () => {
  admin = await criarPersonalTeste()
  p = await criarPersonalTeste()
  comum = await criarPersonalTeste()
  expect((await s.from('papeis').insert({ conta_id: admin.id, papel: 'admin' })).error).toBeNull()
  expect((await s.from('personais').update({ slug, publicado: true, cidade: 'Curitiba' }).eq('id', p.id)).error).toBeNull()
})

afterAll(async () => {
  // O banco de desenvolvimento é compartilhado: devolve o plano1 ao valor original.
  await s.from('planos').update({ limite: 20, preco: 30, ativo: true }).eq('id', 'plano1')
  await s.from('planos').update({ limite: 10, preco: 0, ativo: true }).eq('id', 'gratis')
  await s.from('planos').update({ ativo: true }).eq('id', 'plano3')
  await limparTeste()
})

describe('RPCs do admin', () => {
  it('quem não é admin recebe erro em todas', async () => {
    const c = comum.cliente
    const erros = await Promise.all([
      c.rpc('admin_personais', { p_busca: null, p_situacao: null }),
      c.rpc('aprovar_cadastro', { p_personal: p.id }),
      c.rpc('desaprovar_cadastro', { p_personal: p.id, p_motivo: 'x' }),
      c.rpc('desativar_cadastro', { p_personal: p.id, p_motivo: 'x' }),
      c.rpc('reativar_cadastro', { p_personal: p.id }),
      c.rpc('admin_salvar_plano', { p_id: 'plano1', p_limite: 1, p_preco: 1, p_ativo: true }),
      c.rpc('admin_assinaturas'),
      c.rpc('admin_cobrancas'),
    ])
    for (const r of erros) expect(r.error?.message).toContain('SEM_PERMISSAO')
    const anon = await clienteAnonimo().rpc('admin_personais', { p_busca: null, p_situacao: null })
    expect(anon.error).not.toBeNull()
  })

  it('admin_personais busca por nome ou link e mostra o plano em vigor', async () => {
    await s.from('contas').update({ nome: 'Zeferina Buscável' }).eq('id', p.id)
    const porNome = await admin.cliente.rpc('admin_personais', { p_busca: 'zeferina bus', p_situacao: null })
    expect(porNome.error).toBeNull()
    const linha = (porNome.data as { id: string; plano_em_vigor: string; slug: string; publicado: boolean }[]).find((l) => l.id === p.id)
    expect(linha?.slug).toBe(slug)
    expect(linha?.publicado).toBe(true)
    expect(linha?.plano_em_vigor).toBe('plano3') // primeiro mês livre
    const porSlug = await admin.cliente.rpc('admin_personais', { p_busca: slug, p_situacao: null })
    expect((porSlug.data as { id: string }[]).map((l) => l.id)).toEqual([p.id])
    const nenhum = await admin.cliente.rpc('admin_personais', { p_busca: '%', p_situacao: null })
    expect((nenhum.data as unknown[]).length).toBe(0) // o % não é curinga
    await forcarPlanoGratis(p.id)
    const depois = await admin.cliente.rpc('admin_personais', { p_busca: slug, p_situacao: null })
    expect((depois.data as { plano_em_vigor: string }[])[0].plano_em_vigor).toBe('gratis')
  })

  it('desativar tira a página do ar, o personal não religa, reativar devolve', async () => {
    const motivoVazio = await admin.cliente.rpc('desativar_cadastro', { p_personal: p.id, p_motivo: '  ' })
    expect(motivoVazio.error?.message).toContain('MOTIVO_OBRIGATORIO')
    expect((await admin.cliente.rpc('desativar_cadastro', { p_personal: p.id, p_motivo: 'Denúncia' })).error).toBeNull()
    expect((await clienteAnonimo().rpc('perfil_publico', { p_slug: slug })).data).toBeNull()
    const religar = await p.cliente.rpc('publicar_perfil') // desativado não se reativa sozinho
    expect(religar.error?.message).toContain('CADASTRO_DESATIVADO')
    expect((await clienteAnonimo().rpc('perfil_publico', { p_slug: slug })).data).toBeNull()
    const linha = (await admin.cliente.rpc('admin_personais', { p_busca: slug, p_situacao: 'desativado' })).data as
      { id: string; situacao_motivo: string }[]
    expect(linha.map((l) => [l.id, l.situacao_motivo])).toEqual([[p.id, 'Denúncia']])
    expect((await admin.cliente.rpc('reativar_cadastro', { p_personal: p.id })).error).toBeNull()
    expect((await clienteAnonimo().rpc('perfil_publico', { p_slug: slug })).data).not.toBeNull()
    const sumido = await admin.cliente.rpc('reativar_cadastro', { p_personal: '00000000-0000-0000-0000-000000000000' })
    expect(sumido.error?.message).toContain('PERSONAL_NAO_ENCONTRADO')
  })

  it('as RPCs antigas despublicar/republicar não existem mais', async () => {
    expect((await admin.cliente.rpc('admin_despublicar', { p_personal: p.id, p_motivo: 'x' })).error).not.toBeNull()
    expect((await admin.cliente.rpc('admin_republicar', { p_personal: p.id })).error).not.toBeNull()
  })

  it('admin_salvar_plano muda o limite e o preço, mas não o preco_contratado', async () => {
    expect((await s.from('assinaturas').upsert({
      personal_id: p.id, plano_id: 'plano1', preco_contratado: 30, valido_ate: '2999-01-01',
    })).error).toBeNull()
    const lim = async () => (await p.cliente.rpc('limite_atual', { p_personal: p.id })).data
    expect(await lim()).toBe(20)
    const r = await admin.cliente.rpc('admin_salvar_plano', { p_id: 'plano1', p_limite: 22, p_preco: 35, p_ativo: true })
    expect(r.error).toBeNull()
    expect(await lim()).toBe(22)
    const { data } = await s.from('assinaturas').select('preco_contratado').eq('personal_id', p.id).single()
    expect(Number(data!.preco_contratado)).toBe(30)
    const { data: pl } = await s.from('planos').select('preco').eq('id', 'plano1').single()
    expect(Number(pl!.preco)).toBe(35)
  })

  it('admin_salvar_plano valida os dados', async () => {
    const chama = (id: string, l: number, pr: number, a: boolean) =>
      admin.cliente.rpc('admin_salvar_plano', { p_id: id, p_limite: l, p_preco: pr, p_ativo: a })
    expect((await chama('plano1', 0, 30, true)).error?.message).toContain('PLANO_DADOS_INVALIDOS')
    expect((await chama('plano1', 10, -1, true)).error?.message).toContain('PLANO_DADOS_INVALIDOS')
    expect((await chama('gratis', 10, 10, true)).error?.message).toContain('PLANO_GRATIS_FIXO')
    expect((await chama('gratis', 10, 0, false)).error?.message).toContain('PLANO_GRATIS_FIXO')
    expect((await chama('gratis', 9, 0, true)).error?.message).toContain('PLANO_GRATIS_LIMITE_MINIMO')
    expect((await chama('gratis', 0, 0, true)).error?.message).toContain('PLANO_DADOS_INVALIDOS')
    expect((await chama('plano3', 10, 0, false)).error?.message).toContain('PLANO_NAO_DESATIVAVEL')
    expect((await chama('plano2', 10, -0.01, true)).error?.message).toContain('PLANO_DADOS_INVALIDOS')
    expect((await chama('inexistente', 5, 10, true)).error?.message).toContain('PLANO_NAO_ENCONTRADO')
  })

  it('admin_assinaturas e admin_cobrancas listam, com a paga fora do ciclo primeiro', async () => {
    const ids = [`pay_adm_${Date.now()}_a`, `pay_adm_${Date.now()}_b`]
    const base = { personal_id: p.id, tipo: 'troca', plano_id: 'plano1', valor: 5, vencimento: '2026-12-01', pago_em: null }
    expect((await s.from('cobrancas').insert([
      { ...base, id: ids[0], status: 'PAGA', vencimento: '2026-12-10' },
      { ...base, id: ids[1], status: 'PAGA_FORA_DO_CICLO' },
    ])).error).toBeNull()
    const a = await admin.cliente.rpc('admin_assinaturas')
    expect((a.data as { personal_id: string }[]).some((l) => l.personal_id === p.id)).toBe(true)
    const c = await admin.cliente.rpc('admin_cobrancas')
    expect(c.error).toBeNull()
    const propias = (c.data as { id: string; status: string }[]).filter((l) => ids.includes(l.id))
    expect(propias.map((l) => l.id)).toEqual([ids[1], ids[0]])
  })
})
