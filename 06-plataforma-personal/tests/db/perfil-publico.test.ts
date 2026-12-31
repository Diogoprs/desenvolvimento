import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomBytes } from 'node:crypto'
import { clienteAnonimo, clienteServico, clienteServicoSemLimite, criarPersonalTeste, forcarPlanoGratis, limparTeste } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>
let p: Personal
let slug: string
let treinoPronto: string

beforeAll(async () => {
  p = await criarPersonalTeste()
  await forcarPlanoGratis(p.id)
  slug = `pub-${randomBytes(4).toString('hex')}`
  const s = clienteServico()
  const r = await s
    .from('personais')
    .update({
      slug, cidade: 'Curitiba', uf: 'PR', cep: '80010000', lat: -25.4, lng: -49.2,
      whatsapp: '41999998888', instagram: 'carla.fit', especialidades: ['Emagrecimento'],
      cref_numero: '012345-G', cref_uf: 'PR', cref_foto_path: 'x/y.png', cref_status: 'verificado',
    })
    .eq('id', p.id)
  expect(r.error).toBeNull()
  const sl = clienteServicoSemLimite()
  const aluno = await sl.from('alunos').insert({ personal_id: p.id, nome: 'Aluno Secreto' })
  expect(aluno.error).toBeNull()
  const fotos = Array.from({ length: 13 }, (_, i) => ({ personal_id: p.id, storage_path: `${p.id}/f${i}.webp`, ordem: i }))
  for (const f of fotos) expect((await sl.from('fotos').insert(f)).error).toBeNull()
  const t = await p.cliente
    .from('treinos')
    .insert([
      { personal_id: p.id, titulo: 'Pronto', rascunho: false, dias: [{ nome: 'Treino A', exercicios: [{ nome: 'Agachamento', series: 3 }] }] },
      { personal_id: p.id, titulo: 'Rascunho', rascunho: true, dias: [] },
    ])
    .select('id, titulo')
  expect(t.error).toBeNull()
  treinoPronto = t.data!.find((x) => x.titulo === 'Pronto')!.id
})

afterAll(async () => {
  await limparTeste()
})

describe('perfil_publico', () => {
  it('não publicado devolve null', async () => {
    const { data, error } = await clienteAnonimo().rpc('perfil_publico', { p_slug: slug })
    expect(error).toBeNull()
    expect(data).toBeNull()
  })

  it('slug inexistente devolve null', async () => {
    const { data, error } = await clienteAnonimo().rpc('perfil_publico', { p_slug: 'nao-existe-xyz' })
    expect(error).toBeNull()
    expect(data).toBeNull()
  })

  describe('publicado', () => {
    beforeAll(async () => {
      expect((await clienteServico().from('personais').update({ publicado: true }).eq('id', p.id)).error).toBeNull()
    })

    it('não vaza dados sensíveis nem alunos', async () => {
      const { data } = await clienteAnonimo().rpc('perfil_publico', { p_slug: slug })
      expect(data).not.toBeNull()
      for (const k of ['cpf', 'cep', 'lat', 'lng', 'cref_numero', 'cref_foto_path', 'alunos']) {
        expect(data).not.toHaveProperty(k)
      }
      expect(JSON.stringify(data)).not.toContain('Aluno Secreto')
      expect(data.cidade).toBe('Curitiba')
      expect(data.cref_verificado).toBe(true)
      expect(data.nome).toBe('Personal de Teste')
    })

    it('só entram as 10 fotos liberadas (de 13) e o rascunho não aparece', async () => {
      const { data } = await clienteAnonimo().rpc('perfil_publico', { p_slug: slug })
      expect(data.fotos).toHaveLength(10)
      expect(data.treinos.map((t: { titulo: string }) => t.titulo)).toEqual(['Pronto'])
    })

    it('despublicado_admin devolve null', async () => {
      await clienteServico().from('personais').update({ despublicado_admin: true }).eq('id', p.id)
      const { data } = await clienteAnonimo().rpc('perfil_publico', { p_slug: slug })
      expect(data).toBeNull()
      await clienteServico().from('personais').update({ despublicado_admin: false }).eq('id', p.id)
    })
  })
})

describe('treino_publico', () => {
  it('devolve o treino pronto com dias; rascunho e id alheio dão null', async () => {
    const anon = clienteAnonimo()
    const { data } = await anon.rpc('treino_publico', { p_slug: slug, p_id: treinoPronto })
    expect(data.titulo).toBe('Pronto')
    expect(data.dias[0].exercicios[0].nome).toBe('Agachamento')
    const rasc = await clienteServico().from('treinos').select('id').eq('personal_id', p.id).eq('rascunho', true).single()
    expect((await anon.rpc('treino_publico', { p_slug: slug, p_id: rasc.data!.id })).data).toBeNull()
    expect((await anon.rpc('treino_publico', { p_slug: 'outro', p_id: treinoPronto })).data).toBeNull()
  })

  it('não publicado devolve null', async () => {
    await clienteServico().from('personais').update({ publicado: false }).eq('id', p.id)
    const { data } = await clienteAnonimo().rpc('treino_publico', { p_slug: slug, p_id: treinoPronto })
    expect(data).toBeNull()
  })
})
