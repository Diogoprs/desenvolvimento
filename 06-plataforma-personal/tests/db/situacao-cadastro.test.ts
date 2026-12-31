// Situação do cadastro: ativo, em análise e desativado,
// envio para análise pelo personal, decisões do admin e leitura pública.
// Decisão final do usuário (2026-12-11, migração 0033): em análise a página NÃO aparece até o admin
// aprovar; no painel tudo fica liberado, menos a agenda (bloqueada também para desativado).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomBytes } from 'node:crypto'
import { clienteAnonimo, clienteServico, criarPersonalTeste, limparTeste } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>

const s = clienteServico()
const sufixo = randomBytes(3).toString('hex')
const slugCompleto = `sit-c-${sufixo}`
const slugIncompleto = `sit-i-${sufixo}`
let admin: Personal
let completo: Personal
let incompleto: Personal
let comum: Personal
let treinoCompleto: string
let treinoIncompleto: string

const urlAvatar = (id: string) =>
  `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/avatares/${id}/perfil.webp`

async function situacao(p: Personal) {
  const { data, error } = await p.cliente
    .from('personais')
    .select('situacao_cadastro, situacao_motivo, publicado, despublicado_em')
    .eq('id', p.id)
    .single()
  expect(error).toBeNull()
  return data as { situacao_cadastro: string; situacao_motivo: string | null; publicado: boolean; despublicado_em: string | null }
}

const publico = (slug: string) => clienteAnonimo().rpc('perfil_publico', { p_slug: slug })
const treinoPublico = (slug: string, id: string) => clienteAnonimo().rpc('treino_publico', { p_slug: slug, p_id: id })

async function itensVitrine(p: Personal) {
  expect((await s.from('tipos_treino').insert({ personal_id: p.id, nome: 'Funcional' })).error).toBeNull()
  expect((await s.from('academias').insert({ personal_id: p.id, nome: 'Academia Secreta' })).error).toBeNull()
  expect((await s.from('fotos').insert({ personal_id: p.id, storage_path: `${p.id}/f.webp`, ordem: 0 })).error).toBeNull()
  const t = await s
    .from('treinos')
    .insert({ personal_id: p.id, titulo: 'Treino Secreto', rascunho: false, dias: [] })
    .select('id')
    .single()
  expect(t.error).toBeNull()
  return t.data!.id as string
}

beforeAll(async () => {
  admin = await criarPersonalTeste()
  completo = await criarPersonalTeste()
  incompleto = await criarPersonalTeste()
  comum = await criarPersonalTeste()
  expect((await s.from('papeis').insert({ conta_id: admin.id, papel: 'admin' })).error).toBeNull()

  // Completo: todos os obrigatórios, CREF com número e foto e SEM UF (agora opcional).
  expect((await s.from('personais').update({
    slug: slugCompleto, foto_url: urlAvatar(completo.id), whatsapp: '11987654321', cep: '01310100',
    cidade: 'São Paulo', uf: 'SP', especialidades: ['Emagrecimento'], sobre: 'Personal há 10 anos.',
    atendimento: ['presencial'], preco_aula: 120,
    cref_numero: '012345-G', cref_uf: null, cref_foto_path: `${completo.id}/c.png`, cref_status: 'em_analise',
  }).eq('id', completo.id)).error).toBeNull()
  treinoCompleto = await itensVitrine(completo)

  // Incompleto: sem foto de perfil e com CREF só com número (sem foto da carteira). Sem link ainda.
  expect((await s.from('personais').update({
    whatsapp: '11987654321', cep: '01310100', cidade: 'São Paulo', especialidades: ['Corrida'],
    sobre: 'Treinos de corrida.', atendimento: ['online'], preco_aula: 90, cref_numero: '654321-G',
  }).eq('id', incompleto.id)).error).toBeNull()
  treinoIncompleto = await itensVitrine(incompleto)
})

afterAll(async () => {
  await limparTeste()
})

describe('situação do cadastro', () => {
  it('conta nova nasce ativa, sem motivo e fora do ar', async () => {
    expect(await situacao(comum)).toEqual({
      situacao_cadastro: 'ativo', situacao_motivo: null, publicado: false, despublicado_em: null,
    })
  })

  it('o personal não grava a situação, o motivo nem as datas da análise direto', async () => {
    for (const campos of [
      { situacao_cadastro: 'ativo' },
      { situacao_cadastro: 'desativado' },
      { situacao_motivo: 'eu mesmo' },
      { despublicado_em: null },
      { analise_pedida_em: new Date().toISOString() },
    ]) {
      const { error } = await comum.cliente.from('personais').update(campos).eq('id', comum.id)
      expect(error).not.toBeNull()
    }
    expect((await situacao(comum)).situacao_cadastro).toBe('ativo')
  })
})

describe('CREF com número e foto, UF opcional', () => {
  it('perfil com CREF sem foto da carteira não publica (falta CREF)', async () => {
    expect((await incompleto.cliente.from('personais').update({ slug: slugIncompleto }).eq('id', incompleto.id)).error).toBeNull()
    const { error } = await incompleto.cliente.rpc('publicar_perfil')
    expect(error?.message).toMatch(/^PERFIL_INCOMPLETO:/)
    expect(error?.message).toContain('CREF')
    expect(error?.message).toContain('Foto de perfil')
    expect((await situacao(incompleto)).publicado).toBe(false)
  })

  it('perfil completo com CREF sem UF publica na hora e fica ativo', async () => {
    const { error } = await completo.cliente.rpc('publicar_perfil')
    expect(error).toBeNull()
    expect(await situacao(completo)).toMatchObject({ situacao_cadastro: 'ativo', publicado: true })
    const { data } = await publico(slugCompleto)
    expect(data?.slug).toBe(slugCompleto)
  })

  it('enviar_cref aceita sem UF (vazio ou nulo) e valida só o número', async () => {
    const f = `${comum.id}/carteira.webp`
    expect((await comum.cliente.rpc('enviar_cref', { p_numero: '123456-G', p_uf: '', p_foto_path: f })).error).toBeNull()
    let r = await s.from('personais').select('cref_numero, cref_uf, cref_status').eq('id', comum.id).single()
    expect(r.data).toEqual({ cref_numero: '123456-G', cref_uf: null, cref_status: 'em_analise' })

    expect((await comum.cliente.rpc('enviar_cref', { p_numero: '7890', p_uf: null, p_foto_path: f })).error).toBeNull()
    r = await s.from('personais').select('cref_numero, cref_uf, cref_status').eq('id', comum.id).single()
    expect(r.data).toEqual({ cref_numero: '7890', cref_uf: null, cref_status: 'em_analise' })

    // A UF escrita junto do número vale quando o campo UF está vazio.
    expect((await comum.cliente.rpc('enviar_cref', { p_numero: '123456-P/RJ', p_uf: '', p_foto_path: f })).error).toBeNull()
    r = await s.from('personais').select('cref_numero, cref_uf, cref_status').eq('id', comum.id).single()
    expect(r.data).toEqual({ cref_numero: '123456-P', cref_uf: 'RJ', cref_status: 'em_analise' })

    expect((await comum.cliente.rpc('enviar_cref', { p_numero: 'abc', p_uf: '', p_foto_path: f })).error?.message).toContain('CREF_INVALIDO')
    expect((await comum.cliente.rpc('enviar_cref', { p_numero: '123', p_uf: 'XX', p_foto_path: f })).error?.message).toContain('UF_INVALIDA')
    expect((await comum.cliente.rpc('enviar_cref', { p_numero: '123/XX', p_uf: '', p_foto_path: f })).error?.message).toContain('UF_INVALIDA')
    expect((await comum.cliente.rpc('enviar_cref', { p_numero: '123', p_uf: '', p_foto_path: null })).error?.message).toContain('FOTO_CREF_INVALIDA')
  })
})

// Datas longe no futuro (SP = UTC-3), para as aulas destes testes não chocarem com nada, dentro do teto
// de 1 ano da aula avulsa (0061). n vai até 99.
const diaLonge = (n: number) => {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + 200 + n)
  return d.toISOString().slice(0, 10)
}
const em = (dia: string, hora: string) => new Date(`${dia}T${hora}:00-03:00`).toISOString()
const marcar = (p: Personal, n: number, extra: Record<string, unknown> = {}) =>
  p.cliente.rpc('marcar_aula', { p: { inicio: em(diaLonge(n), '10:00'), duracao_min: 60, vagas: 1, alunos: [], ...extra } })

/** Toda escrita na agenda recusada com o código dado (RPCs e grants diretos). */
async function agendaRecusada(p: Personal, codigo: string, aulaExistente?: string) {
  const c = p.cliente
  const id = p.id
  const tentativas = [
    await marcar(p, 50),
    await c.rpc('criar_serie', {
      p: { dias_semana: [1], hora: '07:00', duracao_min: 60, vagas: 1, inicio: diaLonge(60), alunos: [] },
    }),
    await c.rpc('estender_series', { p_ate: diaLonge(70) }),
    await c.rpc('adicionar_horario_atendimento', { p: { dia_semana: 1, inicio: '06:00', fim: '07:00' } }),
    await c.from('bloqueios').insert({ personal_id: id, periodo: `[${em(diaLonge(80), '00:00')},${em(diaLonge(81), '00:00')})` }),
    await c.from('aulas').insert({ personal_id: id, periodo: `[${em(diaLonge(90), '10:00')},${em(diaLonge(90), '11:00')})`, vagas: 1 }),
    await c.from('series_aula').insert({ personal_id: id, dias_semana: [2], hora: '08:00', duracao_min: 60, inicio: diaLonge(95), vagas: 1 }),
  ]
  if (aulaExistente) {
    tentativas.push(await c.rpc('cancelar_aula', { p_aula: aulaExistente, p_motivo: 'teste' }))
    tentativas.push(await c.rpc('alterar_aula', { p_aula: aulaExistente, p_inicio: em(diaLonge(99), '15:00'), p_duracao_min: 45 }))
    tentativas.push(await c.from('aulas').update({ obs: 'mudou' }).eq('id', aulaExistente).select('id'))
  }
  // estender_series sem série nenhuma não grava nada: não tem o que recusar.
  const [m, s1, , h, b, a, s2, ...resto] = tentativas
  for (const r of [m, s1, h, b, a, s2, ...resto]) expect(r.error?.message).toContain(codigo)
  const { data } = await s.from('aulas').select('id').eq('personal_id', id).eq('obs', 'mudou')
  expect(data ?? []).toEqual([])
}

describe('enviar para análise e decisões do admin', () => {
  it('enviar_para_analise exige nome e link', async () => {
    const semLink = await comum.cliente.rpc('enviar_para_analise')
    expect(semLink.error?.message).toContain('ANALISE_SEM_NOME_OU_LINK')
    expect((await clienteAnonimo().rpc('enviar_para_analise')).error).not.toBeNull()
  })

  it('cadastro ativo e no ar não se rebaixa sozinho para análise', async () => {
    expect((await completo.cliente.rpc('enviar_para_analise')).error?.message).toContain('CADASTRO_JA_ATIVO')
    expect(await situacao(completo)).toMatchObject({ situacao_cadastro: 'ativo', publicado: true })
  })

  it('incompleto envia para análise: a página continua fora do ar até o admin aprovar', async () => {
    expect((await publico(slugIncompleto)).data).toBeNull()
    expect((await incompleto.cliente.rpc('enviar_para_analise')).error).toBeNull()
    expect(await situacao(incompleto)).toMatchObject({ situacao_cadastro: 'em_analise', situacao_motivo: null, publicado: false })
    expect((await publico(slugIncompleto)).data).toBeNull()
    expect((await treinoPublico(slugIncompleto, treinoIncompleto)).data).toBeNull()
    // Continua sem poder virar ativo sozinho.
    expect((await incompleto.cliente.rpc('publicar_perfil')).error?.message).toMatch(/^PERFIL_INCOMPLETO:/)
  })

  it('reenviar em análise mantém o lugar na fila', async () => {
    const antes = await s.from('personais').select('analise_pedida_em').eq('id', incompleto.id).single()
    expect(antes.data?.analise_pedida_em).not.toBeNull()
    expect((await incompleto.cliente.rpc('enviar_para_analise')).error).toBeNull()
    const depois = await s.from('personais').select('analise_pedida_em').eq('id', incompleto.id).single()
    expect(depois.data?.analise_pedida_em).toBe(antes.data?.analise_pedida_em)
  })

  it('em análise, o painel fica liberado: fotos, tipos, treinos, academias e alunos', async () => {
    const c = incompleto.cliente
    const id = incompleto.id
    const tentativas = [
      await c.from('fotos').insert({ personal_id: id, storage_path: `${id}/nova.webp`, ordem: 9 }),
      await c.from('tipos_treino').insert({ personal_id: id, nome: 'Novo tipo' }),
      await c.from('treinos').insert({ personal_id: id, titulo: 'Novo treino', rascunho: true, dias: [] }),
      await c.from('academias').insert({ personal_id: id, nome: 'Nova academia' }),
      await c.from('alunos').insert({ personal_id: id, nome: 'Aluno novo' }),
    ]
    for (const r of tentativas) expect(r.error).toBeNull()
    // Desarquivar e editar também valem.
    const arq = await s.from('alunos').insert({ personal_id: id, nome: 'Aluno arquivado', arquivado: true }).select('id').single()
    expect(arq.error).toBeNull()
    expect((await c.from('alunos').update({ arquivado: false }).eq('id', arq.data!.id)).error).toBeNull()
    expect((await c.from('academias').update({ endereco: 'Rua A, 1' }).eq('personal_id', id)).error).toBeNull()
    // Nada disso aparece para o anônimo enquanto está em análise.
    expect((await publico(slugIncompleto)).data).toBeNull()
  })

  it('em análise, a agenda é recusada (RPCs e escrita direta) com CADASTRO_EM_ANALISE', async () => {
    await agendaRecusada(incompleto, 'CADASTRO_EM_ANALISE')
  })

  it('só o admin decide (personal, outro personal e anônimo recebem erro)', async () => {
    for (const c of [comum.cliente, incompleto.cliente]) {
      const erros = await Promise.all([
        c.rpc('aprovar_cadastro', { p_personal: incompleto.id }),
        c.rpc('desaprovar_cadastro', { p_personal: incompleto.id, p_motivo: 'x' }),
        c.rpc('desativar_cadastro', { p_personal: completo.id, p_motivo: 'x' }),
        c.rpc('reativar_cadastro', { p_personal: incompleto.id }),
      ])
      for (const r of erros) expect(r.error?.message).toContain('SEM_PERMISSAO')
    }
    const anon = clienteAnonimo()
    for (const r of await Promise.all([
      anon.rpc('aprovar_cadastro', { p_personal: incompleto.id }),
      anon.rpc('desaprovar_cadastro', { p_personal: incompleto.id, p_motivo: 'x' }),
      anon.rpc('desativar_cadastro', { p_personal: completo.id, p_motivo: 'x' }),
      anon.rpc('reativar_cadastro', { p_personal: incompleto.id }),
    ])) expect(r.error).not.toBeNull()
    expect((await situacao(incompleto)).situacao_cadastro).toBe('em_analise')
  })

  it('admin_personais filtra por situação, põe em análise no topo e mostra CREF e o que falta', async () => {
    const todos = await admin.cliente.rpc('admin_personais', { p_busca: null, p_situacao: null })
    expect(todos.error).toBeNull()
    const linhas = todos.data as { id: string; situacao_cadastro: string; cref_numero: string | null; faltando: string[] }[]
    const primeiraFora = linhas.findIndex((l) => l.situacao_cadastro !== 'em_analise')
    const ultimaEmAnalise = linhas.map((l) => l.situacao_cadastro).lastIndexOf('em_analise')
    expect(ultimaEmAnalise).toBeLessThan(primeiraFora === -1 ? Infinity : primeiraFora)
    const minha = linhas.find((l) => l.id === incompleto.id)!
    expect(minha.cref_numero).toBe('654321-G')
    expect(minha.faltando).toEqual(expect.arrayContaining(['Foto de perfil', 'CREF']))

    const emAnalise = await admin.cliente.rpc('admin_personais', { p_busca: slugIncompleto, p_situacao: 'em_analise' })
    expect((emAnalise.data as { id: string }[]).map((l) => l.id)).toEqual([incompleto.id])
    const ativos = await admin.cliente.rpc('admin_personais', { p_busca: slugIncompleto, p_situacao: 'ativo' })
    expect(ativos.data).toEqual([])
    const invalida = await admin.cliente.rpc('admin_personais', { p_busca: null, p_situacao: 'qualquer' })
    expect(invalida.error?.message).toContain('SITUACAO_INVALIDA')
  })

  it('o admin aprova: fica ativo, a página vai ao ar e a agenda libera', async () => {
    expect((await admin.cliente.rpc('aprovar_cadastro', { p_personal: incompleto.id })).error).toBeNull()
    expect(await situacao(incompleto)).toMatchObject({ situacao_cadastro: 'ativo', situacao_motivo: null, publicado: true })
    const pub = (await publico(slugIncompleto)).data
    expect(pub?.slug).toBe(slugIncompleto)
    expect(pub).not.toHaveProperty('em_analise')
    expect((await treinoPublico(slugIncompleto, treinoIncompleto)).data?.titulo).toBe('Treino Secreto')
    // Agenda liberada.
    const aula = await marcar(incompleto, 1)
    expect(aula.error).toBeNull()
    const c = incompleto.cliente
    expect((await c.rpc('adicionar_horario_atendimento', { p: { dia_semana: 1, inicio: '06:00', fim: '07:00' } })).error).toBeNull()
    expect((await c.from('bloqueios').insert({
      personal_id: incompleto.id, periodo: `[${em(diaLonge(30), '00:00')},${em(diaLonge(31), '00:00')})`,
    })).error).toBeNull()
    expect((await c.rpc('cancelar_aula', { p_aula: aula.data, p_motivo: 'teste' })).error).toBeNull()
    // Aprovar de novo (já ativo) não vale.
    expect((await admin.cliente.rpc('aprovar_cadastro', { p_personal: incompleto.id })).error?.message).toContain('SITUACAO_MUDOU')
  })

  let aulaCompleto: string
  let tipoCompleto: string

  it('o admin desativa com motivo: fora do ar em todas as leituras, o personal vê o motivo e a agenda trava', async () => {
    // Antes de desativar, uma aula com tipo de treino (para os testes de agenda e cascata abaixo).
    const tipo = await s.from('tipos_treino').select('id').eq('personal_id', completo.id).limit(1).single()
    tipoCompleto = tipo.data!.id
    const aula = await marcar(completo, 2, { tipo_treino_id: tipoCompleto })
    expect(aula.error).toBeNull()
    aulaCompleto = aula.data as string

    const semMotivo = await admin.cliente.rpc('desativar_cadastro', { p_personal: completo.id, p_motivo: '   ' })
    expect(semMotivo.error?.message).toContain('MOTIVO_OBRIGATORIO')
    expect((await treinoPublico(slugCompleto, treinoCompleto)).data).not.toBeNull()

    expect((await admin.cliente.rpc('desativar_cadastro', { p_personal: completo.id, p_motivo: 'Foto não é sua' })).error).toBeNull()
    expect(await situacao(completo)).toMatchObject({ situacao_cadastro: 'desativado', situacao_motivo: 'Foto não é sua' })
    expect((await publico(slugCompleto)).data).toBeNull()
    expect((await treinoPublico(slugCompleto, treinoCompleto)).data).toBeNull()

    // Desativado nunca se reativa sozinho: publicar recusa com código próprio.
    expect((await completo.cliente.rpc('publicar_perfil')).error?.message).toContain('CADASTRO_DESATIVADO')
    expect((await publico(slugCompleto)).data).toBeNull()
    // Agenda travada, inclusive cancelar a aula que já existia; o painel continua liberado.
    await agendaRecusada(completo, 'CADASTRO_DESATIVADO', aulaCompleto)
    expect((await completo.cliente.from('academias').insert({ personal_id: completo.id, nome: 'Academia nova' })).error).toBeNull()
    // Desativar de novo não vale; quem não existe dá erro próprio.
    expect((await admin.cliente.rpc('desativar_cadastro', { p_personal: completo.id, p_motivo: 'x' })).error?.message).toContain('SITUACAO_MUDOU')
    const sumido = await admin.cliente.rpc('desativar_cadastro', { p_personal: '00000000-0000-0000-0000-000000000000', p_motivo: 'x' })
    expect(sumido.error?.message).toContain('PERSONAL_NAO_ENCONTRADO')
  })

  it('desativado corrige e reenvia: fica em análise e continua fora do ar, mesmo publicando', async () => {
    expect((await completo.cliente.rpc('enviar_para_analise')).error).toBeNull()
    expect(await situacao(completo)).toMatchObject({ situacao_cadastro: 'em_analise', situacao_motivo: null })
    expect((await publico(slugCompleto)).data).toBeNull()
    expect((await treinoPublico(slugCompleto, treinoCompleto)).data).toBeNull()
    // Publicar em análise não aprova nem põe no ar.
    expect((await completo.cliente.rpc('publicar_perfil')).error).toBeNull()
    expect(await situacao(completo)).toMatchObject({ situacao_cadastro: 'em_analise', publicado: true })
    expect((await publico(slugCompleto)).data).toBeNull()
    // Agenda travada também em análise, inclusive a aula que já existia.
    await agendaRecusada(completo, 'CADASTRO_EM_ANALISE', aulaCompleto)
  })

  it('em análise, apagar um tipo de treino usado numa aula funciona (a cascata na agenda passa)', async () => {
    expect((await completo.cliente.from('tipos_treino').delete().eq('id', tipoCompleto)).error).toBeNull()
    const { data } = await s.from('aulas').select('tipo_treino_id').eq('id', aulaCompleto).single()
    expect(data?.tipo_treino_id).toBeNull()
    // E cadastra outro tipo em análise (obrigatório para o perfil completo).
    expect((await completo.cliente.from('tipos_treino').insert({ personal_id: completo.id, nome: 'Funcional' })).error).toBeNull()
  })

  it('o admin desaprova com motivo e depois reativa: a página volta e a agenda libera', async () => {
    expect((await admin.cliente.rpc('desaprovar_cadastro', { p_personal: completo.id, p_motivo: '' })).error?.message).toContain('MOTIVO_OBRIGATORIO')
    expect((await admin.cliente.rpc('desaprovar_cadastro', { p_personal: completo.id, p_motivo: 'Envie a foto da carteira legível' })).error).toBeNull()
    expect(await situacao(completo)).toMatchObject({ situacao_cadastro: 'desativado', situacao_motivo: 'Envie a foto da carteira legível' })
    expect((await publico(slugCompleto)).data).toBeNull()

    expect((await admin.cliente.rpc('reativar_cadastro', { p_personal: completo.id })).error).toBeNull()
    expect(await situacao(completo)).toMatchObject({ situacao_cadastro: 'ativo', situacao_motivo: null })
    expect((await publico(slugCompleto)).data?.slug).toBe(slugCompleto)
    expect((await completo.cliente.rpc('cancelar_aula', { p_aula: aulaCompleto, p_motivo: 'teste' })).error).toBeNull()
    expect((await admin.cliente.rpc('reativar_cadastro', { p_personal: completo.id })).error?.message).toContain('SITUACAO_MUDOU')
  })

  it('desativado que reenvia só volta ao ar quando o admin aprova', async () => {
    expect((await admin.cliente.rpc('desativar_cadastro', { p_personal: completo.id, p_motivo: 'Teste' })).error).toBeNull()
    expect((await completo.cliente.rpc('enviar_para_analise')).error).toBeNull()
    expect((await publico(slugCompleto)).data).toBeNull()
    // Tirar do ar e publicar de novo em análise também não põe no ar.
    expect((await completo.cliente.rpc('despublicar_perfil')).error).toBeNull()
    expect((await completo.cliente.rpc('publicar_perfil')).error).toBeNull()
    expect((await publico(slugCompleto)).data).toBeNull()
    expect((await admin.cliente.rpc('aprovar_cadastro', { p_personal: completo.id })).error).toBeNull()
    expect(await situacao(completo)).toMatchObject({ situacao_cadastro: 'ativo', publicado: true })
    expect((await publico(slugCompleto)).data?.slug).toBe(slugCompleto)
  })

  it('tirar do ar pelo personal marca despublicado_em; publicar de novo limpa', async () => {
    expect((await completo.cliente.rpc('despublicar_perfil')).error).toBeNull()
    const fora = await situacao(completo)
    expect(fora).toMatchObject({ situacao_cadastro: 'ativo', publicado: false })
    expect(fora.despublicado_em).not.toBeNull()
    expect((await completo.cliente.rpc('publicar_perfil')).error).toBeNull()
    expect(await situacao(completo)).toMatchObject({ publicado: true, despublicado_em: null })
  })

  it('o campo antigo despublicado_admin continua tirando a página do ar', async () => {
    expect((await s.from('personais').update({ despublicado_admin: true }).eq('id', completo.id)).error).toBeNull()
    expect((await publico(slugCompleto)).data).toBeNull()
    expect((await treinoPublico(slugCompleto, treinoCompleto)).data).toBeNull()
    expect((await s.from('personais').update({ despublicado_admin: false }).eq('id', completo.id)).error).toBeNull()
  })
})

describe('leitura anônima: em análise e desativado não aparecem', () => {
  beforeAll(async () => {
    // Os dois publicados: incompleto em análise, completo desativado.
    expect((await s.from('personais').update({ situacao_cadastro: 'em_analise', publicado: true }).eq('id', incompleto.id)).error).toBeNull()
    expect((await s.from('personais').update({ situacao_cadastro: 'desativado', situacao_motivo: 'Teste' }).eq('id', completo.id)).error).toBeNull()
  })

  it('em análise: perfil_publico e treino_publico devolvem null mesmo com publicado = true', async () => {
    const { data: linha } = await s.from('personais').select('publicado').eq('slug', slugIncompleto).single()
    expect(linha?.publicado).toBe(true)
    const p = await publico(slugIncompleto)
    expect(p.error).toBeNull()
    expect(p.data).toBeNull()
    const t = await treinoPublico(slugIncompleto, treinoIncompleto)
    expect(t.error).toBeNull()
    expect(t.data).toBeNull()
  })

  it('desativado: perfil_publico e treino_publico devolvem null mesmo com publicado = true', async () => {
    const { data: linha } = await s.from('personais').select('publicado').eq('slug', slugCompleto).single()
    expect(linha?.publicado).toBe(true)
    const p = await publico(slugCompleto)
    expect(p.error).toBeNull()
    expect(p.data).toBeNull()
    const t = await treinoPublico(slugCompleto, treinoCompleto)
    expect(t.error).toBeNull()
    expect(t.data).toBeNull()
  })

  it('o anônimo não lê personais, fotos, tipos, treinos, academias nem as views direto', async () => {
    const anon = clienteAnonimo()
    for (const tabela of [
      'personais', 'contas', 'fotos', 'tipos_treino', 'treinos', 'academias',
      'fotos_status', 'tipos_treino_status', 'treinos_status', 'academias_status',
      'aulas', 'horarios_atendimento', 'bloqueios',
    ]) {
      const coluna = tabela === 'personais' || tabela === 'contas' ? 'id' : 'personal_id'
      const r = await anon.from(tabela).select('*').in(coluna, [completo.id, incompleto.id])
      // Sem grant: erro de permissão. Com grant e RLS: lista vazia. Nunca dados.
      if (!r.error) expect(r.data).toEqual([])
    }
  })

  it('o anônimo não lista as pastas do portfólio e dos avatares', async () => {
    const anon = clienteAnonimo()
    for (const bucket of ['portfolio', 'avatares']) {
      for (const id of [completo.id, incompleto.id]) {
        const { data } = await anon.storage.from(bucket).list(id)
        expect(data ?? []).toEqual([])
      }
    }
  })

  it('o anônimo não chama as RPCs internas nem as do admin', async () => {
    const anon = clienteAnonimo()
    for (const r of await Promise.all([
      anon.rpc('perfil_faltando', { p_personal: completo.id }),
      anon.rpc('admin_personais', { p_busca: null, p_situacao: null }),
      anon.rpc('barrar_agenda_sem_aprovacao'),
    ])) expect(r.error).not.toBeNull()
  })
})
