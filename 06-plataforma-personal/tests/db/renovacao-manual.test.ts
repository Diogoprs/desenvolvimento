// Renovação manual por padrão e automática opcional, contra o banco de desenvolvimento.
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { marcarCobrancaCancelada, trocasAbertas } from '@/lib/asaas/cobrancas-abertas'
import { depsReais } from '@/lib/asaas/deps-reais'
import { desistirDaTrocaNucleo, type DepsAssinatura } from '@/lib/asaas/servico-assinatura'
import { processarEventoAsaas, type DepsWebhook, type EventoAsaas } from '@/lib/asaas/webhook'
import { somarUmMes } from '@/lib/planos/ciclo'
import { clienteServico, criarPersonalTeste, forcarPlanoGratis, limparTeste } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>

const servico = clienteServico()
const DIA = 86_400_000
const dataSP = (dias = 0) => new Date(Date.now() + dias * DIA).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })

afterAll(async () => {
  await limparTeste()
})

/** Webhook com o banco de verdade; chamadas ao Asaas desligadas (não há cobrança real). */
function deps(): DepsWebhook {
  const real = depsReais()
  return {
    ...real,
    cancelarCobrancaAsaas: async () => undefined,
    cancelarAssinaturaAsaas: async () => undefined,
    atualizarValorAssinatura: async () => undefined,
    avisar: () => undefined,
  }
}

function pagamento(evento: string, p: Personal, idPagamento: string, plano = 'plano1', valor = 30): EventoAsaas {
  return {
    id: `evt_teste_${randomUUID()}`,
    event: evento,
    payment: {
      id: idPagamento, subscription: null, externalReference: `renovacao:${p.id}:${plano}`,
      value: valor, dueDate: dataSP(), paymentDate: dataSP(), clientPaymentDate: dataSP(), status: 'CONFIRMED',
    },
  }
}

async function lerAssinatura(p: Personal) {
  const { data, error } = await servico
    .from('assinaturas').select('plano_id, preco_contratado, valido_ate, renovacao_automatica').eq('personal_id', p.id).single()
  expect(error).toBeNull()
  return data!
}

async function novaRenovacao(p: Personal, plano = 'plano1', valor = 30) {
  const id = `pay_teste_${randomUUID()}`
  const r = await servico.from('cobrancas').insert({
    id, personal_id: p.id, tipo: 'renovacao', plano_id: plano, valor, vencimento: dataSP(), status: 'PENDENTE',
    fatura_url: 'https://sandbox.asaas.com/i/teste',
  })
  expect(r.error).toBeNull()
  return id
}

describe('assinaturas.renovacao_automatica', () => {
  let p: Personal
  beforeAll(async () => {
    p = await criarPersonalTeste()
  })

  it('é falsa sem assinatura no Asaas e verdadeira com ela (coluna gerada, não gravável)', async () => {
    expect((await servico.from('assinaturas').insert({ personal_id: p.id, plano_id: 'plano1', preco_contratado: 30 })).error).toBeNull()
    expect((await lerAssinatura(p)).renovacao_automatica).toBe(false)
    expect((await servico.from('assinaturas').update({ asaas_subscription_id: 'sub_teste' }).eq('personal_id', p.id)).error).toBeNull()
    expect((await lerAssinatura(p)).renovacao_automatica).toBe(true)
    const direto = await servico.from('assinaturas').update({ renovacao_automatica: false }).eq('personal_id', p.id)
    expect(direto.error).not.toBeNull()
  })

  it('nenhuma assinatura existente com Asaas ficou sem renovação automática', async () => {
    const { count, error } = await servico
      .from('assinaturas').select('personal_id', { count: 'exact', head: true })
      .not('asaas_subscription_id', 'is', null).eq('renovacao_automatica', false)
    expect(error).toBeNull()
    expect(count).toBe(0)
  })

  it('o personal lê a própria renovação, mas não grava a assinatura nem cobranças', async () => {
    const r = await p.cliente.from('assinaturas').select('renovacao_automatica').eq('personal_id', p.id).single()
    expect(r.data?.renovacao_automatica).toBe(true)
    await p.cliente.from('assinaturas').update({ asaas_subscription_id: null, valido_ate: dataSP(300) }).eq('personal_id', p.id)
    const depois = await lerAssinatura(p)
    expect(depois.renovacao_automatica).toBe(true) // o update sem permissão não muda nada
    const escrita = await p.cliente.from('cobrancas').insert({
      id: `pay_teste_${randomUUID()}`, personal_id: p.id, tipo: 'renovacao', plano_id: 'plano1', valor: 1, vencimento: dataSP(), status: 'PAGA',
    })
    expect(escrita.error).not.toBeNull()
  })
})

describe('cobranças de renovação', () => {
  let p: Personal
  beforeAll(async () => {
    p = await criarPersonalTeste()
    expect((await servico.from('assinaturas').insert({ personal_id: p.id, plano_id: 'plano1', preco_contratado: 30 })).error).toBeNull()
  })

  it("aceita o tipo 'renovacao' e só uma em aberto por personal", async () => {
    const primeira = await novaRenovacao(p)
    const segunda = await servico.from('cobrancas').insert({
      id: `pay_teste_${randomUUID()}`, personal_id: p.id, tipo: 'renovacao', plano_id: 'plano2', valor: 40, vencimento: dataSP(), status: 'PENDENTE',
    })
    expect(segunda.error?.code).toBe('23505')
    // cancelada a primeira, outra pode abrir
    expect((await servico.from('cobrancas').update({ status: 'CANCELADA' }).eq('id', primeira)).error).toBeNull()
    await novaRenovacao(p, 'plano2', 40)
  })

  it('tipo desconhecido é recusado', async () => {
    const r = await servico.from('cobrancas').insert({
      id: `pay_teste_${randomUUID()}`, personal_id: p.id, tipo: 'outra', plano_id: 'plano1', valor: 1, vencimento: dataSP(), status: 'PENDENTE',
    })
    expect(r.error).not.toBeNull()
  })
})

describe('webhook: mês avulso pago (renovação manual)', () => {
  let p: Personal
  beforeAll(async () => {
    p = await criarPersonalTeste()
    await forcarPlanoGratis(p.id)
  })

  it('plano vencido: o ciclo conta do dia do pagamento e outro evento do mesmo pagamento não estende de novo', async () => {
    expect((await servico.from('assinaturas').insert({
      personal_id: p.id, plano_id: 'plano1', preco_contratado: 30, valido_ate: dataSP(-4), // passou o prazo para regularizar
    })).error).toBeNull()
    const id = await novaRenovacao(p, 'plano2', 40)

    expect(await processarEventoAsaas(pagamento('PAYMENT_CONFIRMED', p, id, 'plano2', 40), deps())).toBe('processado')
    const depois = await lerAssinatura(p)
    expect(depois).toMatchObject({ plano_id: 'plano2', valido_ate: somarUmMes(dataSP()), renovacao_automatica: false })
    expect(Number(depois.preco_contratado)).toBe(40)

    await processarEventoAsaas(pagamento('PAYMENT_RECEIVED', p, id, 'plano2', 40), deps())
    expect((await lerAssinatura(p)).valido_ate).toBe(somarUmMes(dataSP()))

    const { data: cob } = await servico.from('cobrancas').select('status, aplicada_em, pago_em').eq('id', id).single()
    expect(cob!.status).toBe('PAGA')
    expect(cob!.aplicada_em).not.toBeNull()
    expect(cob!.pago_em).toBe(dataSP())

    const { data: limite } = await p.cliente.rpc('limite_atual', { p_personal: p.id })
    expect(limite).toBe(30)
  })

  it('plano ainda valendo: soma a partir do valido_ate (não perde os dias pagos)', async () => {
    const ate = dataSP(4)
    expect((await servico.from('assinaturas').update({ valido_ate: ate, plano_id: 'plano1', preco_contratado: 30 }).eq('personal_id', p.id)).error).toBeNull()
    const id = await novaRenovacao(p)
    await processarEventoAsaas(pagamento('PAYMENT_CONFIRMED', p, id), deps())
    expect((await lerAssinatura(p)).valido_ate).toBe(somarUmMes(ate))
  })

  it('conta encerrada: o pagamento fica PAGA_FORA_DO_CICLO e não renova', async () => {
    const antes = (await lerAssinatura(p)).valido_ate
    const id = await novaRenovacao(p)
    expect((await servico.from('contas').update({ encerrada_em: new Date().toISOString() }).eq('id', p.id)).error).toBeNull()
    expect(await processarEventoAsaas(pagamento('PAYMENT_CONFIRMED', p, id), deps())).toBe('conta_encerrada')
    expect((await lerAssinatura(p)).valido_ate).toBe(antes)
    const { data: cob } = await servico.from('cobrancas').select('status').eq('id', id).single()
    expect(cob!.status).toBe('PAGA_FORA_DO_CICLO')
  })
})

describe('descida paga antes do vencimento (0045): o plano menor só vale no fim do ciclo pago', () => {
  let p: Personal
  beforeAll(async () => {
    p = await criarPersonalTeste()
    await forcarPlanoGratis(p.id)
  })

  async function limite() {
    const { data, error } = await p.cliente.rpc('limite_atual', { p_personal: p.id })
    expect(error).toBeNull()
    return data as number
  }

  it('webhook: paga o plano1 com o plano3 valendo; o plano3 segue e o plano1 fica agendado e pago', async () => {
    const ate = dataSP(3)
    expect((await servico.from('assinaturas').insert({
      personal_id: p.id, plano_id: 'plano3', preco_contratado: 50, valido_ate: ate, plano_proximo: 'plano1', preco_proximo: 30,
    })).error).toBeNull()
    const id = await novaRenovacao(p, 'plano1', 30)
    await processarEventoAsaas(pagamento('PAYMENT_CONFIRMED', p, id, 'plano1', 30), deps())
    const { data } = await servico.from('assinaturas')
      .select('plano_id, valido_ate, plano_proximo, plano_proximo_desde').eq('personal_id', p.id).single()
    expect(data).toMatchObject({ plano_id: 'plano3', valido_ate: somarUmMes(ate), plano_proximo: 'plano1', plano_proximo_desde: dataSP(4) })
    expect(await limite()).toBe(50)
  })

  it('limite_atual lê a troca na data, antes de qualquer gravação; rolar_planos_agendados grava depois', async () => {
    // simula a chegada da data: a troca vale a partir de hoje
    expect((await servico.from('assinaturas').update({ plano_proximo_desde: dataSP() }).eq('personal_id', p.id)).error).toBeNull()
    expect(await limite()).toBe(20)
    const { data: n, error } = await servico.rpc('rolar_planos_agendados', { p_personal: p.id })
    expect(error).toBeNull()
    expect(n).toBe(1)
    const { data } = await servico.from('assinaturas')
      .select('plano_id, preco_contratado, plano_proximo, preco_proximo, plano_proximo_desde').eq('personal_id', p.id).single()
    expect(data).toMatchObject({ plano_id: 'plano1', plano_proximo: null, preco_proximo: null, plano_proximo_desde: null })
    expect(Number(data!.preco_contratado)).toBe(30)
    expect(await limite()).toBe(20)
    // de novo não muda nada
    expect((await servico.rpc('rolar_planos_agendados', { p_personal: p.id })).data).toBe(0)
  })

  it('troca com data futura não é gravada; o personal não chama rolar_planos_agendados', async () => {
    expect((await servico.from('assinaturas').update({
      plano_proximo: 'plano2', preco_proximo: 40, plano_proximo_desde: dataSP(2),
    }).eq('personal_id', p.id)).error).toBeNull()
    expect((await servico.rpc('rolar_planos_agendados', { p_personal: p.id })).data).toBe(0)
    expect(await limite()).toBe(20)
    const r = await p.cliente.rpc('rolar_planos_agendados', { p_personal: p.id })
    expect(r.error).not.toBeNull()
  })
})

describe('desistir da troca (correção 2): cancela a taxa em aberto no banco, sem o Asaas', () => {
  let p: Personal
  const ids = { aberta: '', vencida: '', paga: '' }
  beforeAll(async () => {
    p = await criarPersonalTeste()
    await forcarPlanoGratis(p.id)
    const ate = dataSP(10)
    expect((await servico.from('assinaturas').insert({
      personal_id: p.id, plano_id: 'plano1', preco_contratado: 30, valido_ate: ate, asaas_customer_id: 'cus_teste',
    })).error).toBeNull()
    for (const [chave, status] of [['aberta', 'PENDENTE'], ['vencida', 'VENCIDA'], ['paga', 'PAGA']] as const) {
      ids[chave] = `pay_teste_troca_${randomUUID()}`
      expect((await servico.from('cobrancas').insert({
        id: ids[chave], personal_id: p.id, tipo: 'troca', plano_id: 'plano3', valor: 6.67, vencimento: dataSP(), status, ciclo_valido_ate: ate,
      })).error).toBeNull()
    }
  })

  it('cancela as taxas em aberto (Asaas falso), nunca a paga; o plano fica e a renovação deixa de ser barrada', async () => {
    const noAsaas: string[] = []
    const deps = {
      trocasAbertas: () => trocasAbertas(servico, p.id),
      marcarCobrancaCancelada: (id: string) => marcarCobrancaCancelada(servico, p.id, id),
      asaas: { cancelarCobranca: async (id: string) => void noAsaas.push(id) },
      registrarFalha: () => undefined,
    } as unknown as DepsAssinatura
    const ciclo = (await lerAssinatura(p)).valido_ate as string
    expect(await trocasAbertas(servico, p.id, ciclo)).toHaveLength(2)

    expect(await desistirDaTrocaNucleo(deps)).toEqual({ canceladas: 2 })
    expect(noAsaas.sort()).toEqual([ids.aberta, ids.vencida].sort())

    const { data } = await servico.from('cobrancas').select('id, status').eq('personal_id', p.id).eq('tipo', 'troca')
    const status = Object.fromEntries((data ?? []).map((c) => [c.id, c.status]))
    expect(status).toEqual({ [ids.aberta]: 'CANCELADA', [ids.vencida]: 'CANCELADA', [ids.paga]: 'PAGA' })
    expect(await trocasAbertas(servico, p.id, ciclo)).toHaveLength(0)
    expect(await lerAssinatura(p)).toMatchObject({ plano_id: 'plano1', valido_ate: ciclo })

    // repetir não muda nada
    expect(await desistirDaTrocaNucleo(deps)).toEqual({ canceladas: 0 })
  })
})
