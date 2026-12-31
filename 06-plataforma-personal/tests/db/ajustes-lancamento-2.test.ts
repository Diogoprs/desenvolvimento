// Ajustes antes do lançamento, segundo lote.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { clienteServico, criarPersonalTeste, limparTeste, encerrarComoServidor } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>

const s = clienteServico()
const SP = 'America/Sao_Paulo'
function dataSP(somarDias = 0): Date {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: SP }).format(new Date())
  const d = new Date(`${hoje}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + somarDias)
  return d
}
const iso = (d: Date) => d.toISOString().slice(0, 10)
const em = (d: Date, hora: string) => new Date(`${iso(d)}T${hora}:00-03:00`).toISOString()
const periodo = (ini: string, min: number) => `[${ini},${new Date(new Date(ini).getTime() + min * 60000).toISOString()})`

let a: Personal
let b: Personal
let admin: Personal

beforeAll(async () => {
  a = await criarPersonalTeste()
  b = await criarPersonalTeste()
  admin = await criarPersonalTeste()
  expect((await s.from('papeis').insert({ conta_id: admin.id, papel: 'admin' })).error).toBeNull()
})

afterAll(async () => {
  await limparTeste()
})

describe('E: aula avulsa com teto de data (1 ano) e duração de 15 a 300 minutos', () => {
  const marcar = (inicio: string, duracao: number) =>
    a.cliente.rpc('marcar_aula', { p: { inicio, duracao_min: duracao, vagas: 1, alunos: [] } })

  it('marcar_aula: dentro dos limites passa; nas bordas também', async () => {
    expect((await marcar(em(dataSP(3), '06:00'), 15)).error).toBeNull()
    expect((await marcar(em(dataSP(4), '06:00'), 300)).error).toBeNull()
    expect((await marcar(em(dataSP(366), '06:00'), 60)).error).toBeNull()
  })

  it('marcar_aula: duração fora de 15 a 300 é recusada', async () => {
    expect((await marcar(em(dataSP(5), '06:00'), 14)).error?.message).toContain('AULA_DURACAO')
    expect((await marcar(em(dataSP(5), '12:00'), 301)).error?.message).toContain('AULA_DURACAO')
  })

  it('marcar_aula: mais de 1 ano à frente é recusada', async () => {
    expect((await marcar(em(dataSP(367), '06:00'), 60)).error?.message).toContain('AULA_MUITO_LONGE')
    expect((await marcar(em(dataSP(3 * 365), '06:00'), 60)).error?.message).toContain('AULA_MUITO_LONGE')
  })

  it('INSERT direto: mesmas regras, inclusive período sem fim', async () => {
    const longe = await a.cliente.from('aulas').insert({ personal_id: a.id, periodo: periodo(em(dataSP(400), '07:00'), 60) })
    expect(longe.error?.message).toContain('AULA_MUITO_LONGE')
    const longa = await a.cliente.from('aulas').insert({ personal_id: a.id, periodo: periodo(em(dataSP(6), '07:00'), 600) })
    expect(longa.error?.message).toContain('AULA_DURACAO')
    const semFim = await a.cliente.from('aulas').insert({ personal_id: a.id, periodo: `[${em(dataSP(7), '07:00')},)` })
    expect(semFim.error?.message).toContain('AULA_DURACAO')
    const ok = await a.cliente.from('aulas').insert({ personal_id: a.id, periodo: periodo(em(dataSP(8), '07:00'), 45) })
    expect(ok.error).toBeNull()
  })

  it('alterar_aula de uma aula avulsa segue o teto', async () => {
    const r = await marcar(em(dataSP(9), '06:00'), 60)
    expect(r.error).toBeNull()
    const longe = await a.cliente.rpc('alterar_aula', { p_aula: r.data, p_inicio: em(dataSP(500), '06:00'), p_duracao_min: 60 })
    expect(longe.error?.message).toContain('AULA_MUITO_LONGE')
  })

  it('a série continua como era (as ocorrências não passam pela regra da aula avulsa)', async () => {
    const r = await a.cliente.rpc('criar_serie', {
      p: { dias_semana: [dataSP(10).getUTCDay()], hora: '22:00', duracao_min: 400, vagas: 1, inicio: iso(dataSP(10)), alunos: [] },
    })
    expect(r.error).toBeNull()
    expect(r.data.criadas).toBeGreaterThan(0)
  })

  it('a service_role (rotinas e testes) não passa pela regra', async () => {
    const r = await s.from('aulas').insert({ personal_id: a.id, periodo: '[2031-01-02 10:00+00,2031-01-02 11:00+00)' })
    expect(r.error).toBeNull()
  })
})

describe('F: limite_atual e inicio_ciclo_atual só do próprio personal', () => {
  it('de outro personal: SEM_PERMISSAO; o próprio passa', async () => {
    const outro = await a.cliente.rpc('limite_atual', { p_personal: b.id })
    expect(outro.error?.message).toContain('SEM_PERMISSAO')
    const ciclo = await a.cliente.rpc('inicio_ciclo_atual', { p_personal: b.id })
    expect(ciclo.error?.message).toContain('SEM_PERMISSAO')
    const proprio = await a.cliente.rpc('limite_atual', { p_personal: a.id })
    expect(proprio.error).toBeNull()
    expect(proprio.data).toBe(50)
    expect((await a.cliente.rpc('inicio_ciclo_atual', { p_personal: a.id })).error).toBeNull()
  })

  it('contar_alteracoes de outro personal também é recusada (lê inicio_ciclo_atual)', async () => {
    // contar_alteracoes é invoker: o RLS de alteracoes_agenda já esconde as linhas do outro personal. Se não
    // sobra linha, o Postgres nem chama inicio_ciclo_atual (depende do plano). Nos dois casos nada vaza.
    const r = await a.cliente.rpc('contar_alteracoes', { p_personal: b.id })
    if (r.error) expect(r.error.message).toContain('SEM_PERMISSAO')
    else expect(r.data).toBe(0)
  })

  it('o admin e a service_role consultam qualquer personal', async () => {
    const r = await admin.cliente.rpc('limite_atual', { p_personal: b.id })
    expect(r.error).toBeNull()
    expect(r.data).toBe(50)
    expect((await s.rpc('limite_atual', { p_personal: b.id })).data).toBe(50)
    expect((await s.rpc('inicio_ciclo_atual', { p_personal: b.id })).error).toBeNull()
  })

  it('os usos internos continuam: meus_limites, limite do plano ao gravar, página pública', async () => {
    const lim = await a.cliente.rpc('meus_limites')
    expect(lim.error).toBeNull()
    expect((lim.data as { limite: number }[]).every((l) => l.limite === 50)).toBe(true)
    expect((await a.cliente.from('academias').insert({ personal_id: a.id, nome: 'Academia H2' })).error).toBeNull()
    // perfil_publico (SECURITY DEFINER) chama item_liberado/limite_atual de outro personal: um visitante
    // logado continua vendo a página.
    const slug = `h2-${b.id.slice(0, 8)}`
    expect((await s.from('personais').update({ slug, publicado: true, situacao_cadastro: 'ativo' }).eq('id', b.id)).error).toBeNull()
    expect((await s.from('academias').insert({ personal_id: b.id, nome: 'Academia Pública H2' })).error).toBeNull()
    const pub = await a.cliente.rpc('perfil_publico', { p_slug: slug })
    expect(pub.error).toBeNull()
    expect(JSON.stringify(pub.data)).toContain('Academia Pública H2')
  })

  it('a função interna não é exposta pela API', async () => {
    const r = await a.cliente.schema('interno').rpc('limite_atual', { p_personal: b.id })
    expect(r.error).not.toBeNull()
    expect(r.data).toBeNull()
  })

  it('sessão com a verificação pendente e conta encerrada: recusadas também para o próprio id', async () => {
    const p = await criarPersonalTeste()
    expect((await s.from('segundo_fator').insert({ conta_id: p.id, ligado: true, ligado_em: new Date().toISOString() })).error).toBeNull()
    expect((await p.cliente.rpc('limite_atual', { p_personal: p.id })).error?.message).toContain('VERIFICACAO_PENDENTE')
    expect((await p.cliente.rpc('meus_limites')).error?.message).toContain('VERIFICACAO_PENDENTE')

    const q = await criarPersonalTeste()
    expect((await encerrarComoServidor(q.id)).error).toBeNull()
    expect((await q.cliente.rpc('inicio_ciclo_atual', { p_personal: q.id })).error?.message).toContain('CONTA_ENCERRADA')
  })
})

describe('G: pendência para evento do Asaas que não pôde ser processado', () => {
  it('o tipo evento_com_erro é aceito', async () => {
    const id = `pay_h2_${Date.now()}`
    const r = await s.rpc('registrar_pendencia_asaas', {
      p_tipo: 'evento_com_erro', p_asaas_id: id, p_personal: null, p_valor: null, p_erro: 'BANCO_23503',
    })
    expect(r.error).toBeNull()
    expect((await s.from('pendencias_asaas').delete().eq('asaas_id', id)).error).toBeNull()
  })
})
