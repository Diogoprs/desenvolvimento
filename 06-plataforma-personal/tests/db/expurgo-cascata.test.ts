import { afterAll, describe, expect, it } from 'vitest'
import { clienteServico, criarPersonalTeste, limparTeste } from './ajuda'

afterAll(async () => {
  await limparTeste()
})

// O expurgo apaga o usuário pela Admin API e confia no cascade das FKs.
// Este teste preenche todas as tabelas do personal e confere que nada sobra.
describe('apagar o usuário no Auth', () => {
  it('leva todas as linhas do personal (cascade), inclusive aulas com alunos e séries', async () => {
    const { id } = await criarPersonalTeste()
    const s = clienteServico()
    const ok = (r: { error: { message: string } | null }) => expect(r.error?.message ?? null).toBeNull()

    const tipo = await s.from('tipos_treino').insert({ personal_id: id, nome: 'Funcional' }).select('id').single()
    ok(tipo)
    ok(await s.from('fotos').insert({ personal_id: id, storage_path: `${id}/a.webp` }))
    ok(await s.from('treinos').insert({ personal_id: id, titulo: 'Treino A' }))
    ok(await s.from('academias').insert({ personal_id: id, nome: 'Academia X' }))
    const aluno = await s.from('alunos').insert({ personal_id: id, nome: 'Maria' }).select('id').single()
    ok(aluno)
    ok(await s.from('horarios_atendimento').insert({ personal_id: id, dia_semana: 1, inicio: '06:00', fim: '12:00' }))
    ok(await s.from('bloqueios').insert({ personal_id: id, periodo: '[2030-01-01 10:00+00,2030-01-01 12:00+00)' }))
    const serie = await s
      .from('series_aula')
      .insert({ personal_id: id, dias_semana: [1], hora: '07:00', duracao_min: 60, inicio: '2030-01-07', fim: '2030-02-07' })
      .select('id')
      .single()
    ok(serie)
    ok(await s.from('series_alunos').insert({ serie_id: serie.data!.id, aluno_id: aluno.data!.id }))
    const aula = await s
      .from('aulas')
      .insert({ personal_id: id, periodo: '[2030-01-02 10:00+00,2030-01-02 11:00+00)', tipo_treino_id: tipo.data!.id })
      .select('id')
      .single()
    ok(aula)
    ok(await s.from('aula_alunos').insert({ aula_id: aula.data!.id, aluno_id: aluno.data!.id }))
    ok(await s.from('alteracoes_agenda').insert({ personal_id: id, tipo: 'aula', consome: true }))
    ok(await s.from('assinaturas').insert({ personal_id: id, plano_id: 'plano1', preco_contratado: 30, valido_ate: '2030-01-01' }))
    ok(
      await s.from('cobrancas').insert({
        id: `pay_teste_${id}`, personal_id: id, tipo: 'assinatura', plano_id: 'plano1', valor: 30, vencimento: '2030-01-01', status: 'PENDENTE',
      }),
    )

    ok(await s.from('pedidos_lgpd').insert({ conta_id: id, texto: 'Pedido ao encarregado', prazo: '2030-01-16T00:00:00Z' }))

    const { error } = await s.auth.admin.deleteUser(id)
    expect(error).toBeNull()

    const porPersonal = [
      'fotos', 'tipos_treino', 'treinos', 'academias', 'alunos', 'horarios_atendimento', 'bloqueios',
      'series_aula', 'aulas', 'alteracoes_agenda', 'assinaturas', 'cobrancas',
    ]
    for (const t of porPersonal) {
      const r = await s.from(t).select('personal_id').eq('personal_id', id)
      expect(r.error, t).toBeNull()
      expect(r.data, t).toEqual([])
    }
    expect((await s.from('contas').select('id').eq('id', id)).data).toEqual([])
    expect((await s.from('personais').select('id').eq('id', id)).data).toEqual([])
    expect((await s.from('papeis').select('conta_id').eq('conta_id', id)).data).toEqual([])
    expect((await s.from('pedidos_lgpd').select('conta_id').eq('conta_id', id)).data).toEqual([])
    expect((await s.from('aula_alunos').select('aula_id').eq('aula_id', aula.data!.id)).data).toEqual([])
    expect((await s.from('series_alunos').select('serie_id').eq('serie_id', serie.data!.id)).data).toEqual([])
  })
})
