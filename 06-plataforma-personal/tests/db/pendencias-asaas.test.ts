import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { reprocessarPendencias } from '@/lib/asaas/pendencias'
import { depsPendenciasReais } from '@/lib/asaas/pendencias-servidor'
import { clienteAnonimo, clienteServico, criarPersonalTeste, limparTeste, encerrarComoServidor } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>

const s = clienteServico()
let p: Personal
let admin: Personal
const sufixo = `${Date.now()}`
const ids: string[] = []

async function pendencia(tipo: string, asaasId: string, personal: string | null, valor: number | null = null, erro = 'ASAAS_HTTP_500') {
  ids.push(asaasId)
  return s.rpc('registrar_pendencia_asaas', { p_tipo: tipo, p_asaas_id: asaasId, p_personal: personal, p_valor: valor, p_erro: erro })
}

beforeAll(async () => {
  p = await criarPersonalTeste()
  admin = await criarPersonalTeste()
  expect((await s.from('papeis').insert({ conta_id: admin.id, papel: 'admin' })).error).toBeNull()
})

afterAll(async () => {
  if (ids.length) await s.from('pendencias_asaas').delete().in('asaas_id', ids)
  await limparTeste()
})

describe('barreiras em todas as tabelas (0043 e 0051)', () => {
  it('nenhuma tabela do public com RLS fica sem as quatro peças (inclui pendencias_asaas)', async () => {
    const { data, error } = await s.rpc('tabelas_sem_barreira')
    expect(error).toBeNull()
    expect(data).toEqual([])
  })

  it('a conferência é só da service_role', async () => {
    expect((await p.cliente.rpc('tabelas_sem_barreira')).error).not.toBeNull()
    expect((await clienteAnonimo().rpc('tabelas_sem_barreira')).error).not.toBeNull()
  })
})

describe('pendencias_asaas (0054)', () => {
  it('service_role registra; registrar de novo só soma a tentativa e troca o código', async () => {
    const id = `sub_t_${sufixo}`
    const a = await pendencia('cancelar_assinatura', id, p.id)
    expect(a.error).toBeNull()
    const b = await pendencia('cancelar_assinatura', id, p.id, null, 'SEM_RESPOSTA')
    expect(b.data).toBe(a.data)
    const { data } = await s.from('pendencias_asaas').select('tentativas, ultimo_erro, resolvido_em').eq('asaas_id', id)
    expect(data).toEqual([{ tentativas: 2, ultimo_erro: 'SEM_RESPOSTA', resolvido_em: null }])
  })

  it('o personal e o anônimo não leem nem gravam, nem chamam as funções de serviço', async () => {
    await pendencia('cancelar_cobranca', `pay_t_${sufixo}`, p.id)
    const ler = await p.cliente.from('pendencias_asaas').select('id')
    expect(ler.error).not.toBeNull()
    expect((await p.cliente.from('pendencias_asaas').insert({ tipo: 'cancelar_cobranca', asaas_id: 'x', personal_id: p.id })).error).not.toBeNull()
    expect((await clienteAnonimo().from('pendencias_asaas').select('id')).error).not.toBeNull()
    expect((await p.cliente.rpc('registrar_pendencia_asaas', { p_tipo: 'cancelar_cobranca', p_asaas_id: 'y', p_personal: p.id, p_valor: null, p_erro: 'X' })).error).not.toBeNull()
    expect((await p.cliente.rpc('assinaturas_de_contas_encerradas')).error).not.toBeNull()
  })

  it('tipo desconhecido é recusado', async () => {
    expect((await pendencia('qualquer', `z_${sufixo}`, null)).error).not.toBeNull()
  })

  it('admin vê as abertas (com o nome da conta) pela RPC; o personal não', async () => {
    const id = `sub_v_${sufixo}`
    await pendencia('valor_assinatura', id, p.id, 25)
    const { data, error } = await admin.cliente.rpc('admin_pendencias_asaas')
    expect(error).toBeNull()
    const linha = (data as { asaas_id: string; nome: string; valor: number; tipo: string }[]).find((x) => x.asaas_id === id)
    expect(linha).toMatchObject({ tipo: 'valor_assinatura', nome: 'Personal de Teste' })
    expect(Number(linha!.valor)).toBe(25)
    expect((await p.cliente.rpc('admin_pendencias_asaas')).error).not.toBeNull()

    // Resolvida, sai da lista; uma nova do mesmo id pode abrir de novo.
    expect((await s.from('pendencias_asaas').update({ resolvido_em: new Date().toISOString() }).eq('asaas_id', id)).error).toBeNull()
    const depois = (await admin.cliente.rpc('admin_pendencias_asaas')).data as { asaas_id: string }[]
    expect(depois.some((x) => x.asaas_id === id)).toBe(false)
    expect((await pendencia('valor_assinatura', id, p.id, 25)).error).toBeNull()
  })

  it('conta encerrada com assinatura viva: aparece na lista; a rotina cancela, limpa a cópia local e resolve', async () => {
    const q = await criarPersonalTeste()
    const sub = `sim_sub_${sufixo}`
    ids.push(sub)
    expect((await s.from('assinaturas').upsert({ personal_id: q.id, plano_id: 'plano1', preco_contratado: 30, asaas_subscription_id: sub })).error).toBeNull()
    expect((await encerrarComoServidor(q.id)).error).toBeNull()
    const lista = (await s.rpc('assinaturas_de_contas_encerradas')).data as { personal_id: string; asaas_subscription_id: string }[]
    expect(lista).toContainEqual({ personal_id: q.id, asaas_subscription_id: sub })

    const reais = depsPendenciasReais(s)
    const canceladas: string[] = []
    // Só os itens deste teste (o banco de desenvolvimento é compartilhado); o Asaas é falso.
    let falhar = true
    const deps = {
      ...reais,
      listarPendencias: async () => (await reais.listarPendencias()).filter((x) => x.asaas_id === sub),
      assinaturasDeContasEncerradas: async () => (await reais.assinaturasDeContasEncerradas()).filter((x) => x.personal_id === q.id),
      cancelarAssinaturaAsaas: async (id: string) => {
        if (falhar) throw new Error('ASAAS_HTTP_503')
        canceladas.push(id)
      },
      registrar: () => undefined,
    }
    // 1ª execução: o Asaas recusa; vira pendência visível ao admin.
    expect(await reprocessarPendencias(deps)).toEqual({ resolvidas: 0, falhas: 1 })
    const pend = await s.from('pendencias_asaas').select('tipo, tentativas, ultimo_erro').eq('asaas_id', sub).is('resolvido_em', null)
    expect(pend.data).toEqual([{ tipo: 'cancelar_assinatura', tentativas: 1, ultimo_erro: 'ASAAS_HTTP_503' }])
    // 2ª execução: dá certo; a pendência é resolvida e a cópia local perde o id.
    falhar = false
    expect(await reprocessarPendencias(deps)).toEqual({ resolvidas: 1, falhas: 0 })
    expect(canceladas).toEqual([sub])
    expect((await s.from('pendencias_asaas').select('id').eq('asaas_id', sub).is('resolvido_em', null)).data).toEqual([])
    expect((await s.from('assinaturas').select('asaas_subscription_id').eq('personal_id', q.id).single()).data).toEqual({ asaas_subscription_id: null })
  })

  it('valor_assinatura: valorEsperado usa a descida agendada e devolve null se a assinatura mudou', async () => {
    const r = await criarPersonalTeste()
    expect((await s.from('assinaturas').upsert({
      personal_id: r.id, plano_id: 'plano3', preco_contratado: 50, plano_proximo: 'plano1', preco_proximo: 30, asaas_subscription_id: 'sim_sub_val',
    })).error).toBeNull()
    const reais = depsPendenciasReais(s)
    expect(await reais.valorEsperado(r.id, 'sim_sub_val')).toBe(30)
    expect(await reais.valorEsperado(r.id, 'outra')).toBeNull()
  })
})
