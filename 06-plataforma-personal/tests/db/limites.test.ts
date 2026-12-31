import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  clienteAnonimo,
  clienteServico,
  clienteServicoSemLimite,
  criarPersonalTeste,
  forcarPlanoGratis,
  limparTeste,
} from './ajuda'

afterAll(async () => {
  await limparTeste()
})

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>

const TABELAS = ['fotos', 'tipos_treino', 'treinos', 'academias', 'alunos'] as const

/** Apaga (com a service_role) todos os itens do personal, para reaproveitar o mesmo usuário. */
async function zerarItens(personalId: string) {
  const servico = clienteServico()
  for (const t of TABELAS) {
    const { error } = await servico.from(t).delete().eq('personal_id', personalId)
    expect(error).toBeNull()
  }
}

/**
 * Um personal por bloco, zerado antes de cada teste (poupa o limite de entradas por hora do
 * Supabase Auth, que estoura se cada teste criar um usuário).
 */
function personalDoBloco(): () => Personal {
  let p: Personal
  beforeAll(async () => {
    p = await criarPersonalTeste()
    await forcarPlanoGratis(p.id)
  })
  beforeEach(async () => {
    await zerarItens(p.id)
  })
  return () => p
}

type Item = 'fotos' | 'tipos_treino' | 'treinos' | 'academias'

// Linha mínima válida de cada item (sem personal_id).
const linha: Record<Item, (n: number) => Record<string, unknown>> = {
  fotos: (n) => ({ storage_path: `teste/foto-${n}.jpg` }),
  tipos_treino: (n) => ({ nome: `Tipo ${n}` }),
  treinos: (n) => ({ titulo: `Treino ${n}`, rascunho: true }),
  academias: (n) => ({ nome: `Academia ${n}` }),
}

async function inserir(
  cliente: SupabaseClient,
  tabela: string,
  personalId: string,
  dados: Record<string, unknown>,
) {
  const caminho = typeof dados.storage_path === 'string' ? { storage_path: dados.storage_path.split("teste/").join(`${personalId}/`) } : {}
  return cliente.from(tabela).insert({ personal_id: personalId, ...dados, ...caminho }).select('id').single()
}

async function inserirN(cliente: SupabaseClient, tabela: Item, personalId: string, n: number) {
  for (let i = 1; i <= n; i++) {
    const { error } = await inserir(cliente, tabela, personalId, linha[tabela](i))
    expect(error).toBeNull()
  }
}

describe('limite de plano por item (plano grátis = 10)', () => {
  const pessoal = personalDoBloco()

  for (const item of ['fotos', 'tipos_treino', 'treinos', 'academias'] as const) {
    it(`${item}: 10 entram, o 11º falha com LIMITE_PLANO:${item}`, async () => {
      const p = pessoal()
      await inserirN(p.cliente, item, p.id, 10)

      const { data, error } = await inserir(p.cliente, item, p.id, linha[item](11))
      expect(data).toBeNull()
      expect(error).not.toBeNull()
      expect(error!.message).toContain(`LIMITE_PLANO:${item}`)

      const { count } = await p.cliente
        .from(item)
        .select('id', { count: 'exact', head: true })
        .eq('personal_id', p.id)
      expect(count).toBe(10)
    })
  }

  it('treinos: rascunhos contam (9 publicados + 1 rascunho bloqueiam o 11º)', async () => {
    const p = pessoal()
    for (let i = 1; i <= 9; i++) {
      const { error } = await inserir(p.cliente, 'treinos', p.id, { titulo: `T${i}`, rascunho: false })
      expect(error).toBeNull()
    }
    const quinto = await inserir(p.cliente, 'treinos', p.id, { titulo: 'T10', rascunho: true })
    expect(quinto.error).toBeNull()
    const sexto = await inserir(p.cliente, 'treinos', p.id, { titulo: 'T11', rascunho: false })
    expect(sexto.error!.message).toContain('LIMITE_PLANO:treinos')
  })

  it('os itens são contados separadamente', async () => {
    const p = pessoal()
    await inserirN(p.cliente, 'fotos', p.id, 5)
    const academia = await inserir(p.cliente, 'academias', p.id, { nome: 'Outra' })
    expect(academia.error).toBeNull()
  })

  it('inserção em lote de 11 numa única requisição falha inteira', async () => {
    const p = pessoal()
    const lote = Array.from({ length: 11 }, (_, i) => ({ personal_id: p.id, nome: `A${i}` }))
    const { error } = await p.cliente.from('academias').insert(lote)
    expect(error!.message).toContain('LIMITE_PLANO:academias')
    const { count } = await p.cliente
      .from('academias')
      .select('id', { count: 'exact', head: true })
      .eq('personal_id', p.id)
    expect(count).toBe(0)
  })

  it('concorrência: com 9 academias, 3 inserções simultâneas → exatamente 1 entra', async () => {
    const p = pessoal()
    await inserirN(p.cliente, 'academias', p.id, 9)
    const resultados = await Promise.all(
      [1, 2, 3].map((i) => inserir(p.cliente, 'academias', p.id, { nome: `Paralela ${i}` })),
    )
    const ok = resultados.filter((r) => r.error === null)
    const falhas = resultados.filter((r) => r.error !== null)
    expect(ok).toHaveLength(1)
    expect(falhas).toHaveLength(2)
    for (const f of falhas) expect(f.error!.message).toContain('LIMITE_PLANO:academias')

    const { count } = await p.cliente
      .from('academias')
      .select('id', { count: 'exact', head: true })
      .eq('personal_id', p.id)
    expect(count).toBe(10)
  })
})

describe('alunos: só os ativos contam', () => {
  const pessoal = personalDoBloco()

  it('10 ativos; 11º falha; arquivar libera; desarquivar volta a falhar', async () => {
    const p = pessoal()
    const ids: string[] = []
    for (let i = 1; i <= 10; i++) {
      const { data, error } = await inserir(p.cliente, 'alunos', p.id, { nome: `Aluno ${i}` })
      expect(error).toBeNull()
      ids.push(data!.id)
    }

    const sexto = await inserir(p.cliente, 'alunos', p.id, { nome: 'Aluno 11' })
    expect(sexto.error!.message).toContain('LIMITE_PLANO:alunos')

    const arquivar = await p.cliente.from('alunos').update({ arquivado: true }).eq('id', ids[0])
    expect(arquivar.error).toBeNull()

    const sextoDeNovo = await inserir(p.cliente, 'alunos', p.id, { nome: 'Aluno 11' })
    expect(sextoDeNovo.error).toBeNull()

    const desarquivar = await p.cliente.from('alunos').update({ arquivado: false }).eq('id', ids[0])
    expect(desarquivar.error).not.toBeNull()
    expect(desarquivar.error!.message).toContain('LIMITE_PLANO:alunos')

    const { data: aluno } = await p.cliente.from('alunos').select('arquivado').eq('id', ids[0]).single()
    expect(aluno!.arquivado).toBe(true)
  })

  it('inserir um aluno já arquivado não conta no limite', async () => {
    const p = pessoal()
    for (let i = 1; i <= 10; i++) {
      const { error } = await inserir(p.cliente, 'alunos', p.id, { nome: `Aluno ${i}` })
      expect(error).toBeNull()
    }
    const arquivado = await inserir(p.cliente, 'alunos', p.id, { nome: 'Antigo', arquivado: true })
    expect(arquivado.error).toBeNull()
  })

  it('outras edições de aluno ativo no limite continuam permitidas', async () => {
    const p = pessoal()
    const ids: string[] = []
    for (let i = 1; i <= 10; i++) {
      const { data } = await inserir(p.cliente, 'alunos', p.id, { nome: `Aluno ${i}` })
      ids.push(data!.id)
    }
    const { error } = await p.cliente
      .from('alunos')
      .update({ nome: 'Novo nome', arquivado: false })
      .eq('id', ids[0])
    expect(error).toBeNull()
  })
})

describe('plano vencido simulado (admin acima do limite)', () => {
  const pessoal = personalDoBloco()

  it('fotos_status libera as 10 mais antigas e bloqueia as 3 mais novas; meus_limites mostra 13/10', async () => {
    const p = pessoal()
    const base = Date.parse('2026-01-01T00:00:00Z')
    const lote = Array.from({ length: 13 }, (_, i) => ({
      personal_id: p.id,
      storage_path: `${p.id}/vencido-${i}.jpg`,
      criado_em: new Date(base + i * 60_000).toISOString(),
    }))
    const ins = await clienteServicoSemLimite().from('fotos').insert(lote)
    expect(ins.error).toBeNull()

    const { data, error } = await p.cliente
      .from('fotos_status')
      .select('storage_path, liberado')
      .eq('personal_id', p.id)
      .order('criado_em')
    expect(error).toBeNull()
    expect(data!.map((f) => f.liberado)).toEqual([true, true, true, true, true, true, true, true, true, true, false, false, false])
    expect(data![0].storage_path).toBe(`${p.id}/vencido-0.jpg`)

    const limites = await p.cliente.rpc('meus_limites')
    expect(limites.error).toBeNull()
    expect(limites.data).toContainEqual({ item: 'fotos', usado: 13, limite: 10 })
    expect(limites.data).toContainEqual({ item: 'alunos', usado: 0, limite: 10 })
    expect(limites.data).toHaveLength(6)

    // Acima do limite, o personal não insere mais nada.
    const nova = await inserir(p.cliente, 'fotos', p.id, linha.fotos(14))
    expect(nova.error!.message).toContain('LIMITE_PLANO:fotos')
  })

  it('alunos_status: aluno arquivado volta liberado = false', async () => {
    const p = pessoal()
    const { data: a } = await inserir(p.cliente, 'alunos', p.id, { nome: 'A' })
    await p.cliente.from('alunos').update({ arquivado: true }).eq('id', a!.id)
    const { data } = await p.cliente.from('alunos_status').select('liberado').eq('id', a!.id).single()
    expect(data!.liberado).toBe(false)
  })

  it('a service_role sem o pedido explícito respeita o limite', async () => {
    const p = pessoal()
    await inserirN(p.cliente, 'fotos', p.id, 10)
    const { error } = await inserir(clienteServico(), 'fotos', p.id, linha.fotos(11))
    expect(error!.message).toContain('LIMITE_PLANO:fotos')
  })

  it('o personal não consegue ignorar o limite enviando o cabeçalho x-ignorar-limite', async () => {
    const p = pessoal()
    await inserirN(p.cliente, 'fotos', p.id, 10)
    const { error } = await p.cliente
      .from('fotos')
      .insert({ personal_id: p.id, storage_path: `${p.id}/burla.jpg` })
      .setHeader('x-ignorar-limite', 'on')
    expect(error).not.toBeNull()
    expect(error!.message).toContain('LIMITE_PLANO:fotos')
  })
})

describe('isolamento (RLS)', () => {
  let a: Personal
  let b: Personal
  beforeAll(async () => {
    a = await criarPersonalTeste()
    await forcarPlanoGratis(a.id)
    b = await criarPersonalTeste()
    await forcarPlanoGratis(b.id)
  })

  it('o personal B não lê nem altera as fotos do A', async () => {
    const { data: foto } = await inserir(a.cliente, 'fotos', a.id, linha.fotos(1))

    const leitura = await b.cliente.from('fotos').select('id').eq('personal_id', a.id)
    expect(leitura.error).toBeNull()
    expect(leitura.data).toEqual([])

    const status = await b.cliente.from('fotos_status').select('id').eq('personal_id', a.id)
    expect(status.data).toEqual([])

    const apagar = await b.cliente.from('fotos').delete().eq('id', foto!.id).select('id')
    expect(apagar.data ?? []).toEqual([])
    const aindaExiste = await a.cliente.from('fotos').select('id').eq('id', foto!.id)
    expect(aindaExiste.data).toHaveLength(1)
  })

  it('o personal B não insere itens em nome do A', async () => {
    const { error } = await inserir(b.cliente, 'academias', a.id, { nome: 'Invasão' })
    expect(error).not.toBeNull()
    expect(error!.code).toBe('42501')
  })

  it('anônimos não leem alunos nem itens', async () => {
    const p = a
    await inserir(p.cliente, 'alunos', p.id, { nome: 'Secreto', whatsapp: '11999999999' })
    for (const t of ['alunos', 'alunos_status', 'fotos', 'treinos']) {
      // Sem grant para anon: a leitura dá erro de permissão (não só vazio).
      const { data, error } = await clienteAnonimo().from(t).select('*').eq('personal_id', p.id)
      expect(data).toBeNull()
      expect(error).not.toBeNull()
      expect(error!.code).toBe('42501')
    }
    const limites = await clienteAnonimo().rpc('meus_limites')
    expect(limites.error).not.toBeNull()
  })
})

describe('limite desconhecido fecha na falha (limite_atual = NULL)', () => {
  const pessoal = personalDoBloco()
  const ID_TEMP = 'gratis_teste_null'

  // Garante a volta do plano grátis mesmo se o teste quebrar no meio.
  async function restaurarGratis() {
    const servico = clienteServico()
    const { data } = await servico.from('planos').select('id').eq('id', ID_TEMP)
    if (data && data.length > 0) {
      const { error } = await servico.from('planos').update({ id: 'gratis' }).eq('id', ID_TEMP)
      expect(error).toBeNull()
    }
  }
  afterAll(restaurarGratis)

  it('sem a linha gratis: inserir falha com LIMITE_PLANO, item_liberado = false, meus_limites = 0', async () => {
    const p = pessoal()
    const antes = await inserir(p.cliente, 'fotos', p.id, linha.fotos(1))
    expect(antes.error).toBeNull()

    // Hoje limite_atual lê a linha 'gratis'; trocar o id dela faz limite_atual devolver NULL.
    const servico = clienteServico()
    const troca = await servico.from('planos').update({ id: ID_TEMP }).eq('id', 'gratis')
    expect(troca.error).toBeNull()
    try {
      const nova = await inserir(p.cliente, 'fotos', p.id, linha.fotos(2))
      expect(nova.data).toBeNull()
      expect(nova.error).not.toBeNull()
      expect(nova.error!.message).toContain('LIMITE_PLANO:fotos')

      const aluno = await inserir(p.cliente, 'alunos', p.id, { nome: 'Sem limite' })
      expect(aluno.error!.message).toContain('LIMITE_PLANO:alunos')

      const status = await p.cliente
        .from('fotos_status')
        .select('liberado')
        .eq('id', antes.data!.id)
        .single()
      expect(status.error).toBeNull()
      expect(status.data!.liberado).toBe(false)

      const limites = await p.cliente.rpc('meus_limites')
      expect(limites.error).toBeNull()
      expect(limites.data).toContainEqual({ item: 'fotos', usado: 1, limite: 0 })
    } finally {
      await restaurarGratis()
    }

    const depois = await p.cliente.rpc('meus_limites')
    expect(depois.data).toContainEqual({ item: 'fotos', usado: 1, limite: 10 })
  })
})
