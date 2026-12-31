import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { clienteServico, criarPersonalTeste, forcarPlanoGratis, limparTeste } from './ajuda'

afterAll(async () => {
  await limparTeste()
})

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>
let a: Personal
let b: Personal

const SP = 'America/Sao_Paulo'

/** Data local de SP (yyyy-mm-dd) somada de n dias. */
function dataSP(somarDias = 0): Date {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: SP }).format(new Date())
  const d = new Date(`${hoje}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + somarDias)
  return d
}
const iso = (d: Date) => d.toISOString().slice(0, 10)

/** Próxima segunda-feira com pelo menos 1 dia de antecedência, mais n semanas. */
function segunda(semanas = 0): Date {
  const d = dataSP(1)
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1)
  d.setUTCDate(d.getUTCDate() + 7 * semanas)
  return d
}
/** Instante UTC (ISO) de uma data local de SP às HH:MM (SP = UTC-3, sem horário de verão). */
const em = (d: Date, hora: string) => new Date(`${iso(d)}T${hora}:00-03:00`).toISOString()

/** Dia futuro distante, para aulas avulsas que não interferem nas séries. */
// Dentro do teto de 1 ano da aula avulsa (0061): hoje + 366. n vai até 31.
const longe = (n: number) => dataSP(330 + n)

async function aluno(p: Personal, nome: string, extra: Record<string, unknown> = {}): Promise<string> {
  const { data, error } = await p.cliente
    .from('alunos').insert({ personal_id: p.id, nome, ...extra }).select('id').single()
  expect(error).toBeNull()
  return data!.id
}

async function marcar(p: Personal, inicio: string, extra: Record<string, unknown> = {}) {
  return p.cliente.rpc('marcar_aula', { p: { inicio, duracao_min: 60, vagas: 1, alunos: [], ...extra } })
}

beforeAll(async () => {
  a = await criarPersonalTeste()
  await forcarPlanoGratis(a.id)
  b = await criarPersonalTeste()
  await forcarPlanoGratis(b.id)
})

describe('aulas avulsas e choque de horário', () => {
  it('a 2ª aula sobreposta dá CHOQUE_HORARIO; aula cancelada não choca', async () => {
    const d = longe(0)
    const r1 = await marcar(a, em(d, '10:00'))
    expect(r1.error).toBeNull()
    const r2 = await marcar(a, em(d, '10:30'))
    expect(r2.error?.message).toContain('CHOQUE_HORARIO')
    expect(r2.error?.code).toBe('23P01')
    // colada no fim da primeira (10:00-11:00) não choca
    expect((await marcar(a, em(d, '11:00'))).error).toBeNull()

    const c = await a.cliente.rpc('cancelar_aula', { p_aula: r1.data, p_motivo: 'folga' })
    expect(c.error).toBeNull()
    expect((await marcar(a, em(d, '10:00'))).error).toBeNull()
    const { data } = await a.cliente.from('aulas').select('status, motivo_cancelamento').eq('id', r1.data).single()
    expect(data).toEqual({ status: 'cancelada', motivo_cancelamento: 'folga' })
  })

  it('alterar_aula que choca dá CHOQUE_HORARIO e mudar para horário livre funciona', async () => {
    const d = longe(1)
    const r1 = await marcar(a, em(d, '08:00'))
    const r2 = await marcar(a, em(d, '09:00'))
    const choque = await a.cliente.rpc('alterar_aula', { p_aula: r2.data, p_inicio: em(d, '08:30'), p_duracao_min: 60 })
    expect(choque.error?.message).toContain('CHOQUE_HORARIO')
    const ok = await a.cliente.rpc('alterar_aula', { p_aula: r2.data, p_inicio: em(d, '14:00'), p_duracao_min: 45 })
    expect(ok.error).toBeNull()
    expect(r1.error).toBeNull()
  })
})

describe('aula em grupo e alunos', () => {
  it('vagas = 2 com 3 alunos dá AULA_LOTADA; com 2 alunos funciona', async () => {
    const [x, y, z] = [await aluno(a, 'G1'), await aluno(a, 'G2'), await aluno(a, 'G3')]
    const d = longe(2)
    const lotada = await marcar(a, em(d, '10:00'), { vagas: 2, alunos: [x, y, z] })
    expect(lotada.error?.message).toContain('AULA_LOTADA')
    const ok = await marcar(a, em(d, '10:00'), { vagas: 2, alunos: [x, y] })
    expect(ok.error).toBeNull()
    const { data } = await a.cliente.from('aula_alunos').select('aluno_id').eq('aula_id', ok.data)
    expect(data).toHaveLength(2)
    // inserir um terceiro direto também é recusado pelo gatilho
    const extra = await a.cliente.from('aula_alunos').insert({ aula_id: ok.data, aluno_id: z })
    expect(extra.error?.message).toContain('AULA_LOTADA')
  })

  it('aluno arquivado dá ALUNO_BLOQUEADO', async () => {
    const arq = await aluno(a, 'Arquivado', { arquivado: true })
    const r = await marcar(a, em(longe(3), '10:00'), { alunos: [arq] })
    expect(r.error?.message).toContain('ALUNO_BLOQUEADO')
    // a aula não fica gravada (transação desfeita)
    const { data } = await a.cliente.from('aulas').select('id').eq('periodo', `[${em(longe(3), '10:00')},${em(longe(3), '11:00')})`)
    expect(data ?? []).toHaveLength(0)
  })
})

describe('séries semanais', () => {
  const entrada = (inicio: Date, extra: Record<string, unknown> = {}) => ({
    dias_semana: [1, 3, 5], hora: '07:00', duracao_min: 60, vagas: 1,
    inicio: iso(inicio), alunos: [], ...extra,
  })

  it('seg/qua/sex 07:00 gera 36 aulas em 12 semanas, todas às 07:00 de SP', async () => {
    const seg = segunda(0)
    const { data, error } = await b.cliente.rpc('criar_serie', { p: entrada(seg) })
    expect(error).toBeNull()
    expect(data.criadas).toBe(36)
    expect(data.conflitos).toEqual([])
    const { data: aulas } = await b.cliente.from('aulas').select('periodo, status').eq('serie_id', data.serie_id)
    expect(aulas).toHaveLength(36)
    const horas = new Set(aulas!.map((x) => {
      const ini = new Date(String(x.periodo).match(/"?\[?"?([^",]+)/)![1].replace(' ', 'T').replace(/\+00$/, 'Z'))
      return new Intl.DateTimeFormat('pt-BR', { timeZone: SP, hour: '2-digit', minute: '2-digit', hour12: false }).format(ini)
    }))
    expect([...horas]).toEqual(['07:00'])
    expect(aulas!.every((x) => x.status === 'marcada')).toBe(true)
  })

  it('aula avulsa na quarta da semana 5 vira conflito: criadas = 35', async () => {
    const seg = segunda(20) // semanas à frente, fora das séries do outro teste
    const quarta = new Date(seg); quarta.setUTCDate(quarta.getUTCDate() + 4 * 7 + 2)
    const avulsa = await marcar(a, em(quarta, '07:00'))
    expect(avulsa.error).toBeNull()
    const { data, error } = await a.cliente.rpc('criar_serie', { p: entrada(seg) })
    expect(error).toBeNull()
    expect(data.conflitos).toHaveLength(1)
    expect(new Date(data.conflitos[0]).toISOString()).toBe(em(quarta, '07:00'))
    expect(data.criadas).toBe(35)
  })

  it('cancelar_aula em uma da série não mexe nas outras', async () => {
    const seg = segunda(33)
    const { data } = await a.cliente.rpc('criar_serie', { p: entrada(seg, { dias_semana: [1] }) })
    expect(data.criadas).toBe(12)
    const { data: aulas } = await a.cliente.from('aulas').select('id').eq('serie_id', data.serie_id).order('periodo')
    const c = await a.cliente.rpc('cancelar_aula', { p_aula: aulas![3].id, p_motivo: 'feriado' })
    expect(c.error).toBeNull()
    const { data: depois } = await a.cliente.from('aulas').select('status').eq('serie_id', data.serie_id)
    expect(depois!.filter((x) => x.status === 'cancelada')).toHaveLength(1)
    expect(depois!.filter((x) => x.status === 'marcada')).toHaveLength(11)
    // estender não recria a cancelada
    const ext = await a.cliente.rpc('estender_series', { p_ate: iso(dataSP(60 * 7)) })
    expect(ext.error).toBeNull()
    const { data: novamente } = await a.cliente.from('aulas').select('id').eq('serie_id', data.serie_id).eq('id', aulas![3].id)
    expect(novamente).toHaveLength(1)
    const { data: todas } = await a.cliente.from('aulas').select('periodo').eq('serie_id', data.serie_id)
    const unicas = new Set(todas!.map((x) => x.periodo))
    expect(unicas.size).toBe(todas!.length)
  })

  it('cancelar_serie a partir da semana 4 cancela só as seguintes e estender não recria', async () => {
    const seg = segunda(36)
    const { data } = await b.cliente.rpc('criar_serie', { p: entrada(seg, { dias_semana: [1], hora: '06:00' }) })
    expect(data.criadas).toBe(12)
    const semana4 = new Date(seg); semana4.setUTCDate(semana4.getUTCDate() + 21)
    const c = await b.cliente.rpc('cancelar_serie', { p_serie: data.serie_id, p_a_partir: iso(semana4), p_motivo: 'saiu' })
    expect(c.error).toBeNull()
    expect(c.data).toBe(9)
    const { data: aulas } = await b.cliente.from('aulas').select('periodo, status').eq('serie_id', data.serie_id).order('periodo')
    expect(aulas!.filter((x) => x.status === 'marcada')).toHaveLength(3)
    expect(aulas!.filter((x) => x.status === 'cancelada')).toHaveLength(9)
    expect(aulas!.slice(0, 3).every((x) => x.status === 'marcada')).toBe(true)
    const ext = await b.cliente.rpc('estender_series', { p_ate: iso(dataSP(60 * 7)) })
    expect(ext.error).toBeNull()
    const { data: depois } = await b.cliente.from('aulas').select('id').eq('serie_id', data.serie_id)
    expect(depois).toHaveLength(12)
    const { data: serie } = await b.cliente.from('series_aula').select('fim').eq('id', data.serie_id).single()
    const dia = new Date(semana4); dia.setUTCDate(dia.getUTCDate() - 1)
    expect(serie!.fim).toBe(iso(dia))
  })

  it('estender_series gera as semanas além das 12 iniciais', async () => {
    const seg = segunda(30)
    const { data } = await a.cliente.rpc('criar_serie', { p: entrada(seg, { dias_semana: [2], hora: '05:00' }) })
    expect(data.criadas).toBe(12)
    const ate = new Date(seg); ate.setUTCDate(ate.getUTCDate() + 7 * 15)
    const ext = await a.cliente.rpc('estender_series', { p_ate: iso(ate) })
    expect(ext.error).toBeNull()
    expect(ext.data).toBeGreaterThanOrEqual(3)
    const { data: todas } = await a.cliente.from('aulas').select('id').eq('serie_id', data.serie_id)
    expect(todas!.length).toBeGreaterThanOrEqual(15)
  })

  it('alterar_serie a partir da semana 4 move as seguintes para o novo horário, sem duplicar', async () => {
    const seg = segunda(14)
    const { data } = await b.cliente.rpc('criar_serie', { p: entrada(seg, { dias_semana: [1], hora: '08:00' }) })
    expect(data.criadas).toBe(12)
    const semana4 = new Date(seg); semana4.setUTCDate(semana4.getUTCDate() + 21)
    const alt = await b.cliente.rpc('alterar_serie', { p_serie: data.serie_id, p_a_partir: iso(semana4), p: { hora: '18:00' } })
    expect(alt.error).toBeNull()
    expect(alt.data.criadas).toBe(12) // novo horizonte de 12 semanas a partir de p_a_partir
    expect(alt.data.conflitos).toEqual([])
    expect(alt.data.serie_id).not.toBe(data.serie_id)
    const { data: antigas } = await b.cliente.from('aulas').select('status').eq('serie_id', data.serie_id)
    expect(antigas!.filter((x) => x.status === 'marcada')).toHaveLength(3)
    expect(antigas!.filter((x) => x.status === 'cancelada')).toHaveLength(9)
    const { data: novas } = await b.cliente.from('aulas').select('ocorrencia').eq('serie_id', alt.data.serie_id)
    expect(novas).toHaveLength(12)
    expect(novas!.every((x) => new Date(x.ocorrencia).toISOString().slice(11, 16) === '21:00')).toBe(true) // 18:00 SP
    const ext = await b.cliente.rpc('estender_series', { p_ate: iso(dataSP(300)) })
    expect(ext.error).toBeNull()
    const { data: velhas2 } = await b.cliente.from('aulas').select('id').eq('serie_id', data.serie_id)
    expect(velhas2).toHaveLength(12)
    const { data: novas2 } = await b.cliente.from('aulas').select('ocorrencia').eq('serie_id', alt.data.serie_id)
    expect(new Set(novas2!.map((x) => x.ocorrencia)).size).toBe(novas2!.length)
    // UPDATE direto do horário é recusado
    const direto = await b.cliente.from('series_aula').update({ hora: '09:00' }).eq('id', alt.data.serie_id).select('id')
    expect(direto.error).not.toBeNull()
  })

  // apagar aluno virou arquivar; o personal não apaga nenhum (com ou sem aula).
  it('o personal não apaga aluno, com ou sem histórico de aula', async () => {
    const com = await aluno(b, 'Com histórico')
    const r = await marcar(b, em(longe(31), '10:00'), { alunos: [com] })
    expect(r.error).toBeNull()
    const del = await b.cliente.from('alunos').delete().eq('id', com)
    expect(del.error).not.toBeNull()
    const { data } = await b.cliente.from('alunos').select('id').eq('id', com)
    expect(data).toHaveLength(1)
    const sem = await aluno(b, 'Sem histórico')
    expect((await b.cliente.from('alunos').delete().eq('id', sem)).error).not.toBeNull()
    expect((await b.cliente.from('alunos').select('id').eq('id', sem)).data).toHaveLength(1)
  })

  it('alterar_serie ignora aluno arquivado da série antiga', async () => {
    const ativo = await aluno(b, 'Ativo da série')
    const saiu = await aluno(b, 'Saiu da série')
    const seg = segunda(22)
    const { data } = await b.cliente.rpc('criar_serie', { p: entrada(seg, { dias_semana: [2], hora: '03:00', vagas: 2, alunos: [ativo, saiu] }) })
    expect(data.criadas).toBe(12)
    expect((await b.cliente.from('alunos').update({ arquivado: true }).eq('id', saiu)).error).toBeNull()
    const semana3 = new Date(seg); semana3.setUTCDate(semana3.getUTCDate() + 14)
    const alt = await b.cliente.rpc('alterar_serie', { p_serie: data.serie_id, p_a_partir: iso(semana3), p: { hora: '04:00' } })
    expect(alt.error).toBeNull()
    const { data: sa } = await b.cliente.from('series_alunos').select('aluno_id').eq('serie_id', alt.data.serie_id)
    expect(sa).toEqual([{ aluno_id: ativo }])
    const { data: novas } = await b.cliente.from('aulas').select('id').eq('serie_id', alt.data.serie_id)
    const { data: vinc } = await b.cliente.from('aula_alunos').select('aluno_id, aula_id').in('aula_id', novas!.map((x) => x.id))
    expect(vinc).toHaveLength(novas!.length)
    expect(vinc!.every((v) => v.aluno_id === ativo)).toBe(true)
  })

  it('alterar_serie não recria aula cancelada "só esta", nem depois de estender_series', async () => {
    const seg = segunda(30)
    const { data } = await b.cliente.rpc('criar_serie', { p: entrada(seg, { dias_semana: [1, 3], hora: '05:00' }) })
    const quarta = new Date(seg); quarta.setUTCDate(quarta.getUTCDate() + 16) // quarta da 3ª semana
    const { data: velhas } = await b.cliente.from('aulas').select('id, ocorrencia').eq('serie_id', data.serie_id)
    const alvo = velhas!.find((x) => new Date(x.ocorrencia).toISOString() === em(quarta, '05:00'))!
    expect((await b.cliente.rpc('cancelar_aula', { p_aula: alvo.id })).error).toBeNull()
    const alt = await b.cliente.rpc('alterar_serie', { p_serie: data.serie_id, p_a_partir: iso(seg), p: { hora: '06:00' } })
    expect(alt.error).toBeNull()
    const naData = async () =>
      (await b.cliente.from('aulas').select('id').eq('serie_id', alt.data.serie_id).eq('ocorrencia', em(quarta, '06:00'))).data!
    expect(await naData()).toHaveLength(0)
    // até perto do teto de 1 ano; a série começa a no máx. ~218 dias, então sobram sempre >20 aulas
    expect((await b.cliente.rpc('estender_series', { p_ate: iso(dataSP(360)) })).error).toBeNull()
    expect(await naData()).toHaveLength(0)
    const { data: novas } = await b.cliente.from('aulas').select('ocorrencia').eq('serie_id', alt.data.serie_id)
    expect(novas!.length).toBeGreaterThan(20) // as outras datas existem
  })

  it('alterar_serie mantém a aula remarcada no horário novo, marcada e sem duplicar a data', async () => {
    const seg = segunda(44) // sempre dentro do teto de 1 ano (<= 8 + 308 + 14 dias), qualquer dia da semana
    const { data } = await b.cliente.rpc('criar_serie', { p: entrada(seg, { dias_semana: [1], hora: '10:00' }) })
    const dia = new Date(seg); dia.setUTCDate(dia.getUTCDate() + 14)
    const { data: velhas } = await b.cliente.from('aulas').select('id, ocorrencia').eq('serie_id', data.serie_id)
    const mov = velhas!.find((x) => new Date(x.ocorrencia).toISOString() === em(dia, '10:00'))!
    expect((await b.cliente.rpc('alterar_aula', { p_aula: mov.id, p_inicio: em(dia, '15:30'), p_duracao_min: 60 })).error).toBeNull()
    const alt = await b.cliente.rpc('alterar_serie', { p_serie: data.serie_id, p_a_partir: iso(seg), p: { hora: '11:00' } })
    expect(alt.error).toBeNull()
    const { data: depois } = await b.cliente.from('aulas').select('status, periodo').eq('id', mov.id).single()
    expect(depois!.status).toBe('marcada')
    expect(depois!.periodo).toMatch(/18:30/) // 15:30 SP = 18:30 UTC, ainda no horário remarcado
    const { data: nova } = await b.cliente.from('aulas').select('id').eq('serie_id', alt.data.serie_id).eq('ocorrencia', em(dia, '11:00'))
    expect(nova).toHaveLength(0) // sem duplicata na data da remarcada
    const { count } = await b.cliente.from('aulas').select('id', { count: 'exact', head: true }).eq('status', 'marcada').gte('periodo', '[' + em(dia, '00:00') + ',' + em(dia, '23:59') + ')')
    expect(count ?? 0).toBeGreaterThan(0)
  })

  it('cancelar_serie não cancela aula que já começou hoje', async () => {
    const seg = segunda(25)
    const { data } = await b.cliente.rpc('criar_serie', { p: entrada(seg, { dias_semana: [3], hora: '02:00' }) })
    const ini = new Date(Date.now() - 10 * 60 * 1000)
    // Ocorrência que já começou: só dá para montar pela service_role (o authenticated não grava
    // serie_id/ocorrencia desde a 0029).
    const ins = await clienteServico().from('aulas').insert({
      personal_id: b.id, serie_id: data.serie_id, ocorrencia: ini.toISOString(),
      periodo: `[${ini.toISOString()},${new Date(ini.getTime() + 60000).toISOString()})`,
    }).select('id').single()
    expect(ins.error).toBeNull()
    const c = await b.cliente.rpc('cancelar_serie', { p_serie: data.serie_id, p_a_partir: iso(dataSP(0)) })
    expect(c.error).toBeNull()
    const { data: aula } = await b.cliente.from('aulas').select('status').eq('id', ins.data!.id).single()
    expect(aula!.status).toBe('marcada')
    // fim não pode ser reaberto
    const reabre = await b.cliente.from('series_aula').update({ fim: null }).eq('id', data.serie_id).select('id')
    expect(reabre.error).not.toBeNull()
  })

  it('série com alunos leva os alunos para cada aula', async () => {
    const al = await aluno(a, 'Da série')
    const seg = segunda(38)
    const { data } = await a.cliente.rpc('criar_serie', { p: entrada(seg, { dias_semana: [4], hora: '04:00', alunos: [al] }) })
    expect(data.criadas).toBe(12)
    const { data: aulas } = await a.cliente.from('aulas').select('id').eq('serie_id', data.serie_id)
    const { data: vinc } = await a.cliente.from('aula_alunos').select('aula_id').eq('aluno_id', al)
    expect(vinc!.filter((v) => aulas!.some((x) => x.id === v.aula_id))).toHaveLength(12)
  })
})

describe('isolamento entre personais', () => {
  it('B não vê as aulas do A e não coloca aluno do A numa aula dele', async () => {
    const alunoA = await aluno(a, 'Só do A')
    const aulaA = await marcar(a, em(longe(10), '10:00'), { alunos: [alunoA] })
    expect(aulaA.error).toBeNull()

    const { data: vistas } = await b.cliente.from('aulas').select('id').eq('id', aulaA.data)
    expect(vistas).toEqual([])
    const { data: vinc } = await b.cliente.from('aula_alunos').select('aluno_id').eq('aula_id', aulaA.data)
    expect(vinc).toEqual([])

    // Os testes acima já usaram o limite de alterações de B; zera para checar só o isolamento.
    await clienteServico().from('alteracoes_agenda').delete().eq('personal_id', b.id)
    const aulaB = await marcar(b, em(longe(10), '10:00'))
    expect(aulaB.error).toBeNull()
    const r = await marcar(b, em(longe(10), '12:00'), { alunos: [alunoA] })
    expect(r.error).not.toBeNull()
    const direto = await b.cliente.from('aula_alunos').insert({ aula_id: aulaB.data, aluno_id: alunoA })
    expect(direto.error).not.toBeNull()
    // B também não cancela nem altera a aula do A
    expect((await b.cliente.rpc('cancelar_aula', { p_aula: aulaA.data })).error?.message).toContain('AULA_NAO_ENCONTRADA')
    expect((await b.cliente.rpc('alterar_aula', { p_aula: aulaA.data, p_inicio: em(longe(10), '15:00'), p_duracao_min: 30 })).error?.message)
      .toContain('AULA_NAO_ENCONTRADA')
  })

  it('anônimo não acessa a agenda', async () => {
    const { clienteAnonimo } = await import('./ajuda')
    const { data, error } = await clienteAnonimo().from('aulas').select('id')
    expect(data ?? []).toEqual([])
    expect(error).not.toBeNull()
  })
})

describe('horários de atendimento e bloqueios', () => {
  it('o dono grava e o outro não vê; fim deve ser maior que início', async () => {
    const ok = await a.cliente.rpc('salvar_horarios_atendimento', { p: [{ dia_semana: 1, inicio: '06:00', fim: '12:00' }] })
    expect(ok.error).toBeNull()
    const ruim = await a.cliente.rpc('salvar_horarios_atendimento', { p: [{ dia_semana: 1, inicio: '12:00', fim: '06:00' }] })
    expect(ruim.error).not.toBeNull()
    const dia7 = await a.cliente.rpc('salvar_horarios_atendimento', { p: [{ dia_semana: 7, inicio: '06:00', fim: '07:00' }] })
    expect(dia7.error).not.toBeNull()
    const { data } = await b.cliente.from('horarios_atendimento').select('id')
    expect(data).toEqual([])

    const bl = await a.cliente.from('bloqueios').insert({ personal_id: a.id, periodo: `[${em(longe(20), '00:00')},${em(longe(21), '00:00')})`, motivo: 'viagem' })
    expect(bl.error).toBeNull()
    const { data: vistos } = await b.cliente.from('bloqueios').select('id')
    expect(vistos).toEqual([])
    const invasao = await b.cliente.from('bloqueios').insert({ personal_id: a.id, periodo: `[${em(longe(22), '00:00')},${em(longe(23), '00:00')})` })
    expect(invasao.error).not.toBeNull()
  })
})
