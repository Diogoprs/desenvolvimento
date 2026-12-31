// 3 dias para regularizar, trava da taxa de descida, tentativas de cobrança e resolução manual das
// pendências no Asaas, contra o banco de desenvolvimento.
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { depsReais } from '@/lib/asaas/deps-reais'
import { processarEventoAsaas, type DepsWebhook, type EventoAsaas } from '@/lib/asaas/webhook'
import { somarUmMes } from '@/lib/planos/ciclo'
import { reprocessarPendencias } from '@/lib/asaas/pendencias'
import { depsPendenciasReais } from '@/lib/asaas/pendencias-servidor'
import { clienteAnonimo, clienteServico, clienteServicoSemLimite, criarPersonalTeste, forcarPlanoGratis, limparTeste } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>

const s = clienteServico()
const DIA = 86_400_000
const dataSP = (dias = 0) => new Date(Date.now() + dias * DIA).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
const sufixo = `${Date.now()}`
const pendencias: string[] = []

afterAll(async () => {
  if (pendencias.length) await s.from('pendencias_asaas').delete().in('asaas_id', pendencias)
  await limparTeste()
})

async function limite(p: Personal): Promise<number> {
  const r = await p.cliente.rpc('limite_atual', { p_personal: p.id })
  expect(r.error).toBeNull()
  return r.data as number
}

describe('limite_atual nos 3 dias para regularizar', () => {
  let p: Personal
  beforeAll(async () => {
    p = await criarPersonalTeste()
    await forcarPlanoGratis(p.id)
  })

  it('vencido há 1, 2 e 3 dias: continua no plano pago (30); no D+4, grátis (10)', async () => {
    for (const [dias, esperado] of [[0, 30], [-1, 30], [-2, 30], [-3, 30], [-4, 10], [-10, 10]] as const) {
      expect((await s.from('assinaturas').upsert({ personal_id: p.id, plano_id: 'plano2', preco_contratado: 40, valido_ate: dataSP(dias) })).error).toBeNull()
      expect(await limite(p)).toBe(esperado)
    }
  })

  it('na tolerância os itens acima do grátis continuam liberados; no D+4 ficam bloqueados os mais novos', async () => {
    const base = Date.parse('2026-01-01T00:00:00Z')
    const lote = Array.from({ length: 12 }, (_, i) => ({
      personal_id: p.id, nome: `Academia ${i}`, criado_em: new Date(base + i * 60_000).toISOString(),
    }))
    expect((await clienteServicoSemLimite().from('academias').insert(lote)).error).toBeNull()
    const ids = ((await s.from('academias').select('id, criado_em').eq('personal_id', p.id).order('criado_em')).data ?? []) as { id: string; criado_em: string }[]
    const liberado = async () => {
      const r = await p.cliente.rpc('item_liberado', { p_personal: p.id, p_item: 'academias', p_criado: ids[11].criado_em, p_id: ids[11].id })
      expect(r.error).toBeNull()
      return r.data as boolean
    }
    await s.from('assinaturas').update({ valido_ate: dataSP(-3) }).eq('personal_id', p.id)
    expect(await liberado()).toBe(true)
    await s.from('assinaturas').update({ valido_ate: dataSP(-4) }).eq('personal_id', p.id)
    expect(await liberado()).toBe(false)
    await s.from('academias').delete().eq('personal_id', p.id)
  })

  it('descida paga agendada (plano_proximo_desde) vale a partir da data, também na tolerância', async () => {
    expect((await s.from('assinaturas').upsert({
      personal_id: p.id, plano_id: 'plano3', preco_contratado: 50, valido_ate: dataSP(-1),
      plano_proximo: 'plano1', preco_proximo: 30, plano_proximo_desde: dataSP(0),
    })).error).toBeNull()
    expect(await limite(p)).toBe(20)
    await s.from('assinaturas').update({ plano_proximo: null, preco_proximo: null, plano_proximo_desde: null }).eq('personal_id', p.id)
  })
})

describe('reservar_troca (trava da taxa de descida)', () => {
  it('a primeira chamada reserva; a segunda, em 2 minutos, não; só a service_role chama', async () => {
    const p = await criarPersonalTeste()
    expect((await s.from('assinaturas').upsert({ personal_id: p.id, plano_id: 'plano2', preco_contratado: 40, valido_ate: dataSP(10) })).error).toBeNull()
    const [a, b] = await Promise.all([s.rpc('reservar_troca', { p_personal: p.id }), s.rpc('reservar_troca', { p_personal: p.id })])
    expect([a.data, b.data].sort()).toEqual([false, true])
    expect((await p.cliente.rpc('reservar_troca', { p_personal: p.id })).error).not.toBeNull()
    await s.from('assinaturas').update({ troca_reservada_em: null }).eq('personal_id', p.id)
    expect((await s.rpc('reservar_troca', { p_personal: p.id })).data).toBe(true)
  })
})

describe('tentativas_cobranca e candidatos da rotina diária', () => {
  let p: Personal
  beforeAll(async () => {
    p = await criarPersonalTeste()
    expect((await s.from('assinaturas').upsert({ personal_id: p.id, plano_id: 'plano1', preco_contratado: 30, valido_ate: dataSP(3) })).error).toBeNull()
  })

  it('uma linha por personal, ciclo e etapa (idempotente)', async () => {
    const linha = { personal_id: p.id, ciclo: dataSP(3), etapa: 'D-3', dia: dataSP(), meio: 'lembrete' }
    expect((await s.from('tentativas_cobranca').insert(linha)).error).toBeNull()
    const repetida = await s.from('tentativas_cobranca').upsert(linha, { onConflict: 'personal_id,ciclo,etapa', ignoreDuplicates: true }).select('id')
    expect(repetida.error).toBeNull()
    expect(repetida.data).toEqual([])
    expect((await s.from('tentativas_cobranca').insert(linha)).error).not.toBeNull()
  })

  it('o personal e o anônimo não leem nem gravam; as barreiras estão lá', async () => {
    expect((await p.cliente.from('tentativas_cobranca').select('id')).error).not.toBeNull()
    expect((await clienteAnonimo().from('tentativas_cobranca').select('id')).error).not.toBeNull()
    const sem = await s.rpc('tabelas_sem_barreira')
    expect(sem.data).toEqual([])
  })

  it('candidatos: vencimento de hoje - 3 a hoje + 3, com o e-mail da conta; só a service_role', async () => {
    const r = await s.rpc('cobranca_diaria_candidatos', { p_hoje: dataSP() })
    expect(r.error).toBeNull()
    const meu = (r.data as { personal_id: string; email: string; preco: number; valido_ate: string }[]).find((x) => x.personal_id === p.id)
    expect(meu).toMatchObject({ email: p.email, valido_ate: dataSP(3) })
    expect(Number(meu!.preco)).toBe(30)
    const longe = await s.rpc('cobranca_diaria_candidatos', { p_hoje: dataSP(-10) })
    expect((longe.data as { personal_id: string }[]).some((x) => x.personal_id === p.id)).toBe(false)
    expect((await p.cliente.rpc('cobranca_diaria_candidatos', { p_hoje: dataSP() })).error).not.toBeNull()
  })
})

describe('pendências no Asaas: cobrança já paga e resolução manual (m1)', () => {
  let p: Personal
  let admin: Personal
  beforeAll(async () => {
    p = await criarPersonalTeste()
    admin = await criarPersonalTeste()
    expect((await s.from('papeis').insert({ conta_id: admin.id, papel: 'admin' })).error).toBeNull()
  })

  it('cancelar_cobranca de uma cobrança que foi paga: a rotina resolve sem chamar o Asaas', async () => {
    const id = `pay_m1_${sufixo}`
    pendencias.push(id)
    expect((await s.from('cobrancas').insert({
      id, personal_id: p.id, tipo: 'renovacao', plano_id: 'plano1', valor: 30, vencimento: dataSP(), status: 'PAGA_FORA_DO_CICLO', pago_em: dataSP(),
    })).error).toBeNull()
    expect((await s.rpc('registrar_pendencia_asaas', { p_tipo: 'cancelar_cobranca', p_asaas_id: id, p_personal: p.id, p_valor: null, p_erro: 'ASAAS_HTTP_400' })).error).toBeNull()
    const reais = depsPendenciasReais(s)
    let chamou = false
    const r = await reprocessarPendencias({
      ...reais,
      listarPendencias: async () => (await reais.listarPendencias()).filter((x) => x.asaas_id === id),
      assinaturasDeContasEncerradas: async () => [],
      cancelarCobrancaAsaas: async () => { chamou = true; throw new Error('ASAAS_HTTP_400') },
      registrar: () => undefined,
    })
    expect(r).toEqual({ resolvidas: 1, falhas: 0 })
    expect(chamou).toBe(false)
    const { data } = await s.from('pendencias_asaas').select('resolucao, resolvido_em').eq('asaas_id', id).single()
    expect(data!.resolucao).toBe('cobranca_paga')
    expect(data!.resolvido_em).not.toBeNull()
  })

  it('o admin marca como resolvida com nota (quem e quando ficam guardados); o personal não consegue', async () => {
    const id = `sub_m1_${sufixo}`
    pendencias.push(id)
    const nova = await s.rpc('registrar_pendencia_asaas', { p_tipo: 'cancelar_assinatura', p_asaas_id: id, p_personal: p.id, p_valor: null, p_erro: 'ASAAS_HTTP_400' })
    expect(nova.error).toBeNull()
    const pid = nova.data as number
    expect((await p.cliente.rpc('admin_resolver_pendencia_asaas', { p_id: pid, p_nota: 'tentativa do personal' })).error).not.toBeNull()
    expect((await admin.cliente.rpc('admin_resolver_pendencia_asaas', { p_id: pid, p_nota: '' })).error).not.toBeNull()
    const ok = await admin.cliente.rpc('admin_resolver_pendencia_asaas', { p_id: pid, p_nota: 'Cancelada pelo painel do Asaas' })
    expect(ok.error).toBeNull()
    expect(ok.data).toBe(true)
    const { data } = await s.from('pendencias_asaas').select('resolucao, resolvido_por, resolucao_nota, resolvido_em').eq('id', pid).single()
    expect(data).toMatchObject({ resolucao: 'manual', resolvido_por: admin.id, resolucao_nota: 'Cancelada pelo painel do Asaas' })
    expect((await admin.cliente.rpc('admin_resolver_pendencia_asaas', { p_id: pid, p_nota: 'de novo' })).data).toBe(false)
  })
})

// Revisão da 16l, C1: nos 3 dias para regularizar, um mês avulso de plano menor não vira descida sem taxa.
describe('webhook nos 3 dias para regularizar (C1)', () => {
  let p: Personal
  const depsTeste = (): DepsWebhook => ({
    ...depsReais(),
    cancelarCobrancaAsaas: async () => undefined,
    cancelarAssinaturaAsaas: async () => undefined,
    atualizarValorAssinatura: async () => undefined,
    avisar: () => undefined,
  })
  const evento = (id: string, plano: string, valor: number): EventoAsaas => ({
    id: `evt_teste_${randomUUID()}`,
    event: 'PAYMENT_CONFIRMED',
    payment: {
      id, subscription: null, externalReference: `renovacao:${p.id}:${plano}`,
      value: valor, dueDate: dataSP(), paymentDate: dataSP(), clientPaymentDate: dataSP(), status: 'CONFIRMED',
    },
  })
  const cobranca = async (plano: string, valor: number) => {
    const id = `pay_teste_${randomUUID()}`
    expect((await s.from('cobrancas').insert({
      id, personal_id: p.id, tipo: 'renovacao', plano_id: plano, valor, vencimento: dataSP(), status: 'PENDENTE',
    })).error).toBeNull()
    return id
  }

  beforeAll(async () => {
    p = await criarPersonalTeste()
    await forcarPlanoGratis(p.id)
    expect((await s.from('assinaturas').upsert({ personal_id: p.id, plano_id: 'plano3', preco_contratado: 50, valido_ate: dataSP(-1) })).error).toBeNull()
  })

  it('plano menor pago nos dias de prazo: PAGA_FORA_DO_CICLO, o plano e o limite não mudam', async () => {
    const id = await cobranca('plano1', 30)
    expect(await processarEventoAsaas(evento(id, 'plano1', 30), depsTeste())).toBe('processado')
    expect((await s.from('cobrancas').select('status').eq('id', id).single()).data?.status).toBe('PAGA_FORA_DO_CICLO')
    const a = (await s.from('assinaturas').select('plano_id, valido_ate, plano_proximo').eq('personal_id', p.id).single()).data!
    expect(a).toMatchObject({ plano_id: 'plano3', valido_ate: dataSP(-1), plano_proximo: null })
    expect(await limite(p)).toBe(50)
  })

  it('o mesmo plano pago nos dias de prazo emenda no vencimento antigo e não abre novo arrependimento', async () => {
    const id = await cobranca('plano3', 50)
    await processarEventoAsaas(evento(id, 'plano3', 50), depsTeste())
    const a = (await s.from('assinaturas').select('plano_id, valido_ate, arrependimento_desde').eq('personal_id', p.id).single()).data!
    expect(a).toMatchObject({ plano_id: 'plano3', valido_ate: somarUmMes(dataSP(-1)), arrependimento_desde: null })
  })
})
