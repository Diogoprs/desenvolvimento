import { z } from 'zod'

const texto = (max: number) => z.string().trim().max(max, `Use até ${max} letras.`)
const textoOpcional = (max: number) =>
  z.preprocess((v) => (v == null ? '' : v), texto(max)).transform((s) => s)

export const esquemaExercicio = z.object({
  nome: z.string().trim().min(1, 'Informe o nome do exercício.').max(120, 'O nome do exercício pode ter até 120 letras.'),
  series: z.coerce
    .number({ error: 'Séries: informe um número de 1 a 20.' })
    .int('Séries: informe um número inteiro de 1 a 20.')
    .min(1, 'Séries: informe um número de 1 a 20.')
    .max(20, 'Séries: informe um número de 1 a 20.'),
  repeticoes: textoOpcional(40),
  tempo: textoOpcional(40),
  descanso: textoOpcional(40),
  obs: textoOpcional(300),
})

export const esquemaDia = z.object({
  nome: z.string().trim().min(1, 'Dê um nome ao dia (por exemplo, Treino A).').max(80, 'O nome do dia pode ter até 80 letras.'),
  exercicios: z.array(esquemaExercicio).max(50, 'Use até 50 exercícios por dia.'),
})

export const esquemaTreino = z.object({
  titulo: z.string().trim().min(1, 'Informe o título do treino.').max(160, 'O título pode ter até 160 letras.'),
  objetivo: textoOpcional(200),
  nivel: z.enum(['iniciante', 'intermediario', 'avancado', '']),
  descricao: textoOpcional(2000),
  dias: z.array(esquemaDia).max(14, 'Use até 14 dias.'),
})

export type DadosTreino = z.infer<typeof esquemaTreino>
export type ResultadoTreino = { ok: true; dados: DadosTreino } | { ok: false; erros: string[] }

function nomeDoDia(t: unknown, i: number): string {
  const dias = (t as { dias?: unknown } | null)?.dias
  const nome = Array.isArray(dias) ? (dias[i] as { nome?: unknown } | undefined)?.nome : undefined
  return typeof nome === 'string' && nome.trim() ? nome.trim() : `Dia ${i + 1}`
}

/** Diz onde está o problema, por exemplo "Treino A, exercício 2: ...". */
function localizar(t: unknown, path: PropertyKey[], mensagem: string): string {
  if (path[0] !== 'dias' || typeof path[1] !== 'number') return mensagem
  const dia = nomeDoDia(t, path[1])
  if (path[2] === 'exercicios' && typeof path[3] === 'number') return `${dia}, exercício ${path[3] + 1}: ${mensagem}`
  return `${dia}: ${mensagem}`
}

/** Confere o treino. Para publicar, exige ao menos um dia e um exercício em cada dia. */
export function validarTreino(t: unknown, opcoes: { publicar: boolean }): ResultadoTreino {
  const r = esquemaTreino.safeParse(t)
  if (!r.success) {
    const erros = [...new Set(r.error.issues.map((i) => localizar(t, i.path, i.message)))]
    return { ok: false, erros }
  }
  if (opcoes.publicar) {
    const d = r.data.dias
    if (d.length === 0) return { ok: false, erros: ['Adicione pelo menos um dia de treino'] }
    const vazios = d.filter((dia) => dia.exercicios.length === 0).map((dia) => `Adicione pelo menos um exercício em ${dia.nome}`)
    if (vazios.length > 0) return { ok: false, erros: vazios }
  }
  return { ok: true, dados: r.data }
}

const numeroOuNulo = (rotulo: string, opcoes: { inteiro?: boolean; min: number; max: number }) =>
  z.preprocess(
    (v) => {
      if (v == null) return null
      const bruto = String(v).trim()
      const s = bruto.includes(',') ? bruto.replace(/\./g, '').replace(',', '.') : bruto
      if (s === '') return null
      return Number(s)
    },
    z
      .number({ error: `${rotulo}: informe um número.` })
      .min(opcoes.min, `${rotulo}: valor inválido.`)
      .max(opcoes.max, `${rotulo}: valor muito alto.`)
      .refine((n) => !opcoes.inteiro || Number.isInteger(n), `${rotulo}: use um número inteiro.`)
      .nullable(),
  )

const vazioParaNulo = (s: string) => (s === '' ? null : s)

export const esquemaTipoTreino = z.object({
  nome: z.string().trim().min(1, 'Informe o nome do tipo de treino.').max(120, 'O nome pode ter até 120 letras.'),
  descricao: textoOpcional(500).transform(vazioParaNulo),
  duracao_min: numeroOuNulo('Duração', { inteiro: true, min: 1, max: 600 }),
  preco: numeroOuNulo('Preço', { min: 0, max: 99999999 }),
})

export const esquemaAcademia = z.object({
  nome: z.string().trim().min(1, 'Informe o nome da academia.').max(160, 'O nome pode ter até 160 letras.'),
  endereco: textoOpcional(300).transform(vazioParaNulo),
  cep: z.preprocess(
    (v) => String(v ?? '').replace(/\D/g, ''),
    z.string().regex(/^(\d{8})?$/, 'CEP: digite os 8 números.'),
  ).transform(vazioParaNulo),
})
