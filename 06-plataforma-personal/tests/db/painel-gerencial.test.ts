// Painel gerencial do administrador (migração 0040): resumo, lista de personais, ficha, alunos,
// exportações e histórico. Só o admin lê; o CPF sai sempre mascarado.
import { cancelarMensalidadesAbertas } from '@/lib/asaas/cobrancas-abertas'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomBytes } from 'node:crypto'
import { clienteAnonimo, clienteServico, criarPersonalTeste, forcarPlanoGratis, gerarCpfValido, limparTeste } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>
type Resumo = {
  personais: Record<'total' | 'ativos' | 'em_analise' | 'desativados' | 'encerrados' | 'novos_mes', number>
  alunos: Record<'total' | 'ativos' | 'novos_mes', number>
  planos: { mes_gratis: number; vencidas: number; por_plano: { id: string; nome: string; quantidade: number }[] }
  financeiro: Record<'recebido_mes' | 'a_receber' | 'a_receber_qtd' | 'a_receber_previsto' | 'a_receber_previsto_qtd' | 'vencidas_valor' | 'vencidas_qtd', number>
  pendencias: Record<'aprovacoes' | 'cref', number>
}
type LinhaPersonal = {
  id: string; nome: string; cpf_mascarado: string; cidade: string | null; faixa_plano: string; plano_em_vigor: string;
  situacao_cadastro: string; total: number
}
type LinhaAluno = { id: string; nome: string; personal_id: string; personal_nome: string; arquivado: boolean; outros_personais: string[]; total: number }

const s = clienteServico()
const sufixo = randomBytes(3).toString('hex')
const cidade = `Cidade ${sufixo}`
const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
const amanhaMes = (dias: number) => new Date(Date.now() + dias * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
// Último dia do mês corrente (America/Sao_Paulo): vencimento da próxima mensalidade prevista.
const [anoAtual, mesAtual] = hoje.split('-').map(Number)
const fimDoMes = new Date(Date.UTC(anoAtual, mesAtual, 0)).toISOString().slice(0, 10)
const porPlano = (r: Resumo, id: string) => r.planos.por_plano.find((p) => p.id === id)?.quantidade ?? 0

let admin: Personal
let comum: Personal
let resumoAntes: Resumo
let pago: Personal // fora do mês grátis, Plano 2 vigente, com alunos, aulas e cobranças
let vencido: Personal // fora do mês grátis, assinatura vencida
let cancelado: Personal // aderiu, cancelou e deixou vencer: assinatura conta como vencida; a cobrança VENCIDA antiga não conta
let novo: Personal // no mês grátis, em análise, CREF em análise
const cpfPago = gerarCpfValido()

beforeAll(async () => {
  admin = await criarPersonalTeste()
  comum = await criarPersonalTeste()
  expect((await s.from('papeis').insert({ conta_id: admin.id, papel: 'admin' })).error).toBeNull()
  resumoAntes = (await admin.cliente.rpc('admin_resumo')).data as Resumo

  pago = await criarPersonalTeste({ cpf: cpfPago })
  vencido = await criarPersonalTeste()
  novo = await criarPersonalTeste()
  cancelado = await criarPersonalTeste()
  await forcarPlanoGratis(pago.id)
  await forcarPlanoGratis(vencido.id)
  await forcarPlanoGratis(cancelado.id)
  expect((await s.from('contas').update({ nome: `Pago Gerencial ${sufixo}` }).eq('id', pago.id)).error).toBeNull()
  expect((await s.from('contas').update({ nome: `Vencido Gerencial ${sufixo}` }).eq('id', vencido.id)).error).toBeNull()
  expect((await s.from('contas').update({ nome: `Novo Gerencial ${sufixo}` }).eq('id', novo.id)).error).toBeNull()
  expect((await s.from('personais').update({ cidade, slug: `ger-${sufixo}` }).eq('id', pago.id)).error).toBeNull()
  expect((await s.from('personais').update({ cidade }).eq('id', vencido.id)).error).toBeNull()
  expect((await s.from('personais').update({
    situacao_cadastro: 'em_analise', analise_pedida_em: new Date().toISOString(), cref_status: 'em_analise',
  }).eq('id', novo.id)).error).toBeNull()

  expect((await s.from('assinaturas').insert([
    // Assinatura ativa, renova no fim do mês; a próxima mensalidade já está agendada em R$ 30 (preco_proximo).
    { personal_id: pago.id, plano_id: 'plano2', preco_contratado: 40, preco_proximo: 30, plano_proximo: 'plano1', valido_ate: fimDoMes, asaas_subscription_id: `sub_ger_a_${sufixo}` },
    { personal_id: vencido.id, plano_id: 'plano1', preco_contratado: 30, valido_ate: amanhaMes(-3), asaas_subscription_id: `sub_ger_v_${sufixo}` },
    { personal_id: cancelado.id, plano_id: 'plano1', preco_contratado: 30, valido_ate: amanhaMes(-10), asaas_subscription_id: null },
  ])).error).toBeNull()
  expect((await s.from('cobrancas').insert([
    { id: `pay_ger_a_${sufixo}`, personal_id: pago.id, tipo: 'assinatura', plano_id: 'plano2', valor: 40, vencimento: hoje, status: 'PAGA', pago_em: hoje },
    // Só a taxa de troca fica PENDENTE no banco; a mensalidade em aberto ainda no prazo não existe em cobrancas.
    { id: `pay_ger_b_${sufixo}`, personal_id: pago.id, tipo: 'troca', plano_id: 'plano2', valor: 5, vencimento: fimDoMes, status: 'PENDENTE' },
    { id: `pay_ger_c_${sufixo}`, personal_id: vencido.id, tipo: 'assinatura', plano_id: 'plano1', valor: 30, vencimento: amanhaMes(-3), status: 'VENCIDA' },
    { id: `pay_ger_d_${sufixo}`, personal_id: cancelado.id, tipo: 'assinatura', plano_id: 'plano1', valor: 30, vencimento: amanhaMes(-10), status: 'VENCIDA' },
  ])).error).toBeNull()

  const alunos = await s.from('alunos').insert([
    { personal_id: pago.id, nome: `Aluna Ativa ${sufixo}`, arquivado: false, conta_id: null },
    { personal_id: pago.id, nome: `Aluno Arquivado ${sufixo}`, arquivado: true, conta_id: null },
    { personal_id: vencido.id, nome: `Aluna Ativa ${sufixo}`, arquivado: false, conta_id: comum.id },
  ]).select('id')
  expect(alunos.error).toBeNull()
  // A mesma pessoa (conta) é aluna do pago também.
  expect((await s.from('alunos').update({ conta_id: comum.id }).eq('personal_id', pago.id).eq('nome', `Aluna Ativa ${sufixo}`)).error).toBeNull()

  const inicio = new Date(Date.now() + 2 * 86_400_000)
  const fim = new Date(inicio.getTime() + 3_600_000)
  expect((await s.from('aulas').insert({ personal_id: pago.id, periodo: `[${inicio.toISOString()},${fim.toISOString()})` })).error).toBeNull()
})

afterAll(async () => {
  await limparTeste()
})

describe('painel gerencial: permissões', () => {
  it('quem não é admin (personal, anônimo) não lê nenhuma RPC', async () => {
    for (const c of [comum.cliente, clienteAnonimo()]) {
      const r = await Promise.all([
        c.rpc('admin_resumo'),
        c.rpc('admin_personais_lista', {}),
        c.rpc('admin_ficha_personal', { p_personal: pago.id }),
        c.rpc('admin_alunos', {}),
        c.rpc('admin_personais_opcoes'),
        c.rpc('admin_exportar_personais', {}),
        c.rpc('admin_exportar_alunos', {}),
      ])
      for (const x of r) expect(x.error).not.toBeNull()
    }
  })

  it('o personal e o anônimo não leem o histórico nem as exportações', async () => {
    for (const c of [comum.cliente, clienteAnonimo()]) {
      for (const t of ['historico_personal', 'exportacoes_admin']) {
        const r = await c.from(t).select('*').limit(1)
        expect(r.error !== null || (r.data ?? []).length === 0).toBe(true)
      }
    }
  })
})

describe('painel gerencial: resumo', () => {
  it('conta personais, alunos, planos, financeiro e pendências', async () => {
    const r = await admin.cliente.rpc('admin_resumo')
    expect(r.error).toBeNull()
    const d = r.data as Resumo
    const a = resumoAntes
    expect(d.personais.total - a.personais.total).toBe(4)
    expect(d.personais.em_analise - a.personais.em_analise).toBe(1)
    expect(d.personais.ativos - a.personais.ativos).toBe(3)
    expect(d.personais.encerrados).toBe(0)
    expect(d.alunos.total - a.alunos.total).toBe(3)
    expect(d.alunos.ativos - a.alunos.ativos).toBe(2)
    expect(d.alunos.novos_mes - a.alunos.novos_mes).toBe(3)
    expect(d.planos.mes_gratis - a.planos.mes_gratis).toBe(1)
    expect(porPlano(d, 'plano2') - porPlano(a, 'plano2')).toBe(1)
    expect(porPlano(d, 'gratis') - porPlano(a, 'gratis')).toBe(2)
    // Assinaturas vencidas: quem aderiu em algum momento e deixou vencer (vencido e cancelado); quem nunca aderiu não conta.
    expect(d.planos.vencidas - a.planos.vencidas).toBe(2)
    expect(d.planos.por_plano.map((p) => p.id)).toEqual(expect.arrayContaining(['gratis', 'plano1', 'plano2', 'plano3']))
    expect(Number(d.financeiro.recebido_mes) - Number(a.financeiro.recebido_mes)).toBeCloseTo(40)
    // A receber neste mês: taxa de troca PENDENTE (5) + mensalidade prevista pelo preço do próximo ciclo (30).
    expect(Number(d.financeiro.a_receber_previsto) - Number(a.financeiro.a_receber_previsto)).toBeCloseTo(30)
    expect(d.financeiro.a_receber_previsto_qtd - a.financeiro.a_receber_previsto_qtd).toBe(1)
    expect(Number(d.financeiro.a_receber) - Number(a.financeiro.a_receber)).toBeCloseTo(35)
    expect(d.financeiro.a_receber_qtd - a.financeiro.a_receber_qtd).toBe(2)
    // Vencidas: só o personal com assinatura ativa; a cobrança antiga de quem cancelou não conta.
    expect(d.financeiro.vencidas_qtd - a.financeiro.vencidas_qtd).toBe(1)
    expect(Number(d.financeiro.vencidas_valor) - Number(a.financeiro.vencidas_valor)).toBeCloseTo(30)
    expect(d.pendencias.aprovacoes - a.pendencias.aprovacoes).toBe(1)
    expect(d.pendencias.cref - a.pendencias.cref).toBe(1)
  })

  it('mensalidade já paga no ciclo não entra na previsão e a cobrança de quem cancelou some das vencidas', async () => {
    const antes = (await admin.cliente.rpc('admin_resumo')).data as Resumo
    // A mensalidade do vencimento de fim de mês já tem cobrança registrada: sai da previsão.
    expect((await s.from('cobrancas').insert({
      id: `pay_ger_e_${sufixo}`, personal_id: pago.id, tipo: 'assinatura', plano_id: 'plano2', valor: 30,
      vencimento: fimDoMes, status: 'PAGA', pago_em: hoje,
    })).error).toBeNull()
    const depois = (await admin.cliente.rpc('admin_resumo')).data as Resumo
    expect(Number(antes.financeiro.a_receber_previsto) - Number(depois.financeiro.a_receber_previsto)).toBeCloseTo(30)
    expect(antes.financeiro.a_receber_previsto_qtd - depois.financeiro.a_receber_previsto_qtd).toBe(1)
    // Cancelar a assinatura do vencido tira a cobrança VENCIDA da contagem; a assinatura continua vencida (ele aderiu).
    expect((await s.from('assinaturas').update({ asaas_subscription_id: null }).eq('personal_id', vencido.id)).error).toBeNull()
    const fim = (await admin.cliente.rpc('admin_resumo')).data as Resumo
    expect(depois.financeiro.vencidas_qtd - fim.financeiro.vencidas_qtd).toBe(1)
    expect(depois.planos.vencidas - fim.planos.vencidas).toBe(0)
    // Desfaz as alterações: os testes seguintes contam as cobranças e a assinatura do vencido.
    await s.from('cobrancas').delete().eq('id', `pay_ger_e_${sufixo}`)
    await s.from('assinaturas').update({ asaas_subscription_id: `sub_ger_v_${sufixo}` }).eq('personal_id', vencido.id)
  })
})

describe('painel gerencial: cancelar assinatura', () => {
  it('cancela as mensalidades em aberto, mas a taxa de troca PENDENTE continua PENDENTE', async () => {
    const ids = { m: `pay_ger_m_${sufixo}`, t: `pay_ger_t_${sufixo}` }
    expect((await s.from('cobrancas').insert([
      { id: ids.m, personal_id: cancelado.id, tipo: 'assinatura', plano_id: 'plano1', valor: 30, vencimento: hoje, status: 'PENDENTE' },
      { id: ids.t, personal_id: cancelado.id, tipo: 'troca', plano_id: 'plano2', valor: 5, vencimento: hoje, status: 'PENDENTE' },
    ])).error).toBeNull()
    expect(await cancelarMensalidadesAbertas(s, cancelado.id)).toBe(true)
    const r = await s.from('cobrancas').select('id,status').in('id', [ids.m, ids.t])
    const st = Object.fromEntries((r.data ?? []).map((x) => [x.id, x.status]))
    expect(st[ids.m]).toBe('CANCELADA')
    expect(st[ids.t]).toBe('PENDENTE')
    await s.from('cobrancas').delete().in('id', [ids.m, ids.t])
  })
})

describe('painel gerencial: lista de personais', () => {
  it('filtra por cidade, plano e situação, com CPF mascarado e total', async () => {
    const r = await admin.cliente.rpc('admin_personais_lista', { p_cidade: sufixo })
    expect(r.error).toBeNull()
    const linhas = r.data as LinhaPersonal[]
    expect(linhas.map((l) => l.id).sort()).toEqual([pago.id, vencido.id].sort())
    expect(linhas[0].total).toBe(2)
    const p = linhas.find((l) => l.id === pago.id)!
    expect(p.cpf_mascarado).toBe(`***.${cpfPago.slice(3, 6)}.${cpfPago.slice(6, 9)}-**`)
    expect(JSON.stringify(linhas)).not.toContain(cpfPago)
    expect(p.faixa_plano).toBe('plano2')

    const plano2 = (await admin.cliente.rpc('admin_personais_lista', { p_cidade: sufixo, p_plano: 'plano2' })).data as LinhaPersonal[]
    expect(plano2.map((l) => l.id)).toEqual([pago.id])
    const gratis = (await admin.cliente.rpc('admin_personais_lista', { p_cidade: sufixo, p_plano: 'gratis' })).data as LinhaPersonal[]
    expect(gratis.map((l) => l.id)).toEqual([vencido.id])
    const mes = (await admin.cliente.rpc('admin_personais_lista', { p_busca: sufixo, p_plano: 'mes_gratis' })).data as LinhaPersonal[]
    expect(mes.map((l) => l.id)).toEqual([novo.id])
    const analise = (await admin.cliente.rpc('admin_personais_lista', { p_busca: sufixo, p_situacao: 'em_analise' })).data as LinhaPersonal[]
    expect(analise.map((l) => l.id)).toEqual([novo.id])
  })

  it('pagina de N em N', async () => {
    const p1 = (await admin.cliente.rpc('admin_personais_lista', { p_busca: sufixo, p_por_pagina: 2, p_pagina: 1 })).data as LinhaPersonal[]
    const p2 = (await admin.cliente.rpc('admin_personais_lista', { p_busca: sufixo, p_por_pagina: 2, p_pagina: 2 })).data as LinhaPersonal[]
    expect(p1).toHaveLength(2)
    expect(p2).toHaveLength(1)
    expect(p1[0].total).toBe(3)
    expect((await admin.cliente.rpc('admin_personais_lista', { p_pagina: 0 })).error).not.toBeNull()
  })
})

describe('painel gerencial: ficha', () => {
  it('traz dados, plano, pagamentos, alunos, agenda e histórico', async () => {
    expect((await admin.cliente.rpc('desativar_cadastro', { p_personal: pago.id, p_motivo: 'Teste do histórico' })).error).toBeNull()
    expect((await admin.cliente.rpc('reativar_cadastro', { p_personal: pago.id })).error).toBeNull()

    const r = await admin.cliente.rpc('admin_ficha_personal', { p_personal: pago.id })
    expect(r.error).toBeNull()
    const f = r.data
    expect(f.dados.nome).toBe(`Pago Gerencial ${sufixo}`)
    expect(f.dados.email).toBe(pago.email)
    expect(f.dados.cpf_mascarado).toMatch(/^\*\*\*\.\d{3}\.\d{3}-\*\*$/)
    expect(JSON.stringify(f)).not.toContain(cpfPago)
    expect(f.situacao.situacao_cadastro).toBe('ativo')
    expect(f.plano.plano_em_vigor).toBe('plano2')
    expect(f.plano.em_mes_gratis).toBe(false)
    expect(f.plano.assinatura.plano_id).toBe('plano2')
    expect(f.cobrancas).toHaveLength(2)
    expect(f.alunos.total).toBe(2)
    expect(f.alunos.ativos).toBe(1)
    expect(f.agenda.proximas_7_dias).toBe(1)
    const hist = f.historico as { tipo: string; de: string; para: string; motivo: string | null; por: string }[]
    expect(hist[0]).toMatchObject({ tipo: 'situacao', de: 'desativado', para: 'ativo', por: 'admin' })
    expect(hist[1]).toMatchObject({ tipo: 'situacao', de: 'ativo', para: 'desativado', motivo: 'Teste do histórico', por: 'admin' })
  })

  it('um id que não existe devolve nulo', async () => {
    const r = await admin.cliente.rpc('admin_ficha_personal', { p_personal: '00000000-0000-0000-0000-000000000000' })
    expect(r.error).toBeNull()
    expect(r.data).toBeNull()
  })
})

describe('painel gerencial: alunos', () => {
  it('filtra por personal, situação e nome e mostra os outros personais da mesma pessoa', async () => {
    const doPago = (await admin.cliente.rpc('admin_alunos', { p_personal: pago.id })).data as LinhaAluno[]
    expect(doPago.map((a) => a.nome).sort()).toEqual([`Aluna Ativa ${sufixo}`, `Aluno Arquivado ${sufixo}`])
    expect(doPago[0].total).toBe(2)
    const arquivados = (await admin.cliente.rpc('admin_alunos', { p_personal: pago.id, p_situacao: 'arquivado' })).data as LinhaAluno[]
    expect(arquivados.map((a) => a.nome)).toEqual([`Aluno Arquivado ${sufixo}`])
    const porNome = (await admin.cliente.rpc('admin_alunos', { p_busca: `aluna ativa ${sufixo}` })).data as LinhaAluno[]
    expect(porNome).toHaveLength(2)
    const daAluna = porNome.find((a) => a.personal_id === pago.id)!
    expect(daAluna.outros_personais).toEqual([`Vencido Gerencial ${sufixo}`])
    expect((await admin.cliente.rpc('admin_alunos', { p_situacao: 'xyz' })).error).not.toBeNull()

    const opcoes = (await admin.cliente.rpc('admin_personais_opcoes')).data as { id: string; alunos: number }[]
    expect(opcoes.find((o) => o.id === pago.id)?.alunos).toBe(2)
  })
})

describe('painel gerencial: exportações', () => {
  it('exportar devolve as linhas e registra quem exportou', async () => {
    const pes = await admin.cliente.rpc('admin_exportar_personais', { p_cidade: sufixo })
    expect(pes.error).toBeNull()
    expect((pes.data as LinhaPersonal[]).map((l) => l.id).sort()).toEqual([pago.id, vencido.id].sort())
    const alu = await admin.cliente.rpc('admin_exportar_alunos', { p_personal: pago.id })
    expect(alu.error).toBeNull()
    expect(alu.data as LinhaAluno[]).toHaveLength(2)

    const reg = await s.from('exportacoes_admin').select('*').eq('admin_id', admin.id).order('id')
    expect(reg.error).toBeNull()
    expect(reg.data).toHaveLength(2)
    expect(reg.data![0]).toMatchObject({ tipo: 'personais', linhas: 2, filtros: { cidade: sufixo }, admin_nome: 'Personal de Teste' })
    expect(reg.data![1]).toMatchObject({ tipo: 'alunos', linhas: 2, filtros: { personal: pago.id } })
    // O admin também lê o registro.
    expect(((await admin.cliente.from('exportacoes_admin').select('id').eq('admin_id', admin.id)).data ?? [])).toHaveLength(2)
    await s.from('exportacoes_admin').delete().eq('admin_id', admin.id)
  })
})
