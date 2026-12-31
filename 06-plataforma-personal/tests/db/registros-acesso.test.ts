import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { clienteAnonimo, clienteServico, criarPersonalTeste, limparTeste } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>

const s = clienteServico()
let p: Personal

beforeAll(async () => {
  p = await criarPersonalTeste()
})

afterAll(async () => {
  await limparTeste()
})

describe('registros_acesso (Marco Civil, art. 15)', () => {
  it('o servidor (service_role) grava; IP inválido é recusado pelo tipo inet', async () => {
    const ok = await s.from('registros_acesso').insert({ conta_id: p.id, evento: 'login', ip: '203.0.113.7', user_agent: 'Teste/1.0' }).select('id, em').single()
    expect(ok.error).toBeNull()
    expect(ok.data?.em).toBeTruthy()
    expect((await s.from('registros_acesso').insert({ conta_id: p.id, evento: 'login', ip: 'não é ip' })).error).not.toBeNull()
    expect((await s.from('registros_acesso').insert({ conta_id: p.id, evento: 'outro' })).error).not.toBeNull()
    expect((await s.from('registros_acesso').insert({ conta_id: p.id, evento: 'logout', ip: null, user_agent: null })).error).toBeNull()
  })

  it('o navegador não lê nem grava (nem o próprio, nem o anônimo)', async () => {
    const anon = clienteAnonimo()
    for (const c of [anon, p.cliente]) {
      const leitura = await c.from('registros_acesso').select('id')
      expect(leitura.error !== null || (leitura.data ?? []).length === 0).toBe(true)
      expect((await c.from('registros_acesso').insert({ conta_id: p.id, evento: 'login' })).error).not.toBeNull()
    }
    // O que já existe continua lá (sem update ou delete pelo cliente).
    await p.cliente.from('registros_acesso').delete().eq('conta_id', p.id)
    const { data } = await s.from('registros_acesso').select('id').eq('conta_id', p.id)
    expect((data ?? []).length).toBeGreaterThan(0)
  })

  it('expurgar_registros_acesso apaga só o que tem mais de 6 meses e só a service_role chama', async () => {
    const conta = randomUUID()
    const velho = new Date(Date.now() - 200 * 86_400_000).toISOString()
    const recente = new Date(Date.now() - 150 * 86_400_000).toISOString()
    const ins = await s.from('registros_acesso').insert([
      { conta_id: conta, evento: 'login', em: velho },
      { conta_id: conta, evento: 'logout', em: recente },
    ])
    expect(ins.error).toBeNull()

    expect((await clienteAnonimo().rpc('expurgar_registros_acesso')).error).not.toBeNull()
    expect((await p.cliente.rpc('expurgar_registros_acesso')).error).not.toBeNull()

    const r = await s.rpc('expurgar_registros_acesso')
    expect(r.error).toBeNull()
    expect(r.data).toBeGreaterThanOrEqual(1)
    const { data } = await s.from('registros_acesso').select('evento').eq('conta_id', conta)
    expect(data).toEqual([{ evento: 'logout' }])
    await s.from('registros_acesso').delete().eq('conta_id', conta)
  })
})
