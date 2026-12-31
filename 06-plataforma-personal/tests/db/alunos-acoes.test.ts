import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { criarPersonalTeste, forcarPlanoGratis, limparTeste } from './ajuda'

afterAll(async () => {
  await limparTeste()
})

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>
let a: Personal
let b: Personal
let alunoDeB: string

beforeAll(async () => {
  a = await criarPersonalTeste()
  await forcarPlanoGratis(a.id)
  b = await criarPersonalTeste()
  await forcarPlanoGratis(b.id)
  const { data, error } = await b.cliente.from('alunos').insert({ personal_id: b.id, nome: 'Aluno do B' }).select('id').single()
  expect(error).toBeNull()
  alunoDeB = data!.id
})

// Mesmas consultas de salvarAluno/arquivarAluno: 0 linhas afetadas vira "Não encontramos este aluno."
describe('ações de aluno em linha de outro personal', () => {
  it('salvar não altera nem devolve linha', async () => {
    const { data, error } = await a.cliente.from('alunos').update({ nome: 'Invadido' }).eq('id', alunoDeB).eq('personal_id', a.id).select('id')
    expect(error).toBeNull()
    expect(data).toEqual([])
  })
  it('arquivar não altera nem devolve linha', async () => {
    const { data, error } = await a.cliente.from('alunos').update({ arquivado: true }).eq('id', alunoDeB).eq('personal_id', a.id).select('id')
    expect(error).toBeNull()
    expect(data).toEqual([])
    const { data: dele } = await b.cliente.from('alunos').select('nome, arquivado').eq('id', alunoDeB).single()
    expect(dele).toEqual({ nome: 'Aluno do B', arquivado: false })
  })
})
