import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { clienteServico, criarPersonalTeste, forcarPlanoGratis, limparTeste } from './ajuda'

afterAll(async () => {
  await limparTeste()
})

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>
let p: Personal
const servico = clienteServico()

const SP = 'America/Sao_Paulo'
function dataSP(somarDias = 0): Date {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: SP }).format(new Date())
  const d = new Date(`${hoje}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + somarDias)
  return d
}
const iso = (d: Date) => d.toISOString().slice(0, 10)
const em = (d: Date, hora: string) => new Date(`${iso(d)}T${hora}:00-03:00`).toISOString()
/**
 * Dia futuro longe das séries deste arquivo (200+ e 950+) e dentro do teto de 1 ano da aula avulsa (0061).
 * n vai até 34.
 */
const longe = (n: number) => dataSP(120 + n)

async function marcar(inicio: string) {
  const r = await p.cliente.rpc('marcar_aula', { p: { inicio, duracao_min: 60, vagas: 1, alunos: [] } })
  expect(r.error).toBeNull()
  return r.data as string
}
async function usadas(): Promise<number> {
  const r = await p.cliente.rpc('alteracoes_usadas')
  expect(r.error).toBeNull()
  return r.data as number
}
const horario = (dia: number, inicio = '06:00', fim = '12:00') => ({ dia_semana: dia, inicio, fim })
const salvar = (lista: unknown[]) => p.cliente.rpc('salvar_horarios_atendimento', { p: lista })

beforeAll(async () => {
  p = await criarPersonalTeste()
  await forcarPlanoGratis(p.id)
})

beforeEach(async () => {
  await servico.from('alteracoes_agenda').delete().eq('personal_id', p.id)
  await servico.from('horarios_atendimento').delete().eq('personal_id', p.id)
})

describe('limite de alterações de agenda', () => {
  it('10 alterações passam (5 já registradas + 5 alterar_aula) e a 11ª dá LIMITE_PLANO:alteracoes sem mudar a aula', async () => {
    const d = longe(0)
    const aula = await marcar(em(d, '08:00'))
    await servico.from('alteracoes_agenda').insert(Array.from({ length: 5 }, () => ({ personal_id: p.id, tipo: 'aula' })))
    for (let i = 1; i <= 5; i++) {
      const r = await p.cliente.rpc('alterar_aula', { p_aula: aula, p_inicio: em(d, `${String(8 + i).padStart(2, '0')}:00`), p_duracao_min: 60 })
      expect(r.error).toBeNull()
    }
    expect(await usadas()).toBe(10)
    const antes = await p.cliente.from('aulas').select('periodo').eq('id', aula).single()
    const sexta = await p.cliente.rpc('alterar_aula', { p_aula: aula, p_inicio: em(d, '20:00'), p_duracao_min: 30 })
    expect(sexta.error?.message).toContain('LIMITE_PLANO:alteracoes')
    const depois = await p.cliente.from('aulas').select('periodo').eq('id', aula).single()
    expect(depois.data!.periodo).toBe(antes.data!.periodo)
    expect(await usadas()).toBe(10)
  })

  it('alteração recusada por outro motivo (choque) não conta', async () => {
    const d = longe(1)
    await marcar(em(d, '08:00'))
    const outra = await marcar(em(d, '10:00'))
    const r = await p.cliente.rpc('alterar_aula', { p_aula: outra, p_inicio: em(d, '08:30'), p_duracao_min: 60 })
    expect(r.error?.message).toContain('CHOQUE_HORARIO')
    expect(await usadas()).toBe(0)
  })

  it('alterar_serie conta 1', async () => {
    const seg = dataSP(950)
    const s = await p.cliente.rpc('criar_serie', {
      p: { inicio: iso(seg), dias_semana: [seg.getUTCDay()], hora: '07:00', duracao_min: 60, vagas: 1, alunos: [] },
    })
    expect(s.error).toBeNull()
    expect(await usadas()).toBe(0)
    const alt = await p.cliente.rpc('alterar_serie', { p_serie: s.data.serie_id, p_a_partir: iso(seg), p: { hora: '08:00' } })
    expect(alt.error).toBeNull()
    expect(await usadas()).toBe(1)
  })

  it('cancelar aula e série (dentro dos 3 livres), marcar aula e criar série não gastam alteração', async () => {
    const d = longe(2)
    const aula = await marcar(em(d, '09:00'))
    const seg = dataSP(960)
    const s = await p.cliente.rpc('criar_serie', {
      p: { inicio: iso(seg), dias_semana: [seg.getUTCDay()], hora: '07:00', duracao_min: 60, vagas: 1, alunos: [] },
    })
    expect(s.error).toBeNull()
    expect((await p.cliente.rpc('cancelar_aula', { p_aula: aula, p_motivo: null })).error).toBeNull()
    expect((await p.cliente.rpc('cancelar_serie', { p_serie: s.data.serie_id, p_a_partir: iso(seg), p_motivo: null })).error).toBeNull()
    expect(await usadas()).toBe(0)
  })

  it('salvar horários: a 1ª vez não conta, a 2ª com mudança conta, salvar igual não conta', async () => {
    expect((await salvar([horario(1), horario(3)])).error).toBeNull()
    expect(await usadas()).toBe(0)
    expect((await salvar([horario(3), horario(1)])).error).toBeNull() // igual, outra ordem
    expect(await usadas()).toBe(0)
    expect((await salvar([horario(1), horario(3), horario(5)])).error).toBeNull()
    expect(await usadas()).toBe(1)
    const { data } = await p.cliente.from('horarios_atendimento').select('dia_semana').order('dia_semana')
    expect(data!.map((h) => h.dia_semana)).toEqual([1, 3, 5])
  })

  it('salvar horários além do limite dá LIMITE_PLANO:alteracoes e mantém as regras', async () => {
    await servico.from('alteracoes_agenda').insert(Array.from({ length: 5 }, () => ({ personal_id: p.id, tipo: 'atendimento' })))
    await salvar([horario(1)])
    for (let dia = 2; dia <= 6; dia++) expect((await salvar([horario(dia)])).error).toBeNull()
    expect(await usadas()).toBe(10)
    const r = await salvar([horario(0)])
    expect(r.error?.message).toContain('LIMITE_PLANO:alteracoes')
    const { data } = await p.cliente.from('horarios_atendimento').select('dia_semana')
    expect(data!.map((h) => h.dia_semana)).toEqual([6])
  })

  it('horário inválido recusa e não conta', async () => {
    await salvar([horario(1)])
    const ruim = await salvar([horario(2, '12:00', '06:00')])
    expect(ruim.error).not.toBeNull()
    expect(await usadas()).toBe(0)
  })

  it('gravação direta em horarios_atendimento e alteracoes_agenda é recusada', async () => {
    const ins = await p.cliente.from('horarios_atendimento').insert({ personal_id: p.id, dia_semana: 1, inicio: '06:00', fim: '07:00' })
    expect(ins.error).not.toBeNull()
    await salvar([horario(1)])
    const upd = await p.cliente.from('horarios_atendimento').update({ fim: '13:00' }).eq('personal_id', p.id)
    expect(upd.error).not.toBeNull()
    const del = await p.cliente.from('horarios_atendimento').delete().eq('personal_id', p.id)
    expect(del.error).not.toBeNull()
    const falso = await p.cliente.from('alteracoes_agenda').insert({ personal_id: p.id, tipo: 'aula' })
    expect(falso.error).not.toBeNull()
  })

  it('alterações de um ciclo anterior não contam', async () => {
    const { data: inicio } = await servico.rpc('inicio_ciclo_atual', { p_personal: p.id })
    const antes = new Date(Date.parse(inicio as string) - 86_400_000).toISOString()
    const velhas = Array.from({ length: 10 }, () => ({ personal_id: p.id, tipo: 'aula', criado_em: antes }))
    expect((await servico.from('alteracoes_agenda').insert(velhas)).error).toBeNull()
    expect(await usadas()).toBe(0)
    const d = longe(3)
    const aula = await marcar(em(d, '08:00'))
    const r = await p.cliente.rpc('alterar_aula', { p_aula: aula, p_inicio: em(d, '09:00'), p_duracao_min: 60 })
    expect(r.error).toBeNull()
    expect(await usadas()).toBe(1)
  })

  it('inicio_ciclo_atual é o último "mesmo dia do mês" do cadastro, no máximo hoje', async () => {
    const { data: inicio } = await servico.rpc('inicio_ciclo_atual', { p_personal: p.id })
    const t = Date.parse(inicio as string)
    expect(t).toBeLessThanOrEqual(Date.now())
    expect(Date.now() - t).toBeLessThan(32 * 86_400_000)
    const { data: c } = await servico.from('contas').select('criado_em').eq('id', p.id).single()
    const dia = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: SP }).format(new Date(iso))
    const diaCad = Number(dia(c!.criado_em).slice(8))
    const diaCiclo = Number(dia(inicio as string).slice(8))
    // igual ao dia do cadastro, ou o último dia de um mês mais curto
    expect(diaCiclo <= diaCad).toBe(true)
  })

  it('meus_limites mostra alteracoes com usado e limite', async () => {
    const d = longe(4)
    const aula = await marcar(em(d, '08:00'))
    await p.cliente.rpc('alterar_aula', { p_aula: aula, p_inicio: em(d, '09:00'), p_duracao_min: 60 })
    const l = await p.cliente.rpc('meus_limites')
    expect(l.error).toBeNull()
    expect(l.data).toContainEqual({ item: 'alteracoes', usado: 1, limite: 10 })
    expect(l.data).toContainEqual({ item: 'fotos', usado: 0, limite: 10 })
    expect(l.data).toHaveLength(6)
  })
})

describe('limite de alterações: brechas fechadas (0019)', () => {
  it('update direto de aulas.periodo pelo dono é recusado e a aula não muda', async () => {
    const d = longe(10)
    const aula = await marcar(em(d, '08:00'))
    const antes = await p.cliente.from('aulas').select('periodo').eq('id', aula).single()
    const novo = `[${em(d, '10:00')},${em(d, '11:00')})`
    const r = await p.cliente.from('aulas').update({ periodo: novo }).eq('id', aula)
    expect(r.error).not.toBeNull()
    const depois = await p.cliente.from('aulas').select('periodo').eq('id', aula).single()
    expect(depois.data!.periodo).toBe(antes.data!.periodo)
  })

  it('alterar_aula em aula de outro personal é recusada e não conta', async () => {
    const outro = await criarPersonalTeste()
    await forcarPlanoGratis(outro.id)
    const r0 = await outro.cliente.rpc('marcar_aula', { p: { inicio: em(longe(11), '08:00'), duracao_min: 60, vagas: 1, alunos: [] } })
    expect(r0.error).toBeNull()
    const r = await p.cliente.rpc('alterar_aula', { p_aula: r0.data, p_inicio: em(longe(11), '09:00'), p_duracao_min: 60 })
    expect(r.error?.message).toContain('AULA_NAO_ENCONTRADA')
    expect(await usadas()).toBe(0)
  })

  it('alterar_aula (definer) muda o horário da própria aula e conta; cancelar ainda funciona', async () => {
    const d = longe(12)
    const aula = await marcar(em(d, '08:00'))
    const r = await p.cliente.rpc('alterar_aula', { p_aula: aula, p_inicio: em(d, '09:00'), p_duracao_min: 45 })
    expect(r.error).toBeNull()
    expect(await usadas()).toBe(1)
    const { data } = await p.cliente.from('aulas').select('periodo').eq('id', aula).single()
    expect(data!.periodo).toContain('12:00:00') // 09:00 em São Paulo = 12:00 UTC
    expect((await p.cliente.rpc('cancelar_aula', { p_aula: aula, p_motivo: null })).error).toBeNull()
  })

  it('duas alterar_aula ao mesmo tempo com 9 usadas: só uma passa', async () => {
    const d = longe(13)
    const a1 = await marcar(em(d, '08:00'))
    const a2 = await marcar(em(d, '12:00'))
    await servico.from('alteracoes_agenda').insert(Array.from({ length: 9 }, () => ({ personal_id: p.id, tipo: 'aula' })))
    const [r1, r2] = await Promise.all([
      p.cliente.rpc('alterar_aula', { p_aula: a1, p_inicio: em(d, '09:00'), p_duracao_min: 60 }),
      p.cliente.rpc('alterar_aula', { p_aula: a2, p_inicio: em(d, '14:00'), p_duracao_min: 60 }),
    ])
    const erros = [r1, r2].filter((r) => r.error)
    expect(erros).toHaveLength(1)
    expect(erros[0].error!.message).toContain('LIMITE_PLANO:alteracoes')
    expect(await usadas()).toBe(10)
  })

  it('adicionar_horario_atendimento: duas chamadas ao mesmo tempo persistem as duas regras', async () => {
    await salvar([horario(0)]) // 1ª configuração (não conta)
    const [a, b] = await Promise.all([
      p.cliente.rpc('adicionar_horario_atendimento', { p: [horario(1)] }),
      p.cliente.rpc('adicionar_horario_atendimento', { p: [horario(2)] }),
    ])
    expect(a.error).toBeNull()
    expect(b.error).toBeNull()
    const { data } = await p.cliente.from('horarios_atendimento').select('dia_semana').order('dia_semana')
    expect(data!.map((h) => h.dia_semana)).toEqual([0, 1, 2])
    expect(await usadas()).toBe(2)
  })

  it('adicionar: 1ª configuração e regra repetida não contam; remover conta 1 e recusa id inexistente', async () => {
    expect((await p.cliente.rpc('adicionar_horario_atendimento', { p: [horario(1), horario(2)] })).error).toBeNull()
    expect(await usadas()).toBe(0)
    expect((await p.cliente.rpc('adicionar_horario_atendimento', { p: [horario(1)] })).error).toBeNull()
    expect(await usadas()).toBe(0)
    const { data } = await p.cliente.from('horarios_atendimento').select('id, dia_semana').order('dia_semana')
    expect(data).toHaveLength(2)
    expect((await p.cliente.rpc('remover_horario_atendimento', { p_id: data![0].id })).error).toBeNull()
    expect(await usadas()).toBe(1)
    const de = await p.cliente.rpc('remover_horario_atendimento', { p_id: data![0].id })
    expect(de.error?.message).toContain('HORARIO_NAO_ENCONTRADO')
    expect(await usadas()).toBe(1)
  })

  it('ciclo: cadastro no dia 31 em mês de 30 dias, fevereiro e ano bissexto', async () => {
    const ciclo = async (cad: string, hoje: string) => {
      const r = await servico.rpc('ciclo_inicio_em', { p_cadastro: cad, p_hoje: hoje })
      expect(r.error).toBeNull()
      return new Date(r.data as string).toISOString()
    }
    const sp = (d: string) => new Date(`${d}T00:00:00-03:00`).toISOString()
    expect(await ciclo('2026-01-31', '2026-04-30')).toBe(sp('2026-04-30')) // abril tem 30 dias
    expect(await ciclo('2026-01-31', '2026-04-29')).toBe(sp('2026-03-31'))
    expect(await ciclo('2026-01-31', '2026-03-05')).toBe(sp('2026-02-28')) // fevereiro
    expect(await ciclo('2026-01-31', '2026-03-30')).toBe(sp('2026-02-28'))
    expect(await ciclo('2026-01-31', '2026-03-31')).toBe(sp('2026-03-31'))
    expect(await ciclo('2028-01-31', '2028-03-05')).toBe(sp('2028-02-29')) // bissexto
    expect(await ciclo('2026-01-15', '2026-01-14')).toBe(sp('2025-12-15')) // vira o ano
  })
})

describe('cancelamentos livres (3 por ciclo)', () => {
  const cancelar = (aula: string) => p.cliente.rpc('cancelar_aula', { p_aula: aula, p_motivo: null })
  const status = async (aula: string) =>
    ((await p.cliente.from('aulas').select('status').eq('id', aula).single()).data as { status: string }).status
  const painel = async () => {
    const r = await p.cliente.rpc('meus_cancelamentos')
    expect(r.error).toBeNull()
    return (r.data as { usados: number; livres: number }[])[0]
  }

  it('os 3 primeiros não gastam alteração e o 4º gasta 1; a franquia é 3', async () => {
    const d = longe(20)
    const aulas = [await marcar(em(d, '07:00')), await marcar(em(d, '09:00')), await marcar(em(d, '11:00')), await marcar(em(d, '13:00'))]
    expect(await painel()).toEqual({ usados: 0, livres: 3 })
    for (let i = 0; i < 3; i++) expect((await cancelar(aulas[i])).error).toBeNull()
    expect(await usadas()).toBe(0)
    expect(await painel()).toEqual({ usados: 3, livres: 3 })
    expect((await cancelar(aulas[3])).error).toBeNull()
    expect(await usadas()).toBe(1)
    expect(await painel()).toEqual({ usados: 4, livres: 3 })
    const { data } = await servico.from('alteracoes_agenda').select('tipo, consome').eq('personal_id', p.id)
    expect(data!.filter((x) => x.tipo === 'cancelamento' && !x.consome)).toHaveLength(3)
    expect(data!.filter((x) => x.tipo === 'cancelamento' && x.consome)).toHaveLength(1)
  })

  it('cancelar_serie conta 1 cancelamento (não 1 por aula)', async () => {
    const seg = dataSP(200)
    const s = await p.cliente.rpc('criar_serie', {
      p: { inicio: iso(seg), dias_semana: [seg.getUTCDay()], hora: '07:00', duracao_min: 60, vagas: 1, alunos: [] },
    })
    expect(s.error).toBeNull()
    const c = await p.cliente.rpc('cancelar_serie', { p_serie: s.data.serie_id, p_a_partir: iso(seg), p_motivo: null })
    expect(c.error).toBeNull()
    expect(c.data).toBeGreaterThan(1)
    expect(await painel()).toEqual({ usados: 1, livres: 3 })
    expect(await usadas()).toBe(0)
  })

  it('alterar_serie conta 1 alteração e nenhum cancelamento', async () => {
    const seg = dataSP(980)
    const s = await p.cliente.rpc('criar_serie', {
      p: { inicio: iso(seg), dias_semana: [seg.getUTCDay()], hora: '07:00', duracao_min: 60, vagas: 1, alunos: [] },
    })
    expect(s.error).toBeNull()
    const alt = await p.cliente.rpc('alterar_serie', { p_serie: s.data.serie_id, p_a_partir: iso(seg), p: { hora: '08:00' } })
    expect(alt.error).toBeNull()
    expect(await usadas()).toBe(1)
    expect(await painel()).toEqual({ usados: 0, livres: 3 })
    // mesmo com a franquia esgotada, alterar_serie continua custando só 1 alteração
    await servico.from('alteracoes_agenda').insert(Array.from({ length: 3 }, () => ({ personal_id: p.id, tipo: 'cancelamento', consome: false })))
    const seg2 = dataSP(990)
    const s2 = await p.cliente.rpc('criar_serie', {
      p: { inicio: iso(seg2), dias_semana: [seg2.getUTCDay()], hora: '07:00', duracao_min: 60, vagas: 1, alunos: [] },
    })
    const alt2 = await p.cliente.rpc('alterar_serie', { p_serie: s2.data.serie_id, p_a_partir: iso(seg2), p: { hora: '08:00' } })
    expect(alt2.error).toBeNull()
    expect(await usadas()).toBe(2)
    expect(await painel()).toEqual({ usados: 3, livres: 3 })
  })

  it('com a franquia esgotada e as alterações no limite, o cancelamento é recusado e nada muda', async () => {
    const d = longe(21)
    const aula = await marcar(em(d, '08:00'))
    await servico.from('alteracoes_agenda').insert([
      ...Array.from({ length: 3 }, () => ({ personal_id: p.id, tipo: 'cancelamento', consome: false })),
      ...Array.from({ length: 10 }, () => ({ personal_id: p.id, tipo: 'aula', consome: true })),
    ])
    const r = await cancelar(aula)
    expect(r.error?.message).toContain('LIMITE_PLANO:alteracoes')
    expect(await status(aula)).toBe('marcada')
    expect(await usadas()).toBe(10)
    expect(await painel()).toEqual({ usados: 3, livres: 3 })
    // a série também é recusada, sem encerrar nem cancelar nada
    const seg = dataSP(250)
    const s = await p.cliente.rpc('criar_serie', {
      p: { inicio: iso(seg), dias_semana: [seg.getUTCDay()], hora: '07:00', duracao_min: 60, vagas: 1, alunos: [] },
    })
    const cs = await p.cliente.rpc('cancelar_serie', { p_serie: s.data.serie_id, p_a_partir: iso(seg), p_motivo: null })
    expect(cs.error?.message).toContain('LIMITE_PLANO:alteracoes')
    const { count } = await servico.from('aulas').select('id', { count: 'exact', head: true }).eq('serie_id', s.data.serie_id).eq('status', 'marcada')
    expect(count).toBeGreaterThan(1)
  })

  it('cancelamento que falha (aula inexistente) não gasta franquia', async () => {
    const r = await cancelar('00000000-0000-0000-0000-000000000000')
    expect(r.error?.message).toContain('AULA_NAO_ENCONTRADA')
    expect(await painel()).toEqual({ usados: 0, livres: 3 })
  })

  it('dois cancelamentos ao mesmo tempo usam a última livre e a última alteração; o próximo é recusado', async () => {
    const d = longe(22)
    const a1 = await marcar(em(d, '08:00'))
    const a2 = await marcar(em(d, '10:00'))
    await servico.from('alteracoes_agenda').insert([
      ...Array.from({ length: 2 }, () => ({ personal_id: p.id, tipo: 'cancelamento', consome: false })),
      ...Array.from({ length: 9 }, () => ({ personal_id: p.id, tipo: 'aula', consome: true })),
    ])
    const rs = await Promise.all([cancelar(a1), cancelar(a2)])
    // uma usa a 3ª livre, a outra a 10ª alteração (sem corrida); a terceira tentativa é recusada
    expect(rs.filter((r) => r.error).length).toBe(0)
    expect(await usadas()).toBe(10)
    const a3 = await marcar(em(d, '12:00'))
    expect((await cancelar(a3)).error?.message).toContain('LIMITE_PLANO:alteracoes')
  })

  it('o cliente não consegue chamar registrar_cancelamento de outro nem sem sessão', async () => {
    const { clienteAnonimo } = await import('./ajuda')
    const r = await clienteAnonimo().rpc('registrar_cancelamento')
    expect(r.error).not.toBeNull()
  })
})

describe('cancelamentos: caminho direto da API fechado (0028)', () => {
  const status = async (aula: string) =>
    ((await servico.from('aulas').select('status').eq('id', aula).single()).data as { status: string }).status
  const serieNova = async (dias: number) => {
    const seg = dataSP(dias)
    const s = await p.cliente.rpc('criar_serie', {
      p: { inicio: iso(seg), dias_semana: [seg.getUTCDay()], hora: '05:00', duracao_min: 60, vagas: 1, alunos: [] },
    })
    expect(s.error).toBeNull()
    return { seg, id: s.data.serie_id as string }
  }

  it('update direto de aulas.status / motivo_cancelamento pelo dono é recusado e a aula segue marcada', async () => {
    const aula = await marcar(em(longe(30), '08:00'))
    const r = await p.cliente.from('aulas').update({ status: 'cancelada' }).eq('id', aula)
    expect(r.error).not.toBeNull()
    const m = await p.cliente.from('aulas').update({ motivo_cancelamento: 'x' }).eq('id', aula)
    expect(m.error).not.toBeNull()
    expect(await status(aula)).toBe('marcada')
  })

  it('delete direto de aula pelo dono é recusado e a aula continua', async () => {
    const aula = await marcar(em(longe(31), '08:00'))
    const r = await p.cliente.from('aulas').delete().eq('id', aula)
    expect(r.error).not.toBeNull()
    expect(await status(aula)).toBe('marcada')
  })

  it('update direto de aulas.serie_id / ocorrencia é recusado', async () => {
    const s = await serieNova(300)
    const { data: aulas } = await servico.from('aulas').select('id').eq('serie_id', s.id).limit(1)
    const r = await p.cliente.from('aulas').update({ serie_id: null, ocorrencia: null }).eq('id', aulas![0].id)
    expect(r.error).not.toBeNull()
    const { data: depois } = await servico.from('aulas').select('serie_id').eq('id', aulas![0].id).single()
    expect(depois!.serie_id).toBe(s.id)
  })

  it('update direto de series_aula.fim e delete de series_aula são recusados', async () => {
    const s = await serieNova(305)
    const fim = await p.cliente.from('series_aula').update({ fim: iso(s.seg) }).eq('id', s.id)
    expect(fim.error).not.toBeNull()
    const del = await p.cliente.from('series_aula').delete().eq('id', s.id)
    expect(del.error).not.toBeNull()
    const { data } = await servico.from('series_aula').select('fim').eq('id', s.id).single()
    expect(data!.fim).toBeNull()
  })

  it('com a franquia e as alterações esgotadas, nenhum caminho direto cancela a aula', async () => {
    const aula = await marcar(em(longe(32), '08:00'))
    await servico.from('alteracoes_agenda').insert([
      ...Array.from({ length: 3 }, () => ({ personal_id: p.id, tipo: 'cancelamento', consome: false })),
      ...Array.from({ length: 10 }, () => ({ personal_id: p.id, tipo: 'aula', consome: true })),
    ])
    expect((await p.cliente.from('aulas').update({ status: 'cancelada' }).eq('id', aula)).error).not.toBeNull()
    expect((await p.cliente.from('aulas').delete().eq('id', aula)).error).not.toBeNull()
    expect((await p.cliente.rpc('cancelar_aula', { p_aula: aula, p_motivo: null })).error?.message).toContain('LIMITE_PLANO:alteracoes')
    expect(await status(aula)).toBe('marcada')
  })

  it('cancelar_aula / cancelar_serie / alterar_serie (definer) em item de outro personal: recusa e não conta', async () => {
    const outro = await criarPersonalTeste()
    await forcarPlanoGratis(outro.id)
    const a = await outro.cliente.rpc('marcar_aula', { p: { inicio: em(longe(33), '08:00'), duracao_min: 60, vagas: 1, alunos: [] } })
    expect(a.error).toBeNull()
    const seg = dataSP(320)
    const s = await outro.cliente.rpc('criar_serie', {
      p: { inicio: iso(seg), dias_semana: [seg.getUTCDay()], hora: '05:00', duracao_min: 60, vagas: 1, alunos: [] },
    })
    expect(s.error).toBeNull()
    const ca = await p.cliente.rpc('cancelar_aula', { p_aula: a.data, p_motivo: null })
    expect(ca.error?.message).toContain('AULA_NAO_ENCONTRADA')
    const cs = await p.cliente.rpc('cancelar_serie', { p_serie: s.data.serie_id, p_a_partir: iso(seg), p_motivo: null })
    expect(cs.error?.message).toContain('SERIE_NAO_ENCONTRADA')
    const as = await p.cliente.rpc('alterar_serie', { p_serie: s.data.serie_id, p_a_partir: iso(seg), p: { hora: '09:00' } })
    expect(as.error?.message).toContain('SERIE_NAO_ENCONTRADA')
    expect(((await servico.from('aulas').select('status').eq('id', a.data).single()).data as { status: string }).status).toBe('marcada')
    const { count } = await servico.from('aulas').select('id', { count: 'exact', head: true }).eq('serie_id', s.data.serie_id).eq('status', 'marcada')
    expect(count).toBeGreaterThan(1)
    const { count: registros } = await servico.from('alteracoes_agenda').select('id', { count: 'exact', head: true }).eq('personal_id', p.id)
    expect(registros).toBe(0)
  })

  it('alterar_serie (definer) recusa tipo de treino de outro personal', async () => {
    const outro = await criarPersonalTeste()
    const t = await outro.cliente.from('tipos_treino').insert({ personal_id: outro.id, nome: 'Alheio' }).select('id').single()
    expect(t.error).toBeNull()
    const s = await serieNova(310)
    const r = await p.cliente.rpc('alterar_serie', { p_serie: s.id, p_a_partir: iso(s.seg), p: { tipo_treino_id: t.data!.id } })
    expect(r.error?.message).toContain('SERIE_INVALIDA')
    const { count } = await servico.from('series_aula').select('id', { count: 'exact', head: true }).eq('tipo_treino_id', t.data!.id)
    expect(count).toBe(0)
    expect(await usadas()).toBe(0)
  })

  it('cancelar_aula e cancelar_serie (definer) continuam funcionando para o dono', async () => {
    const aula = await marcar(em(longe(34), '08:00'))
    expect((await p.cliente.rpc('cancelar_aula', { p_aula: aula, p_motivo: ' doente ' })).error).toBeNull()
    const { data } = await servico.from('aulas').select('status, motivo_cancelamento').eq('id', aula).single()
    expect(data).toEqual({ status: 'cancelada', motivo_cancelamento: 'doente' })
    const s = await serieNova(315)
    const c = await p.cliente.rpc('cancelar_serie', { p_serie: s.id, p_a_partir: iso(s.seg), p_motivo: null })
    expect(c.error).toBeNull()
    expect(c.data).toBeGreaterThan(1)
  })
})
