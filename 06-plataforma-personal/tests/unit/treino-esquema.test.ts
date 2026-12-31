import { describe, it, expect } from 'vitest'
import { esquemaAcademia, esquemaTipoTreino, validarTreino } from '@/lib/treinos/esquema'

const base = { titulo: 'Iniciante em casa', objetivo: '', nivel: 'iniciante', descricao: '' }
const ex = { nome: 'Agachamento', series: 3, repeticoes: '12', tempo: '', descanso: '60s', obs: '' }

describe('validarTreino', () => {
  it('rascunho vazio é aceito', () => {
    expect(validarTreino({ ...base, dias: [] }, { publicar: false }).ok).toBe(true)
  })
  it('publicar sem nenhum dia dá erro pedindo um dia', () => {
    const r = validarTreino({ ...base, dias: [] }, { publicar: true })
    expect(r).toEqual({ ok: false, erros: ['Adicione pelo menos um dia de treino'] })
  })
  it('publicar com dia sem exercício dá erro', () => {
    const r = validarTreino({ ...base, dias: [{ nome: 'Treino A', exercicios: [] }] }, { publicar: true })
    expect(r.ok).toBe(false)
    expect(!r.ok && r.erros).toEqual(['Adicione pelo menos um exercício em Treino A'])
  })
  it('aponta qual dia está sem exercício', () => {
    const r = validarTreino({ ...base, dias: [{ nome: 'Treino A', exercicios: [ex] }, { nome: 'Treino B', exercicios: [] }] }, { publicar: true })
    expect(!r.ok && r.erros).toEqual([expect.stringContaining('Adicione pelo menos um exercício')])
    expect(!r.ok && r.erros[0]).toContain('Treino B')
  })
  it('aponta dia e exercício do erro', () => {
    const r = validarTreino({ ...base, dias: [{ nome: 'Treino A', exercicios: [ex] }, { nome: 'Treino B', exercicios: [ex, { ...ex, nome: ' ' }, { ...ex, series: 0 }] }] }, { publicar: false })
    expect(!r.ok && r.erros).toEqual([
      expect.stringMatching(/^Treino B, exercício 2: .*nome do exercício/i),
      expect.stringMatching(/^Treino B, exercício 3: Séries/),
    ])
  })
  it('publicar com exercícios em todos os dias é aceito', () => {
    const r = validarTreino({ ...base, dias: [{ nome: 'Treino A', exercicios: [ex, ex] }, { nome: 'Treino B', exercicios: [ex] }] }, { publicar: true })
    expect(r.ok).toBe(true)
  })
  it('séries 0 ou 21 dão erro, até no rascunho', () => {
    for (const series of [0, 21, 1.5]) {
      const r = validarTreino({ ...base, dias: [{ nome: 'A', exercicios: [{ ...ex, series }] }] }, { publicar: false })
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.erros.join(' ')).toMatch(/séries/i)
    }
  })
  it('séries 1 e 20 são aceitas; texto numérico é convertido', () => {
    for (const series of [1, 20, '4']) {
      expect(validarTreino({ ...base, dias: [{ nome: 'A', exercicios: [{ ...ex, series }] }] }, { publicar: true }).ok).toBe(true)
    }
  })
  it('nome do exercício é obrigatório', () => {
    const r = validarTreino({ ...base, dias: [{ nome: 'A', exercicios: [{ ...ex, nome: '  ' }] }] }, { publicar: false })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.erros.join(' ')).toMatch(/nome do exercício/i)
  })
  it('título obrigatório e nível restrito', () => {
    expect(validarTreino({ ...base, titulo: ' ', dias: [] }, { publicar: false }).ok).toBe(false)
    expect(validarTreino({ ...base, nivel: 'mestre', dias: [] }, { publicar: false }).ok).toBe(false)
    expect(validarTreino({ ...base, nivel: '', dias: [] }, { publicar: false }).ok).toBe(true)
  })
  it('devolve os dados limpos', () => {
    const r = validarTreino({ ...base, titulo: ' X ', dias: [{ nome: ' A ', exercicios: [{ ...ex, series: '3', nome: ' Remada ' }] }] }, { publicar: false })
    expect(r.ok && r.dados.titulo).toBe('X')
    expect(r.ok && r.dados.dias[0].exercicios[0]).toMatchObject({ nome: 'Remada', series: 3 })
  })
})

describe('esquemaTipoTreino', () => {
  it('aceita e converte preço com vírgula', () => {
    const r = esquemaTipoTreino.safeParse({ nome: ' Funcional ', descricao: '', duracao_min: '50', preco: '89,90' })
    expect(r.success && r.data).toMatchObject({ nome: 'Funcional', duracao_min: 50, preco: 89.9, descricao: null })
  })
  it('vazios viram nulo e nome é obrigatório', () => {
    const r = esquemaTipoTreino.safeParse({ nome: 'X', descricao: '', duracao_min: '', preco: '' })
    expect(r.success && r.data).toMatchObject({ duracao_min: null, preco: null })
    expect(esquemaTipoTreino.safeParse({ nome: ' ', descricao: '', duracao_min: '', preco: '' }).success).toBe(false)
  })
  it('recusa duração zero e preço negativo', () => {
    expect(esquemaTipoTreino.safeParse({ nome: 'X', duracao_min: '0', preco: '' }).success).toBe(false)
    expect(esquemaTipoTreino.safeParse({ nome: 'X', duracao_min: '', preco: '-1' }).success).toBe(false)
  })
})

describe('esquemaAcademia', () => {
  it('normaliza CEP e exige 8 dígitos quando informado', () => {
    const r = esquemaAcademia.safeParse({ nome: 'Smart Fit', endereco: 'Rua A', cep: '01310-100' })
    expect(r.success && r.data.cep).toBe('01310100')
    expect(esquemaAcademia.safeParse({ nome: 'X', endereco: '', cep: '123' }).success).toBe(false)
    expect(esquemaAcademia.safeParse({ nome: 'X', endereco: '', cep: '' }).success).toBe(true)
    expect(esquemaAcademia.safeParse({ nome: '', endereco: '', cep: '' }).success).toBe(false)
  })
})
