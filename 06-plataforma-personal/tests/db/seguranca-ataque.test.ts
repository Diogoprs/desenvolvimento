// Furos da rodada adversarial da Task 19 (A7, G3, N4), fechados na migração 0029.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { clienteAnonimo, clienteServico, criarPersonalTeste, forcarPlanoGratis, limparTeste } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>
let a: Personal
let b: Personal
const arquivos: { bucket: string; caminho: string }[] = []
const corpo = () => new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/webp' })

const SP = 'America/Sao_Paulo'
function dataSP(somarDias = 0): Date {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: SP }).format(new Date())
  const d = new Date(`${hoje}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + somarDias)
  return d
}
const iso = (d: Date) => d.toISOString().slice(0, 10)
const em = (d: Date, hora: string) => new Date(`${iso(d)}T${hora}:00-03:00`).toISOString()
const periodo = (ini: string, min: number) =>
  `[${ini},${new Date(new Date(ini).getTime() + min * 60000).toISOString()})`

beforeAll(async () => {
  a = await criarPersonalTeste()
  await forcarPlanoGratis(a.id)
  b = await criarPersonalTeste()
  await forcarPlanoGratis(b.id)
})

afterAll(async () => {
  const servico = clienteServico()
  for (const { bucket, caminho } of arquivos) await servico.storage.from(bucket).remove([caminho])
  await limparTeste()
})

describe('A7: ocorrência futura de série não nasce por INSERT direto', () => {
  const d98 = dataSP(98)
  const d105 = dataSP(105)
  let serie: string

  beforeAll(async () => {
    // Série semanal sem fim nos dias de semana das duas datas; criar_serie gera só até hoje + 83.
    const dias = [...new Set([d98.getUTCDay(), d105.getUTCDay()])]
    const r = await a.cliente.rpc('criar_serie', {
      p: { dias_semana: dias, hora: '05:00', duracao_min: 45, vagas: 1, inicio: iso(dataSP(1)), alunos: [] },
    })
    expect(r.error).toBeNull()
    serie = r.data.serie_id
  })

  it('remarcar a ocorrência de hoje + 98 por INSERT com serie_id/ocorrencia é recusado', async () => {
    const r = await a.cliente.from('aulas').insert({
      personal_id: a.id, serie_id: serie, ocorrencia: em(d98, '05:00'), periodo: periodo(em(d98, '21:00'), 45),
    })
    expect(r.error).not.toBeNull()
  })

  it('cancelar a ocorrência de hoje + 105 por INSERT com status é recusado', async () => {
    const r = await a.cliente.from('aulas').insert({
      personal_id: a.id, serie_id: serie, ocorrencia: em(d105, '05:00'),
      periodo: periodo(em(d105, '05:00'), 45), status: 'cancelada',
    })
    expect(r.error).not.toBeNull()
  })

  it('estender_series gera as duas ocorrências no horário da série, marcadas, sem gastar alteração', async () => {
    const r = await a.cliente.rpc('estender_series', { p_ate: iso(dataSP(120)) })
    expect(r.error).toBeNull()
    const { data } = await a.cliente
      .from('aulas').select('ocorrencia, periodo, status').eq('serie_id', serie)
      .in('ocorrencia', [em(d98, '05:00'), em(d105, '05:00')])
    expect(data).toHaveLength(2)
    for (const aula of data!) {
      expect(aula.status).toBe('marcada')
      expect(String(aula.periodo)).toMatch(/^\["?\d{4}-\d{2}-\d{2}[ T]08:00:00/) // 05:00 SP = 08:00 UTC
    }
    const { count } = await a.cliente.from('alteracoes_agenda').select('id', { count: 'exact', head: true })
    expect(count ?? 0).toBe(0)
  })

  it('outro personal não gera ocorrências da série de A (gerar_ocorrencias_serie confere o dono)', async () => {
    const r = await b.cliente.rpc('gerar_ocorrencias_serie', { p_serie: serie, p_de: iso(dataSP(1)), p_ate: iso(dataSP(200)) })
    expect(r.error).not.toBeNull()
    const { count } = await clienteServico()
      .from('aulas').select('id', { count: 'exact', head: true }).eq('serie_id', serie).gt('ocorrencia', em(dataSP(121), '00:00'))
    expect(count ?? 0).toBe(0)
  })

  it('anônimo não executa gerar_ocorrencias_serie', async () => {
    const r = await clienteAnonimo().rpc('gerar_ocorrencias_serie', { p_serie: serie, p_de: iso(dataSP(1)), p_ate: iso(dataSP(200)) })
    expect(r.error).not.toBeNull()
  })
})

describe('G3: aula nova por INSERT direto sempre nasce marcada', () => {
  const dia = dataSP(300) // dentro do teto de 1 ano da aula avulsa (0061)

  it('INSERT com status concluída sobre uma aula marcada é recusado', async () => {
    const m = await a.cliente.rpc('marcar_aula', { p: { inicio: em(dia, '10:00'), duracao_min: 60, vagas: 1, alunos: [] } })
    expect(m.error).toBeNull()
    for (const status of ['concluida', 'cancelada', 'faltou']) {
      const r = await a.cliente.from('aulas').insert({
        personal_id: a.id, periodo: periodo(em(dia, '10:15'), 30), status,
      })
      expect(r.error, status).not.toBeNull()
    }
    const r = await a.cliente.from('aulas').insert({
      personal_id: a.id, periodo: periodo(em(dia, '10:15'), 30), motivo_cancelamento: 'x',
    })
    expect(r.error).not.toBeNull()
    const { count } = await clienteServico()
      .from('aulas').select('id', { count: 'exact', head: true }).eq('personal_id', a.id).neq('status', 'marcada')
    expect(count ?? 0).toBe(0)
  })

  it('INSERT direto sem esses campos nasce marcada e o choque de horário vale', async () => {
    const livre = await a.cliente.from('aulas')
      .insert({ personal_id: a.id, periodo: periodo(em(dia, '15:00'), 30) }).select('status').single()
    expect(livre.error).toBeNull()
    expect(livre.data!.status).toBe('marcada')
    const choque = await a.cliente.from('aulas').insert({ personal_id: a.id, periodo: periodo(em(dia, '10:15'), 30) })
    expect(choque.error).not.toBeNull()
  })

  it('marcar_aula continua funcionando', async () => {
    const r = await a.cliente.rpc('marcar_aula', { p: { inicio: em(dia, '18:00'), duracao_min: 60, vagas: 1, alunos: [] } })
    expect(r.error).toBeNull()
  })
})

describe('N4: buckets públicos não são listáveis por quem não é o dono', () => {
  for (const bucket of ['portfolio', 'avatares']) {
    describe(bucket, () => {
      const nome = bucket === 'avatares' ? 'perfil.webp' : 'n4.webp'
      let caminho: string

      beforeAll(async () => {
        caminho = `${a.id}/${nome}`
        const up = await a.cliente.storage.from(bucket).upload(caminho, corpo(), { contentType: 'image/webp', upsert: true })
        expect(up.error).toBeNull()
        arquivos.push({ bucket, caminho })
      })

      it('anônimo não lista a raiz nem a pasta do personal', async () => {
        const anon = clienteAnonimo().storage.from(bucket)
        const raiz = await anon.list('', { limit: 1000 })
        expect((raiz.data ?? []).map((x) => x.name)).not.toContain(a.id)
        expect(raiz.data ?? []).toHaveLength(0)
        const pasta = await anon.list(a.id)
        expect(pasta.data ?? []).toHaveLength(0)
      })

      it('outro personal não lista a pasta de A', async () => {
        const r = await b.cliente.storage.from(bucket).list(a.id)
        expect(r.data ?? []).toHaveLength(0)
      })

      it('o dono lista a própria pasta e regrava com upsert', async () => {
        const r = await a.cliente.storage.from(bucket).list(a.id)
        expect(r.error).toBeNull()
        expect((r.data ?? []).map((x) => x.name)).toContain(nome)
        const up = await a.cliente.storage.from(bucket).upload(caminho, corpo(), { contentType: 'image/webp', upsert: true })
        expect(up.error).toBeNull()
      })

      it('a URL pública continua servindo o arquivo sem login', async () => {
        const url = clienteAnonimo().storage.from(bucket).getPublicUrl(caminho).data.publicUrl
        const res = await fetch(url)
        expect(res.status).toBe(200)
      })
    })
  }
})
