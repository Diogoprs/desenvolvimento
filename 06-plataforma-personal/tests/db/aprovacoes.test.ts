// Tela Aprovações (migração 0039): contagem, fila e detalhe com prévia, só para o admin.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomBytes } from 'node:crypto'
import { clienteAnonimo, clienteServico, criarPersonalTeste, limparTeste } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>

const s = clienteServico()
const sufixo = randomBytes(3).toString('hex')
let admin: Personal
let analise: Personal
let comum: Personal

beforeAll(async () => {
  admin = await criarPersonalTeste()
  analise = await criarPersonalTeste()
  comum = await criarPersonalTeste()
  expect((await s.from('papeis').insert({ conta_id: admin.id, papel: 'admin' })).error).toBeNull()
  expect((await s.from('personais').update({
    slug: `apr-${sufixo}`, sobre: 'Sobre secreto até aprovar.', situacao_cadastro: 'em_analise',
    analise_pedida_em: new Date().toISOString(),
  }).eq('id', analise.id)).error).toBeNull()
  expect((await s.from('academias').insert({ personal_id: analise.id, nome: 'Academia da Prévia' })).error).toBeNull()
})

afterAll(async () => {
  await limparTeste()
})

describe('admin: aprovações', () => {
  it('quem não é admin (personal, anônimo) não conta, não lista e não vê o detalhe', async () => {
    for (const c of [comum.cliente, clienteAnonimo()]) {
      expect((await c.rpc('admin_contagem_aprovacoes')).error).not.toBeNull()
      expect((await c.rpc('admin_fila_aprovacoes')).error).not.toBeNull()
      expect((await c.rpc('admin_cadastro_detalhe', { p_personal: analise.id })).error).not.toBeNull()
    }
  })

  it('o admin conta e lista quem está em análise', async () => {
    const n = await admin.cliente.rpc('admin_contagem_aprovacoes')
    expect(n.error).toBeNull()
    expect(n.data).toBeGreaterThanOrEqual(1)
    const fila = await admin.cliente.rpc('admin_fila_aprovacoes')
    expect(fila.error).toBeNull()
    const ids = (fila.data as { id: string }[]).map((f) => f.id)
    expect(ids).toContain(analise.id)
    expect(ids).not.toContain(comum.id)
  })

  it('o detalhe traz a prévia mesmo em análise, quando a leitura pública devolve nada', async () => {
    const pub = await clienteAnonimo().rpc('perfil_publico', { p_slug: `apr-${sufixo}` })
    expect(pub.data).toBeNull()
    const d = await admin.cliente.rpc('admin_cadastro_detalhe', { p_personal: analise.id })
    expect(d.error).toBeNull()
    expect(d.data.situacao_cadastro).toBe('em_analise')
    expect(d.data.previa.sobre).toBe('Sobre secreto até aprovar.')
    expect(d.data.previa.academias).toEqual([{ nome: 'Academia da Prévia', endereco: null }])
    expect(Array.isArray(d.data.faltando)).toBe(true)
  })

  it('um id que não existe devolve nulo', async () => {
    const d = await admin.cliente.rpc('admin_cadastro_detalhe', { p_personal: '00000000-0000-0000-0000-000000000000' })
    expect(d.error).toBeNull()
    expect(d.data).toBeNull()
  })
})
