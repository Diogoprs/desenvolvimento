import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { clienteAnonimo, clienteServico, clienteServicoSemLimite, criarPersonalTeste, limparTeste } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>

afterAll(async () => {
  await limparTeste()
})

const DIA = 86_400_000
const servico = clienteServico()

/** Data (AAAA-MM-DD) em São Paulo, deslocada em `dias` a partir de agora. */
function dataSP(dias = 0): string {
  return new Date(Date.now() + dias * DIA).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
}

async function cadastradoHa(p: Personal, dias: number) {
  const r = await servico.from('contas').update({ criado_em: new Date(Date.now() - dias * DIA).toISOString() }).eq('id', p.id)
  expect(r.error).toBeNull()
}

async function assinar(p: Personal, plano: string, validoAte: string) {
  const r = await servico.from('assinaturas').upsert({
    personal_id: p.id, plano_id: plano, preco_contratado: 40, valido_ate: validoAte,
  })
  expect(r.error).toBeNull()
}

async function limite(c: SupabaseClient, p: Personal): Promise<number | null> {
  const r = await c.rpc('limite_atual', { p_personal: p.id })
  expect(r.error).toBeNull()
  return r.data as number | null
}

describe('limite_atual com assinaturas e primeiro mês livre', () => {
  let p: Personal
  beforeAll(async () => {
    p = await criarPersonalTeste()
  })

  it('conta nova (primeiro mês livre) tem limite 50', async () => {
    expect(await limite(p.cliente, p)).toBe(50)
  })

  it('1 mês e 1 dia depois, sem assinatura: limite 10 e itens além dos 10 mais antigos bloqueados', async () => {
    await cadastradoHa(p, 33)
    expect(await limite(p.cliente, p)).toBe(10)
    const base = Date.parse('2026-01-01T00:00:00Z')
    const lote = Array.from({ length: 12 }, (_, i) => ({
      personal_id: p.id, storage_path: `${p.id}/m-${i}.jpg`, criado_em: new Date(base + i * 60_000).toISOString(),
    }))
    expect((await clienteServicoSemLimite().from('fotos').insert(lote)).error).toBeNull()
    const { data } = await p.cliente.from('fotos_status').select('liberado').eq('personal_id', p.id).order('criado_em')
    expect(data!.map((f) => f.liberado)).toEqual([true, true, true, true, true, true, true, true, true, true, false, false])
    await servico.from('fotos').delete().eq('personal_id', p.id)
  })

  it('plano2 válido (valido_ate = hoje) dá limite 30; vencido há 4 dias (passou o prazo para regularizar) volta para 10 e a 11ª foto falha', async () => {
    await cadastradoHa(p, 40)
    await assinar(p, 'plano2', dataSP())
    expect(await limite(p.cliente, p)).toBe(30)
    await assinar(p, 'plano2', dataSP(-4))
    expect(await limite(p.cliente, p)).toBe(10)
    for (let i = 1; i <= 10; i++) {
      const r = await p.cliente.from('fotos').insert({ personal_id: p.id, storage_path: `${p.id}/v${i}.jpg` })
      expect(r.error).toBeNull()
    }
    const sexta = await p.cliente.from('fotos').insert({ personal_id: p.id, storage_path: `${p.id}/v11.jpg` })
    expect(sexta.error?.message).toContain('LIMITE_PLANO:fotos')
    await servico.from('fotos').delete().eq('personal_id', p.id)
  })

  it('plano1 pago durante a experiência mantém 50 até o fim dela, depois vale 20', async () => {
    await cadastradoHa(p, 5)
    await assinar(p, 'plano1', dataSP(30))
    expect(await limite(p.cliente, p)).toBe(50)
    await cadastradoHa(p, 40)
    expect(await limite(p.cliente, p)).toBe(20)
  })

  it('o ciclo de alterações usa valido_ate menos 1 mês com assinatura vigente', async () => {
    await assinar(p, 'plano1', dataSP(10))
    const r = await p.cliente.rpc('inicio_ciclo_atual', { p_personal: p.id })
    expect(r.error).toBeNull()
    const esperado = new Date(`${dataSP(10)}T00:00:00-03:00`)
    esperado.setMonth(esperado.getMonth() - 1)
    const dif = Math.abs(new Date(r.data as string).getTime() - esperado.getTime())
    expect(dif).toBeLessThanOrEqual(DIA) // tolera mês curto
  })
})

describe('segurança das tabelas de assinatura', () => {
  let p: Personal
  let outro: Personal
  beforeAll(async () => {
    p = await criarPersonalTeste()
    outro = await criarPersonalTeste()
    await assinar(p, 'plano1', dataSP(10))
  })

  it('o personal lê a própria assinatura mas não vê a de outro', async () => {
    const a = await p.cliente.from('assinaturas').select('plano_id')
    expect(a.data).toEqual([{ plano_id: 'plano1' }])
    const b = await outro.cliente.from('assinaturas').select('plano_id')
    expect(b.data).toEqual([])
  })

  it('o personal não consegue escrever em assinaturas, cobrancas nem eventos_asaas', async () => {
    const up = await p.cliente.from('assinaturas').update({ plano_id: 'plano3' }).eq('personal_id', p.id)
    expect(up.error).not.toBeNull()
    const ins = await outro.cliente.from('assinaturas').insert({ personal_id: outro.id, plano_id: 'plano3', preco_contratado: 0, valido_ate: dataSP(30) })
    expect(ins.error).not.toBeNull()
    const cob = await p.cliente.from('cobrancas').insert({ id: 'x', personal_id: p.id, tipo: 'troca', plano_id: 'plano2', valor: 1, vencimento: dataSP(), status: 'PENDING' })
    expect(cob.error).not.toBeNull()
    const ev = await p.cliente.from('eventos_asaas').select('id')
    expect(ev.error).not.toBeNull()
    const { data } = await servico.from('assinaturas').select('plano_id').eq('personal_id', p.id).single()
    expect(data!.plano_id).toBe('plano1')
  })
})

describe('reservar_assinatura (serializa o assinar por personal)', () => {
  let p: Personal
  beforeAll(async () => {
    p = await criarPersonalTeste()
  })

  const reservar = (c: SupabaseClient) => c.rpc('reservar_assinatura', { p_personal: p.id, p_plano: 'plano1', p_preco: 30 })

  it('só o service role executa; o personal e o anônimo não', async () => {
    expect((await reservar(p.cliente)).error).not.toBeNull()
    expect((await reservar(clienteAnonimo())).error).not.toBeNull()
  })

  it('a primeira chamada reserva, a segunda (ao mesmo tempo) encontra a reserva', async () => {
    const [a, b] = await Promise.all([reservar(servico), reservar(servico)])
    expect([a.data, b.data].sort()).toEqual(['ocupado', 'ok'])
    const { data } = await servico.from('assinaturas').select('valido_ate, reservado_em').eq('personal_id', p.id).single()
    expect(data!.valido_ate).toBeNull()
    expect(data!.reservado_em).not.toBeNull()
    // sem valido_ate a linha reservada não muda o limite (segue o mês livre)
    expect(await limite(p.cliente, p)).toBe(50)
  })

  it('reserva solta pode ser refeita; com assinatura no Asaas devolve existente', async () => {
    expect((await servico.from('assinaturas').update({ reservado_em: null }).eq('personal_id', p.id)).error).toBeNull()
    expect((await reservar(servico)).data).toBe('ok')
    expect((await servico.from('assinaturas').update({ reservado_em: null, asaas_subscription_id: 'sub_teste' }).eq('personal_id', p.id)).error).toBeNull()
    expect((await reservar(servico)).data).toBe('existente')
  })

  it('o anônimo não consulta limite_atual de um personal', async () => {
    const r = await clienteAnonimo().rpc('limite_atual', { p_personal: p.id })
    expect(r.error).not.toBeNull()
  })

  it('cobrancas guarda o ciclo da taxa de troca; a renovação acha só as taxas abertas de ciclos anteriores', async () => {
    const antigo = dataSP(10)
    const novo = dataSP(40)
    const base = { personal_id: p.id, tipo: 'troca', plano_id: 'plano3', valor: 5.33, vencimento: dataSP() }
    const ins = await servico.from('cobrancas').upsert([
      { ...base, id: `t_antiga_${p.id}`, status: 'PENDENTE', ciclo_valido_ate: antigo },
      { ...base, id: `t_nova_${p.id}`, status: 'PENDENTE', ciclo_valido_ate: novo },
      { ...base, id: `t_paga_${p.id}`, status: 'PAGA', ciclo_valido_ate: antigo },
    ])
    expect(ins.error).toBeNull()
    // mesma consulta de trocasEmAberto na rota do webhook
    const abertas = await servico.from('cobrancas').select('id').eq('personal_id', p.id).eq('tipo', 'troca')
      .in('status', ['PENDENTE', 'VENCIDA']).or(`ciclo_valido_ate.is.null,ciclo_valido_ate.lt.${novo}`)
    expect(abertas.error).toBeNull()
    expect(abertas.data).toEqual([{ id: `t_antiga_${p.id}` }])
    // marcarCobrancaCancelada não sobrescreve uma cobrança já paga
    const canc = await servico.from('cobrancas').update({ status: 'CANCELADA' }).in('id', [`t_antiga_${p.id}`, `t_paga_${p.id}`]).in('status', ['PENDENTE', 'VENCIDA'])
    expect(canc.error).toBeNull()
    const { data } = await servico.from('cobrancas').select('id, status').eq('personal_id', p.id).order('id')
    expect(data).toEqual([
      { id: `t_antiga_${p.id}`, status: 'CANCELADA' },
      { id: `t_nova_${p.id}`, status: 'PENDENTE' },
      { id: `t_paga_${p.id}`, status: 'PAGA' },
    ])
  })
})
