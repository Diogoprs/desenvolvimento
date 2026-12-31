// Pedidos ao encarregado (LGPD), arrependimento e estorno no banco.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { clienteAnonimo, clienteServico, criarPersonalTeste, limparTeste, encerrarComoServidor } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>

const s = clienteServico()
let admin: Personal
let p: Personal
let outro: Personal

type Pedido = {
  id: string; conta_id: string; nome: string; email: string; texto: string; criado_em: string; prazo: string
  situacao: string; resposta: string | null; respondido_em: string | null; atrasado: boolean
}

beforeAll(async () => {
  admin = await criarPersonalTeste()
  p = await criarPersonalTeste()
  outro = await criarPersonalTeste()
  expect((await s.from('papeis').insert({ conta_id: admin.id, papel: 'admin' })).error).toBeNull()
})

afterAll(async () => {
  await limparTeste()
})

describe('pedidos ao encarregado', () => {
  it('o titular faz o pedido com prazo de 15 dias e só ele (e o admin) lê', async () => {
    const r = await p.cliente.rpc('fazer_pedido_lgpd', { p_texto: '  Quero saber com quem meus dados são compartilhados.  ' })
    expect(r.error).toBeNull()
    const id = r.data as string

    const meus = await p.cliente.from('pedidos_lgpd').select('id, texto, situacao, criado_em, prazo')
    expect(meus.error).toBeNull()
    expect(meus.data).toHaveLength(1)
    const linha = meus.data![0]
    expect(linha.texto).toBe('Quero saber com quem meus dados são compartilhados.')
    expect(linha.situacao).toBe('aberto')
    const dias = (new Date(linha.prazo).getTime() - new Date(linha.criado_em).getTime()) / 86_400_000
    expect(dias).toBeCloseTo(15, 3)

    expect((await outro.cliente.from('pedidos_lgpd').select('id').eq('id', id)).data).toEqual([])
    expect((await clienteAnonimo().from('pedidos_lgpd').select('id')).data ?? []).toEqual([])
    const doAdmin = await admin.cliente.from('pedidos_lgpd').select('id').eq('id', id)
    expect(doAdmin.data).toHaveLength(1)
  })

  it('ninguém escreve direto na tabela; texto vazio e mais de 5 em aberto são recusados', async () => {
    const direto = await p.cliente.from('pedidos_lgpd').insert({ conta_id: p.id, texto: 'x', prazo: new Date().toISOString() })
    expect(direto.error).not.toBeNull()
    const vazio = await p.cliente.rpc('fazer_pedido_lgpd', { p_texto: '   ' })
    expect(vazio.error?.message ?? '').toContain('PEDIDO_TEXTO_INVALIDO')
    const anon = await clienteAnonimo().rpc('fazer_pedido_lgpd', { p_texto: 'oi' })
    expect(anon.error).not.toBeNull()

    for (let i = 0; i < 5; i++) expect((await outro.cliente.rpc('fazer_pedido_lgpd', { p_texto: `Pedido ${i}` })).error).toBeNull()
    const sexto = await outro.cliente.rpc('fazer_pedido_lgpd', { p_texto: 'Pedido 6' })
    expect(sexto.error?.message ?? '').toContain('PEDIDOS_DEMAIS')
  })

  it('o admin vê a fila com prazo e atraso, responde e o titular vê a resposta', async () => {
    // Um pedido com prazo vencido (criado há 16 dias, pelo service role).
    const antigo = await s.from('pedidos_lgpd').insert({
      conta_id: p.id, texto: 'Pedido antigo', criado_em: new Date(Date.now() - 16 * 86_400_000).toISOString(),
      prazo: new Date(Date.now() - 86_400_000).toISOString(),
    }).select('id').single()
    expect(antigo.error).toBeNull()

    const naoAdmin = await p.cliente.rpc('admin_pedidos_lgpd', { p_situacao: null })
    expect(naoAdmin.error?.message ?? '').toContain('SEM_PERMISSAO')
    expect((await clienteAnonimo().rpc('admin_pedidos_lgpd', { p_situacao: null })).error).not.toBeNull()

    const fila = await admin.cliente.rpc('admin_pedidos_lgpd', { p_situacao: 'aberto' })
    expect(fila.error).toBeNull()
    const lista = (fila.data as Pedido[]).filter((x) => x.conta_id === p.id)
    expect(lista[0].id).toBe(antigo.data!.id) // prazo mais próximo primeiro
    expect(lista[0].atrasado).toBe(true)
    expect(lista[0].email).toBe(p.email)
    expect(lista[1].atrasado).toBe(false)

    const resumo = await admin.cliente.rpc('admin_resumo')
    expect(resumo.error).toBeNull()
    const pend = (resumo.data as { pendencias: { lgpd: number; lgpd_atrasados: number } }).pendencias
    expect(pend.lgpd).toBeGreaterThanOrEqual(7)
    expect(pend.lgpd_atrasados).toBeGreaterThanOrEqual(1)

    const naoAdminResponde = await p.cliente.rpc('admin_responder_pedido_lgpd', { p_id: antigo.data!.id, p_resposta: 'ok' })
    expect(naoAdminResponde.error?.message ?? '').toContain('SEM_PERMISSAO')
    const vazia = await admin.cliente.rpc('admin_responder_pedido_lgpd', { p_id: antigo.data!.id, p_resposta: ' ' })
    expect(vazia.error?.message ?? '').toContain('RESPOSTA_INVALIDA')
    expect((await admin.cliente.rpc('admin_responder_pedido_lgpd', { p_id: antigo.data!.id, p_resposta: 'Respondido por e-mail.' })).error).toBeNull()
    const de_novo = await admin.cliente.rpc('admin_responder_pedido_lgpd', { p_id: antigo.data!.id, p_resposta: 'outra' })
    expect(de_novo.error?.message ?? '').toContain('PEDIDO_JA_RESPONDIDO')
    const sumido = await admin.cliente.rpc('admin_responder_pedido_lgpd', { p_id: '00000000-0000-0000-0000-000000000000', p_resposta: 'x' })
    expect(sumido.error?.message ?? '').toContain('PEDIDO_NAO_ENCONTRADO')

    const visto = await p.cliente.from('pedidos_lgpd').select('situacao, resposta, respondido_em').eq('id', antigo.data!.id).single()
    expect(visto.data).toMatchObject({ situacao: 'respondido', resposta: 'Respondido por e-mail.' })
    expect(visto.data!.respondido_em).not.toBeNull()
  })

  it('conta encerrada não faz pedido nem lê os antigos (barreira da 0043)', async () => {
    const e = await criarPersonalTeste()
    expect((await e.cliente.rpc('fazer_pedido_lgpd', { p_texto: 'Antes de encerrar' })).error).toBeNull()
    expect((await encerrarComoServidor(e.id)).error).toBeNull()
    expect((await e.cliente.from('pedidos_lgpd').select('id')).data ?? []).toEqual([])
    const depois = await e.cliente.rpc('fazer_pedido_lgpd', { p_texto: 'Depois' })
    expect(depois.error?.message ?? '').toContain('CONTA_ENCERRADA')
    // O pedido continua guardado (5 anos) para o admin.
    expect((await s.from('pedidos_lgpd').select('id').eq('conta_id', e.id)).data).toHaveLength(1)
  })
})

describe('arrependimento e estorno (colunas)', () => {
  it('cobranças aceitam ESTORNADA e ESTORNO_FALHOU, que não contam como recebido', async () => {
    const antes = (await admin.cliente.rpc('admin_resumo')).data as { financeiro: { recebido_mes: number } }
    const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
    expect((await s.from('assinaturas').insert({
      personal_id: p.id, plano_id: 'plano1', preco_contratado: 30, valido_ate: null, arrependimento_desde: hoje,
    })).error).toBeNull()
    const ids = [`pay_db_est_${Date.now()}`, `pay_db_fal_${Date.now()}`]
    expect((await s.from('cobrancas').insert([
      { id: ids[0], personal_id: p.id, tipo: 'renovacao', plano_id: 'plano1', valor: 30, vencimento: hoje, status: 'ESTORNADA', pago_em: hoje, estorno_em: new Date().toISOString() },
      { id: ids[1], personal_id: p.id, tipo: 'troca', plano_id: 'plano2', valor: 7, vencimento: hoje, status: 'ESTORNO_FALHOU', pago_em: hoje, estorno_falha: 'ASAAS_HTTP_400' },
    ])).error).toBeNull()
    const depois = (await admin.cliente.rpc('admin_resumo')).data as { financeiro: { recebido_mes: number } }
    expect(Number(depois.financeiro.recebido_mes)).toBe(Number(antes.financeiro.recebido_mes))
    // O personal lê as próprias, com a data do arrependimento; não escreve.
    const minhas = await p.cliente.from('cobrancas').select('id, status').in('id', ids)
    expect(minhas.data).toHaveLength(2)
    const ass = await p.cliente.from('assinaturas').select('arrependimento_desde').eq('personal_id', p.id).single()
    expect(ass.data?.arrependimento_desde).toBe(hoje)
    expect((await p.cliente.from('assinaturas').update({ arrependimento_desde: null }).eq('personal_id', p.id).select()).data ?? []).toEqual([])
  })

  it('guarda o plano anterior da troca paga (0048); o personal lê, não escreve; preço negativo é barrado', async () => {
    const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
    expect((await s.from('assinaturas').update({
      plano_id: 'plano2', preco_contratado: 40, arrependimento_desde: null,
      troca_arrependimento_desde: hoje, troca_plano_anterior: 'plano1', troca_preco_anterior: 30, troca_cobranca: 'pay_db_troca',
    }).eq('personal_id', p.id)).error).toBeNull()
    const ass = await p.cliente.from('assinaturas')
      .select('troca_arrependimento_desde, troca_plano_anterior, troca_preco_anterior, troca_cobranca').eq('personal_id', p.id).single()
    expect(ass.data).toEqual({ troca_arrependimento_desde: hoje, troca_plano_anterior: 'plano1', troca_preco_anterior: 30, troca_cobranca: 'pay_db_troca' })
    expect((await p.cliente.from('assinaturas').update({ troca_plano_anterior: 'plano3' }).eq('personal_id', p.id).select()).data ?? []).toEqual([])
    expect((await s.from('assinaturas').update({ troca_preco_anterior: -1 }).eq('personal_id', p.id)).error).not.toBeNull()
  })

  it('estorno parcial (0049): a cobrança segue PAGA, o recebido desconta valor_estornado e o pendente vem primeiro para o admin', async () => {
    const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
    const antes = (await admin.cliente.rpc('admin_resumo')).data as { financeiro: { recebido_mes: number } }
    const ids = [`pay_db_parc_${Date.now()}`, `pay_db_pend_${Date.now()}`]
    expect((await s.from('cobrancas').insert([
      { id: ids[0], personal_id: p.id, tipo: 'assinatura', plano_id: 'plano2', valor: 40, vencimento: hoje, status: 'PAGA', pago_em: hoje, valor_estornado: 10, estorno_parcial_pendente: null, estorno_falha: null },
      { id: ids[1], personal_id: p.id, tipo: 'renovacao', plano_id: 'plano2', valor: 40, vencimento: '2000-01-01', status: 'PAGA', pago_em: hoje, valor_estornado: 0, estorno_parcial_pendente: 10, estorno_falha: 'ASAAS_HTTP_400' },
    ])).error).toBeNull()
    const depois = (await admin.cliente.rpc('admin_resumo')).data as { financeiro: { recebido_mes: number } }
    expect(Number(depois.financeiro.recebido_mes) - Number(antes.financeiro.recebido_mes)).toBeCloseTo(70)
    // admin_cobrancas traz as colunas novas e o pendente entre os primeiros (vence em 2000, mas pede ação).
    const lista = (await admin.cliente.rpc('admin_cobrancas')).data as { id: string; valor_estornado: number; estorno_parcial_pendente: number | null; status: string }[]
    const i = lista.findIndex((x) => x.id === ids[1])
    expect(i).toBeGreaterThanOrEqual(0)
    expect(lista.slice(0, i).every((x) => x.status === 'ESTORNO_FALHOU' || x.status === 'PAGA_FORA_DO_CICLO' || x.estorno_parcial_pendente !== null)).toBe(true)
    expect(Number(lista.find((x) => x.id === ids[0])!.valor_estornado)).toBe(10)
    // Sem permissão para anon; o personal lê, não escreve; valores fora da faixa são barrados.
    expect((await clienteAnonimo().rpc('admin_cobrancas')).error).not.toBeNull()
    expect((await p.cliente.from('cobrancas').select('valor_estornado').eq('id', ids[0]).single()).data?.valor_estornado).toBe(10)
    expect((await p.cliente.from('cobrancas').update({ valor_estornado: 0 }).eq('id', ids[0]).select()).data ?? []).toEqual([])
    expect((await s.from('cobrancas').update({ valor_estornado: 41 }).eq('id', ids[0])).error).not.toBeNull()
    expect((await s.from('cobrancas').update({ estorno_parcial_pendente: 0 }).eq('id', ids[1])).error).not.toBeNull()
  })
})
