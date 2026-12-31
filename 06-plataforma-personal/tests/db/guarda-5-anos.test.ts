import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { executarExpurgo } from '@/lib/conta/expurgo'
import { depsExpurgoReais } from '@/lib/conta/expurgo-servidor'
import { clienteAnonimo, clienteServico, criarPersonalTeste, gerarCpfValido, limparTeste, encerrarComoServidor } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>
let admin: Personal

const ANO_MS = 365.25 * 86_400_000
const anosAte = (iso: string) => (new Date(iso).getTime() - Date.now()) / ANO_MS

beforeAll(async () => {
  admin = await criarPersonalTeste()
  expect((await clienteServico().from('papeis').insert({ conta_id: admin.id, papel: 'admin' })).error).toBeNull()
})

afterAll(async () => {
  await limparTeste()
})

async function lerConta(id: string) {
  const { data, error } = await clienteServico()
    .from('contas').select('encerrada_em, guardar_ate').eq('id', id).single()
  expect(error).toBeNull()
  return data as { encerrada_em: string | null; guardar_ate: string | null }
}

async function lerSituacao(id: string) {
  const { data } = await clienteServico()
    .from('personais').select('situacao_cadastro, situacao_motivo').eq('id', id).single()
  return data as { situacao_cadastro: string; situacao_motivo: string | null }
}

/** Personal com página no ar, um aluno e uma foto (para conferir o que some e o que fica). */
async function personalNoAr() {
  const p = await criarPersonalTeste()
  const s = clienteServico()
  const slug = `guarda-${Date.now()}-${Math.floor(Math.random() * 1e6)}`
  expect((await s.from('personais').update({ slug, publicado: true }).eq('id', p.id)).error).toBeNull()
  const aluno = await s.from('alunos').insert({ personal_id: p.id, nome: 'Aluno Guardado' }).select('id').single()
  expect(aluno.error).toBeNull()
  return { ...p, slug, alunoId: aluno.data!.id as string }
}

describe('encerrar a conta', () => {
  it('só o servidor encerra (depois da senha): a sessão do usuário não chama nenhuma das duas RPCs (Task H2, C1)', async () => {
    const p = await criarPersonalTeste()
    const antiga = await p.cliente.rpc('encerrar_minha_conta')
    expect(antiga.error).not.toBeNull()
    const nova = await p.cliente.rpc('encerrar_conta', { p_uid: p.id })
    expect(nova.error).not.toBeNull()
    expect((await clienteAnonimo().rpc('encerrar_conta', { p_uid: p.id })).error).not.toBeNull()
    expect((await lerConta(p.id)).encerrada_em).toBeNull()
  })

  it('marca encerrado, guarda por 5 anos, tira do ar e mantém as linhas', async () => {
    const p = await personalNoAr()
    expect((await clienteAnonimo().rpc('perfil_publico', { p_slug: p.slug })).data).not.toBeNull()

    const r = await encerrarComoServidor(p.id)
    expect(r.error).toBeNull()
    expect((r.data as { slug: string }).slug).toBe(p.slug)

    const c = await lerConta(p.id)
    expect(c.encerrada_em).not.toBeNull()
    expect(anosAte(c.guardar_ate!)).toBeGreaterThan(4.99)
    expect(anosAte(c.guardar_ate!)).toBeLessThan(5.01)
    expect((await lerSituacao(p.id)).situacao_cadastro).toBe('encerrado')

    // Anônimo não vê mais a página.
    expect((await clienteAnonimo().rpc('perfil_publico', { p_slug: p.slug })).data).toBeNull()
    // Nada foi apagado.
    expect((await clienteServico().from('alunos').select('id').eq('personal_id', p.id)).data).toHaveLength(1)

    // Repetir não muda nada.
    expect((await encerrarComoServidor(p.id)).error).toBeNull()
    expect((await lerConta(p.id)).encerrada_em).toBe(c.encerrada_em)
  })

  it('a conta encerrada não lê nem escreve (direto ou por RPC), só vê a própria linha de contas', async () => {
    const p = await personalNoAr()
    expect((await encerrarComoServidor(p.id)).error).toBeNull()
    const c = p.cliente

    expect((await c.from('alunos').select('id')).data).toEqual([])
    expect((await c.from('personais').select('id')).data).toEqual([])
    expect((await c.from('planos').select('id')).data).toEqual([])
    const propria = await c.from('contas').select('id, encerrada_em').eq('id', p.id).maybeSingle()
    expect(propria.data?.encerrada_em).toBeTruthy()

    const ins = await c.from('alunos').insert({ personal_id: p.id, nome: 'Novo' })
    expect(ins.error).not.toBeNull()
    const upd = await c.from('contas').update({ nome: 'Outro' }).eq('id', p.id)
    expect(upd.error?.message ?? '').toContain('CONTA_ENCERRADA')
    const rpc = await c.rpc('enviar_para_analise')
    expect(rpc.error?.message ?? '').toContain('CONTA_ENCERRADA')
    const up = await c.storage.from('avatares').upload(`${p.id}/x.webp`, new Uint8Array([1, 2, 3]), { contentType: 'image/webp' })
    expect(up.error).not.toBeNull()
  })

  it('admin vê o encerrado na lista e na ficha; admin não encerra a própria conta', async () => {
    const p = await personalNoAr()
    expect((await encerrarComoServidor(p.id)).error).toBeNull()

    const lista = await admin.cliente.rpc('admin_personais_lista', { p_busca: p.slug, p_situacao: 'encerrado' })
    expect(lista.error).toBeNull()
    expect((lista.data as { id: string }[]).map((l) => l.id)).toEqual([p.id])
    const ficha = await admin.cliente.rpc('admin_ficha_personal', { p_personal: p.id })
    expect((ficha.data as { alunos: { total: number } }).alunos.total).toBe(1)
    const guarda = await admin.cliente.rpc('admin_guarda_conta', { p_conta: p.id })
    expect((guarda.data as { encerrada_em: string | null }).encerrada_em).toBeTruthy()

    const resumo = await admin.cliente.rpc('admin_resumo')
    expect(resumo.error).toBeNull()

    const proprio = await encerrarComoServidor(admin.id)
    expect(proprio.error?.message ?? '').toContain('ADMIN_NAO_ENCERRA')
    expect((await lerConta(admin.id)).encerrada_em).toBeNull()

    // Quem não é admin não lê a guarda nem reativa.
    const outro = await criarPersonalTeste()
    expect((await outro.cliente.rpc('admin_guarda_conta', { p_conta: p.id })).error?.message ?? '').toContain('SEM_PERMISSAO')
    expect((await outro.cliente.rpc('reativar_conta', { p_conta: p.id })).error?.message ?? '').toContain('SEM_PERMISSAO')
  })

  it('reativar conta devolve a situação de antes e limpa a guarda', async () => {
    const p = await personalNoAr()
    expect((await encerrarComoServidor(p.id)).error).toBeNull()
    expect((await admin.cliente.rpc('reativar_conta', { p_conta: p.id })).error).toBeNull()

    const c = await lerConta(p.id)
    expect(c).toEqual({ encerrada_em: null, guardar_ate: null })
    expect((await lerSituacao(p.id)).situacao_cadastro).toBe('ativo')
    expect((await clienteAnonimo().rpc('perfil_publico', { p_slug: p.slug })).data).not.toBeNull()
    // Volta a ler e escrever.
    expect((await p.cliente.from('alunos').select('id')).data).toHaveLength(1)

    const denovo = await admin.cliente.rpc('reativar_conta', { p_conta: p.id })
    expect(denovo.error?.message ?? '').toContain('CONTA_NAO_ENCERRADA')
  })

  it('desativado que encerra e é reativado volta desativado, com o motivo e a guarda contando', async () => {
    const p = await personalNoAr()
    expect((await admin.cliente.rpc('desativar_cadastro', { p_personal: p.id, p_motivo: 'Foto falsa' })).error).toBeNull()
    expect((await encerrarComoServidor(p.id)).error).toBeNull()
    expect((await admin.cliente.rpc('reativar_conta', { p_conta: p.id })).error).toBeNull()
    expect(await lerSituacao(p.id)).toEqual({ situacao_cadastro: 'desativado', situacao_motivo: 'Foto falsa' })
    const c = await lerConta(p.id)
    expect(c.encerrada_em).toBeNull()
    expect(anosAte(c.guardar_ate!)).toBeGreaterThan(4.99)
  })

  it('recadastro com o CPF de uma conta encerrada: CONTA_ENCERRADA; conta_encerrada_por acha por e-mail e CPF', async () => {
    const cpf = gerarCpfValido()
    const p = await criarPersonalTeste({ cpf })
    expect((await encerrarComoServidor(p.id)).error).toBeNull()

    const s = clienteServico()
    expect((await s.rpc('conta_encerrada_por', { p_email: p.email.toUpperCase(), p_cpf: null })).data).toBe(true)
    expect((await s.rpc('conta_encerrada_por', { p_email: null, p_cpf: cpf })).data).toBe(true)
    expect((await s.rpc('conta_encerrada_por', { p_email: 'ninguem@exemplo.test', p_cpf: gerarCpfValido() })).data).toBe(false)
    // Só o servidor consulta.
    expect((await clienteAnonimo().rpc('conta_encerrada_por', { p_email: p.email, p_cpf: null })).error).not.toBeNull()
    expect((await admin.cliente.rpc('conta_encerrada_por', { p_email: p.email, p_cpf: null })).error).not.toBeNull()

    const { criarUsuarioTeste } = await import('./ajuda')
    const novo = await criarUsuarioTeste()
    const r = await novo.cliente.rpc('registrar_conta', { p_nome: 'De Novo', p_cpf: cpf, p_aceite: true, p_personal: true })
    expect(r.error?.message ?? '').toContain('CONTA_ENCERRADA')
  })
})

describe('guarda de quem o admin desativou', () => {
  it('desativar e desaprovar marcam 5 anos; reativar e enviar para análise limpam', async () => {
    const p = await personalNoAr()
    expect((await lerConta(p.id)).guardar_ate).toBeNull()

    expect((await admin.cliente.rpc('desativar_cadastro', { p_personal: p.id, p_motivo: 'Denúncia' })).error).toBeNull()
    expect(anosAte((await lerConta(p.id)).guardar_ate!)).toBeGreaterThan(4.99)

    expect((await admin.cliente.rpc('reativar_cadastro', { p_personal: p.id })).error).toBeNull()
    expect((await lerConta(p.id)).guardar_ate).toBeNull()

    expect((await admin.cliente.rpc('desativar_cadastro', { p_personal: p.id, p_motivo: 'Denúncia' })).error).toBeNull()
    expect((await lerConta(p.id)).guardar_ate).not.toBeNull()
    expect((await p.cliente.rpc('enviar_para_analise')).error).toBeNull()
    expect((await lerConta(p.id)).guardar_ate).toBeNull()

    expect((await admin.cliente.rpc('desaprovar_cadastro', { p_personal: p.id, p_motivo: 'CREF ilegível' })).error).toBeNull()
    expect((await lerConta(p.id)).guardar_ate).not.toBeNull()
    // Desativado continua entrando no painel (não é encerrado).
    expect((await p.cliente.from('alunos').select('id')).data).toHaveLength(1)
  })
})

describe('alunos: apagar vira arquivar', () => {
  it('o personal não apaga; arquivar marca a data e desarquivar limpa', async () => {
    const p = await personalNoAr()
    const del = await p.cliente.from('alunos').delete().eq('id', p.alunoId)
    expect(del.error).not.toBeNull()
    expect((await clienteServico().from('alunos').select('id').eq('id', p.alunoId)).data).toHaveLength(1)

    expect((await p.cliente.from('alunos').update({ arquivado: true }).eq('id', p.alunoId)).error).toBeNull()
    const a1 = await clienteServico().from('alunos').select('arquivado_em').eq('id', p.alunoId).single()
    expect(a1.data?.arquivado_em).toBeTruthy()
    expect((await p.cliente.from('alunos').update({ arquivado: false }).eq('id', p.alunoId)).error).toBeNull()
    const a2 = await clienteServico().from('alunos').select('arquivado_em').eq('id', p.alunoId).single()
    expect(a2.data?.arquivado_em).toBeNull()
  })
})

describe('expurgo (service_role)', () => {
  it('lista só as contas com a guarda vencida; ninguém além da service_role chama', async () => {
    const vencida = await personalNoAr()
    const futura = await personalNoAr()
    expect((await encerrarComoServidor(vencida.id)).error).toBeNull()
    expect((await encerrarComoServidor(futura.id)).error).toBeNull()
    const s = clienteServico()
    const passado = new Date(Date.now() - 86_400_000).toISOString()
    expect((await s.from('contas').update({ guardar_ate: passado }).eq('id', vencida.id)).error).toBeNull()

    const r = await s.rpc('expurgo_contas_vencidas')
    expect(r.error).toBeNull()
    const ids = (r.data as { id: string; situacao_cadastro: string; admin: boolean }[])
    const minha = ids.find((x) => x.id === vencida.id)
    expect(minha).toMatchObject({ situacao_cadastro: 'encerrado', admin: false })
    expect(ids.some((x) => x.id === futura.id)).toBe(false)

    expect((await vencida.cliente.rpc('expurgo_contas_vencidas')).error).not.toBeNull()
    expect((await admin.cliente.rpc('expurgo_contas_vencidas')).error).not.toBeNull()
    expect((await clienteAnonimo().rpc('expurgar_alunos_arquivados', { p_corte: '2000-01-01' })).error).not.toBeNull()
  })

  it('apaga alunos arquivados há mais de 5 anos (com aulas), e recusa corte recente', async () => {
    const p = await personalNoAr()
    const s = clienteServico()
    const velho = (await s.from('alunos').insert({ personal_id: p.id, nome: 'Arquivado Velho' }).select('id').single()).data!.id as string
    const recente = (await s.from('alunos').insert({ personal_id: p.id, nome: 'Arquivado Recente' }).select('id').single()).data!.id as string
    const aula = await s.from('aulas')
      .insert({ personal_id: p.id, periodo: '[2020-01-02 10:00+00,2020-01-02 11:00+00)' }).select('id').single()
    expect(aula.error).toBeNull()
    expect((await s.from('aula_alunos').insert({ aula_id: aula.data!.id, aluno_id: velho })).error).toBeNull()
    // Arquiva depois de ter aula (arquivado não entra em aula nova).
    expect((await s.from('alunos').update({ arquivado: true }).in('id', [velho, recente])).error).toBeNull()
    const seisAnos = new Date(Date.now() - 6 * ANO_MS).toISOString()
    expect((await s.from('alunos').update({ arquivado_em: seisAnos }).eq('id', velho)).error).toBeNull()

    const recusa = await s.rpc('expurgar_alunos_arquivados', { p_corte: new Date(Date.now() - 4 * ANO_MS).toISOString() })
    expect(recusa.error?.message ?? '').toContain('CORTE_INVALIDO')

    const corte = new Date(Date.now() - 5 * ANO_MS - 86_400_000).toISOString()
    const r = await s.rpc('expurgar_alunos_arquivados', { p_corte: corte })
    expect(r.error).toBeNull()
    expect(r.data).toBeGreaterThanOrEqual(1)
    const restantes = (await s.from('alunos').select('id').eq('personal_id', p.id)).data!.map((a) => a.id)
    expect(restantes).not.toContain(velho)
    expect(restantes).toContain(recente)
    expect(restantes).toContain(p.alunoId)
    expect((await s.from('aula_alunos').select('aluno_id').eq('aula_id', aula.data!.id)).data).toEqual([])
    // Idempotente: rodar de novo não apaga mais nada deste personal.
    expect((await s.rpc('expurgar_alunos_arquivados', { p_corte: corte })).error).toBeNull()
    expect((await s.from('alunos').select('id').eq('personal_id', p.id)).data).toHaveLength(2)
  })

  it('rotina completa: apaga arquivos, usuário e linhas da conta vencida; ativo com data vencida fica', async () => {
    const s = clienteServico()
    const vencida = await personalNoAr()
    const ativa = await personalNoAr()
    expect((await encerrarComoServidor(vencida.id)).error).toBeNull()
    const bytes = new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80])
    for (const [bucket, caminho] of [['avatares', `${vencida.id}/perfil.webp`], ['portfolio', `${vencida.id}/a.webp`], ['cref', `${vencida.id}/carteira.webp`]]) {
      const { error } = await s.storage.from(bucket).upload(caminho, bytes, { contentType: 'image/webp', upsert: true })
      expect(error, bucket).toBeNull()
    }
    const passado = new Date(Date.now() - 60_000).toISOString()
    expect((await s.from('contas').update({ guardar_ate: passado }).in('id', [vencida.id, ativa.id])).error).toBeNull()

    const reais = depsExpurgoReais(s)
    const ids = new Set([vencida.id, ativa.id])
    const logs: string[] = []
    const resumo = await executarExpurgo({
      ...reais,
      // Só as contas deste teste (o banco de desenvolvimento é compartilhado).
      listarContasVencidas: async () => (await reais.listarContasVencidas()).filter((c) => ids.has(c.id)),
      // Pendências do Asaas: só as deste teste (nenhuma); o banco é compartilhado.
      pendencias: { ...reais.pendencias, listarPendencias: async () => [], assinaturasDeContasEncerradas: async () => [] },
      registrar: (m) => logs.push(m),
    })
    expect(resumo.falhas).toBe(0)
    expect(resumo.contas_apagadas).toBe(1)

    expect((await s.auth.admin.getUserById(vencida.id)).data?.user ?? null).toBeNull()
    expect((await s.from('contas').select('id').eq('id', vencida.id)).data).toEqual([])
    expect((await s.from('alunos').select('id').eq('personal_id', vencida.id)).data).toEqual([])
    for (const bucket of ['avatares', 'portfolio', 'cref']) {
      expect((await s.storage.from(bucket).list(vencida.id)).data ?? [], bucket).toEqual([])
    }
    // Ativo nunca: a segunda conferência do servidor ignora, mesmo com a data vencida.
    expect((await s.from('contas').select('id').eq('id', ativa.id)).data).toHaveLength(1)
    expect(logs.join('\n')).toContain(ativa.id)

    // Idempotente: de novo, nada a apagar destas contas.
    const denovo = await executarExpurgo({
      ...reais,
      listarContasVencidas: async () => (await reais.listarContasVencidas()).filter((c) => ids.has(c.id)),
      // Pendências do Asaas: só as deste teste (nenhuma); o banco é compartilhado.
      pendencias: { ...reais.pendencias, listarPendencias: async () => [], assinaturasDeContasEncerradas: async () => [] },
      gravarResumo: async () => {},
      registrar: () => {},
    })
    expect(denovo.contas_apagadas).toBe(0)
    expect(denovo.falhas).toBe(0)
    await s.from('expurgos').delete().gte('executado_em', new Date(Date.now() - 600_000).toISOString())
  })

  it('registra a execução em expurgos (admin lê, personal não)', async () => {
    const s = clienteServico()
    const ins = await s.from('expurgos').insert({ contas_apagadas: 0, alunos_apagados: 0 }).select('id').single()
    expect(ins.error).toBeNull()
    const adm = await admin.cliente.from('expurgos').select('id').eq('id', ins.data!.id)
    expect(adm.data).toHaveLength(1)
    const outro = await criarPersonalTeste()
    expect((await outro.cliente.from('expurgos').select('id')).data).toEqual([])
    await s.from('expurgos').delete().eq('id', ins.data!.id)
  })
})
