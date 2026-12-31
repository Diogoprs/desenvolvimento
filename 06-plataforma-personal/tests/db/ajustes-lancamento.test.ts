// Ajustes antes do lançamento.
import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { clienteAnonimo, clienteServico, criarPersonalTeste, forcarPlanoGratis, limparTeste, encerrarComoServidor } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>

const s = clienteServico()
let admin: Personal
const arquivos: string[] = []
const arquivosAvatares: string[] = []
const pendencias: string[] = []

beforeAll(async () => {
  admin = await criarPersonalTeste()
  expect((await s.from('papeis').insert({ conta_id: admin.id, papel: 'admin' })).error).toBeNull()
})

afterAll(async () => {
  if (arquivos.length) await s.storage.from('portfolio').remove(arquivos)
  if (arquivosAvatares.length) await s.storage.from('avatares').remove(arquivosAvatares)
  if (pendencias.length) await s.from('pendencias_asaas').delete().in('asaas_id', pendencias)
  await limparTeste()
})

describe('H1: consultas do cadastro (consumir_consulta_cadastro)', () => {
  const chave = () => `t:${randomBytes(8).toString('hex')}`

  it('conta por chave na janela de 1 hora e recusa passado o limite, sem contar a recusada', async () => {
    const ip = chave()
    const dado = chave()
    const consumir = (chaves: string[], limites: number[]) => s.rpc('consumir_consulta_cadastro', { p_chaves: chaves, p_limites: limites })
    expect((await consumir([ip, dado], [3, 2])).data).toBe(true)
    expect((await consumir([ip, dado], [3, 2])).data).toBe(true)
    // O dado chegou a 2: recusa (e o IP não é contado).
    expect((await consumir([ip, dado], [3, 2])).data).toBe(false)
    // Outro dado do mesmo IP: o IP ainda tem 1 vaga.
    expect((await consumir([ip, chave()], [3, 2])).data).toBe(true)
    expect((await consumir([ip, chave()], [3, 2])).data).toBe(false)
    const { count } = await s.from('consultas_cadastro').select('id', { count: 'exact', head: true }).eq('chave', ip)
    expect(count).toBe(3)
    await s.from('consultas_cadastro').delete().like('chave', 't:%')
  })

  it('recusa chaves inválidas', async () => {
    expect((await s.rpc('consumir_consulta_cadastro', { p_chaves: [], p_limites: [] })).error).not.toBeNull()
    expect((await s.rpc('consumir_consulta_cadastro', { p_chaves: ['a', 'b'], p_limites: [1] })).error).not.toBeNull()
    expect((await s.rpc('consumir_consulta_cadastro', { p_chaves: ['a'], p_limites: [0] })).error).not.toBeNull()
  })

  it('só a service_role chama a função e lê a tabela', async () => {
    const p = await criarPersonalTeste()
    expect((await p.cliente.rpc('consumir_consulta_cadastro', { p_chaves: ['x'], p_limites: [1] })).error).not.toBeNull()
    expect((await clienteAnonimo().rpc('consumir_consulta_cadastro', { p_chaves: ['x'], p_limites: [1] })).error).not.toBeNull()
    expect((await p.cliente.from('consultas_cadastro').select('id')).error).not.toBeNull()
    expect((await clienteAnonimo().from('consultas_cadastro').select('id')).error).not.toBeNull()
  })

  it('a tabela nova tem as duas barreiras', async () => {
    const { data, error } = await s.rpc('tabelas_sem_barreira')
    expect(error).toBeNull()
    expect(data).toEqual([])
  })
})

describe('H3: tipos novos de pendência', () => {
  it('estorno_no_asaas, contestacao e assinatura_apagada são aceitos; tipo desconhecido não', async () => {
    const sufixo = randomBytes(4).toString('hex')
    for (const tipo of ['estorno_no_asaas', 'contestacao', 'assinatura_apagada']) {
      const id = `t_${tipo}_${sufixo}`
      pendencias.push(id)
      const r = await s.rpc('registrar_pendencia_asaas', { p_tipo: tipo, p_asaas_id: id, p_personal: null, p_valor: 30, p_erro: 'CONFERIR' })
      expect(r.error, tipo).toBeNull()
    }
    const ruim = await s.rpc('registrar_pendencia_asaas', { p_tipo: 'outro', p_asaas_id: `t_x_${sufixo}`, p_personal: null, p_valor: null, p_erro: 'X' })
    expect(ruim.error).not.toBeNull()
  })
})

describe('H4: fila do CREF sem contas encerradas', () => {
  it('fila_cref e admin_resumo deixam de contar o personal que encerrou a conta', async () => {
    const p = await criarPersonalTeste()
    expect((await p.cliente.rpc('enviar_cref', { p_numero: '123456-G', p_uf: 'SP', p_foto_path: `${p.id}/carteira.webp` })).error).toBeNull()
    const resumo = async () => ((await admin.cliente.rpc('admin_resumo')).data as { pendencias: { cref: number } }).pendencias.cref
    const naFila = async () => ((await admin.cliente.rpc('fila_cref')).data as { personal_id: string }[]).some((l) => l.personal_id === p.id)
    expect(await naFila()).toBe(true)
    const antes = await resumo()
    expect((await encerrarComoServidor(p.id)).error).toBeNull()
    expect(await naFila()).toBe(false)
    expect(await resumo()).toBe(antes - 1)
  })
})

describe('H5: candidatos da cobrança diária em páginas', () => {
  it('a paginação pela chave passa por todos, sem repetir', async () => {
    const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
    const meus: string[] = []
    for (let i = 0; i < 3; i++) {
      const p = await criarPersonalTeste()
      meus.push(p.id)
      expect((await s.from('assinaturas').upsert({ personal_id: p.id, plano_id: 'plano1', preco_contratado: 30, valido_ate: hoje }, { onConflict: 'personal_id' })).error).toBeNull()
    }
    const vistos: string[] = []
    let apos: { valido_ate: string; personal_id: string } | null = null
    for (let pagina = 0; pagina < 5000; pagina++) {
      const { data, error } = await s.rpc('cobranca_diaria_candidatos_pagina', {
        p_hoje: hoje, p_apos_ate: apos?.valido_ate ?? null, p_apos_id: apos?.personal_id ?? null, p_limite: 2,
      })
      expect(error).toBeNull()
      const linhas = (data ?? []) as { personal_id: string; valido_ate: string }[]
      expect(linhas.length).toBeLessThanOrEqual(2)
      vistos.push(...linhas.map((l) => l.personal_id))
      if (linhas.length < 2) break
      apos = linhas[linhas.length - 1]
    }
    expect(new Set(vistos).size).toBe(vistos.length)
    for (const id of meus) expect(vistos).toContain(id)
    const todos = await s.rpc('cobranca_diaria_candidatos', { p_hoje: hoje })
    expect(vistos.length).toBe((todos.data as unknown[]).length)
  })

  it('só a service_role chama', async () => {
    expect((await admin.cliente.rpc('cobranca_diaria_candidatos_pagina', { p_hoje: '2026-12-13', p_apos_ate: null, p_apos_id: null, p_limite: 10 })).error).not.toBeNull()
  })
})

describe('H6: cota de arquivos na pasta do portfólio', () => {
  it('recusa o envio com limite de fotos + 5 arquivos na pasta; apagando um, volta a aceitar', async () => {
    const p = await criarPersonalTeste()
    await forcarPlanoGratis(p.id)
    const { data: limite } = await s.rpc('limite_atual', { p_personal: p.id })
    const cota = (limite as number) + 5
    const corpo = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' })
    const enviar = (nome: string) => {
      arquivos.push(`${p.id}/${nome}`)
      return p.cliente.storage.from('portfolio').upload(`${p.id}/${nome}`, corpo, { contentType: 'image/webp' })
    }
    for (let i = 0; i < cota; i++) expect((await enviar(`f${i}.webp`)).error, `arquivo ${i}`).toBeNull()
    expect((await enviar('a-mais.webp')).error).not.toBeNull()
    // Substituir um arquivo que já existe (update) continua valendo.
    expect((await p.cliente.storage.from('portfolio').update(`${p.id}/f0.webp`, corpo, { contentType: 'image/webp' })).error).toBeNull()
    expect((await p.cliente.storage.from('portfolio').remove([`${p.id}/f1.webp`])).error).toBeNull()
    expect((await enviar('de-novo.webp')).error).toBeNull()
  })

  it('mover de outro bucket para a pasta do portfólio passa pela mesma cota (revisão, M5)', async () => {
    const p = await criarPersonalTeste()
    await forcarPlanoGratis(p.id)
    const { data: limite } = await s.rpc('limite_atual', { p_personal: p.id })
    const cota = (limite as number) + 5
    const corpo = new Blob([new Uint8Array([1, 2])], { type: 'image/webp' })
    const avatares = p.cliente.storage.from('avatares')
    const nosAvatares = async (nome: string) => {
      arquivosAvatares.push(`${p.id}/${nome}`)
      expect((await avatares.upload(`${p.id}/${nome}`, corpo, { contentType: 'image/webp' })).error).toBeNull()
    }
    const mover = (nome: string) =>
      avatares.move(`${p.id}/${nome}`, `${p.id}/${nome}`, { destinationBucket: 'portfolio' })
    // Abaixo da cota, mover é aceito.
    await nosAvatares('m0.webp')
    arquivos.push(`${p.id}/m0.webp`)
    expect((await mover('m0.webp')).error).toBeNull()
    // Enche a pasta do portfólio até a cota e tenta mover mais um: recusado.
    for (let i = 1; i < cota; i++) {
      arquivos.push(`${p.id}/c${i}.webp`)
      expect((await p.cliente.storage.from('portfolio').upload(`${p.id}/c${i}.webp`, corpo, { contentType: 'image/webp' })).error, `arquivo ${i}`).toBeNull()
    }
    await nosAvatares('m1.webp')
    arquivos.push(`${p.id}/m1.webp`)
    expect((await mover('m1.webp')).error).not.toBeNull()
    const { data } = await s.storage.from('portfolio').list(p.id, { limit: 200 })
    expect(data?.length).toBe(cota)
  })

  it('a cota é da pasta de cada um (outro personal segue enviando)', async () => {
    const q = await criarPersonalTeste()
    await forcarPlanoGratis(q.id)
    arquivos.push(`${q.id}/um.webp`)
    const corpo = new Blob([new Uint8Array([1])], { type: 'image/webp' })
    expect((await q.cliente.storage.from('portfolio').upload(`${q.id}/um.webp`, corpo, { contentType: 'image/webp' })).error).toBeNull()
  })
})
