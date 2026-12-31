import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { hashCodigo, hashToken, sessionIdDoToken } from '@/lib/segundo-fator/regras'
import { clienteServico, criarPersonalTeste, limparTeste } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>

const s = clienteServico()
let a: Personal
let b: Personal
let admin: Personal

async function sessionId(c: SupabaseClient): Promise<string> {
  const { data } = await c.auth.getSession()
  const id = sessionIdDoToken(data.session?.access_token ?? '')
  if (!id) throw new Error('sem session_id no token')
  return id
}

beforeAll(async () => {
  a = await criarPersonalTeste()
  b = await criarPersonalTeste()
  admin = await criarPersonalTeste()
  expect((await s.from('papeis').insert({ conta_id: admin.id, papel: 'admin' })).error).toBeNull()
})

afterAll(async () => {
  await limparTeste()
})

describe('tabelas da verificação em duas etapas', () => {
  it('cada um lê só o que é seu e ninguém grava pelo navegador', async () => {
    expect((await s.from('segundo_fator').insert({ conta_id: a.id, ligado: false })).error).toBeNull()
    expect((await s.from('aparelhos_confiaveis').insert({ conta_id: a.id, hash: hashToken('tok-a'), expira_em: new Date(Date.now() + 86_400_000).toISOString() })).error).toBeNull()
    expect((await s.from('codigos_verificacao').insert({ conta_id: a.id, finalidade: 'entrar', hash: hashCodigo(a.id, '123456'), expira_em: new Date(Date.now() + 600_000).toISOString() })).error).toBeNull()

    const proprio = await a.cliente.from('segundo_fator').select('ligado').eq('conta_id', a.id)
    expect(proprio.data).toEqual([{ ligado: false }])
    expect((await b.cliente.from('segundo_fator').select('conta_id').eq('conta_id', a.id)).data).toEqual([])
    expect((await b.cliente.from('aparelhos_confiaveis').select('id').eq('conta_id', a.id)).data).toEqual([])
    expect((await a.cliente.from('aparelhos_confiaveis').select('id').eq('conta_id', a.id)).data).toHaveLength(1)

    // Códigos: nem o dono lê.
    const codigos = await a.cliente.from('codigos_verificacao').select('id')
    expect(codigos.error).not.toBeNull()

    // Nada de escrever pelo navegador (ligar sem código, marcar a sessão, confiar no aparelho).
    expect((await b.cliente.from('segundo_fator').insert({ conta_id: b.id, ligado: true })).error).not.toBeNull()
    expect((await a.cliente.from('segundo_fator').update({ ligado: false }).eq('conta_id', a.id)).error).not.toBeNull()
    expect((await a.cliente.from('sessoes_verificadas').insert({ session_id: await sessionId(a.cliente), conta_id: a.id })).error).not.toBeNull()
    expect((await a.cliente.from('aparelhos_confiaveis').insert({ conta_id: a.id, hash: hashToken('x'), expira_em: new Date().toISOString() })).error).not.toBeNull()
    expect((await a.cliente.from('codigos_verificacao').delete().eq('conta_id', a.id)).error).not.toBeNull()
  })

  it('verificacao_pendente: desligada não pede; ligada pede até a sessão ser verificada', async () => {
    expect((await a.cliente.rpc('verificacao_pendente')).data).toBe(false)
    expect((await s.from('segundo_fator').update({ ligado: true, ligado_em: new Date().toISOString() }).eq('conta_id', a.id)).error).toBeNull()
    expect((await b.cliente.rpc('verificacao_pendente')).data).toBe(false)
    expect((await a.cliente.rpc('verificacao_pendente')).data).toBe(true)
    const sid = await sessionId(a.cliente)
    expect((await s.from('sessoes_verificadas').insert({ session_id: sid, conta_id: a.id })).error).toBeNull()
    expect((await a.cliente.rpc('verificacao_pendente')).data).toBe(false)
    // A marca de uma sessão não vale para outra conta.
    expect((await b.cliente.rpc('verificacao_pendente')).data).toBe(false)
  })

  it('a marca some quando a sessão termina (sair)', async () => {
    const c = await criarPersonalTeste()
    const sid = await sessionId(c.cliente)
    expect((await s.from('sessoes_verificadas').insert({ session_id: sid, conta_id: c.id })).error).toBeNull()
    await c.cliente.auth.signOut({ scope: 'global' })
    const { data } = await s.from('sessoes_verificadas').select('session_id').eq('session_id', sid)
    expect(data).toEqual([])
  })
})

describe('admin com verificação ligada', () => {
  it('só é admin (eh_admin e RPCs) depois de verificar a sessão', async () => {
    expect((await admin.cliente.rpc('eh_admin')).data).toBe(true)
    expect((await s.from('segundo_fator').insert({ conta_id: admin.id, ligado: true, ligado_em: new Date().toISOString() })).error).toBeNull()

    expect((await admin.cliente.rpc('eh_admin')).data).toBe(false)
    const negado = await admin.cliente.rpc('admin_assinaturas')
    expect(negado.error?.message).toContain('SEM_PERMISSAO')
    // Policies do admin também fecham: não lê o segundo fator dos outros.
    expect((await admin.cliente.from('segundo_fator').select('conta_id').eq('conta_id', a.id)).data).toEqual([])

    const sid = await sessionId(admin.cliente)
    expect((await s.from('sessoes_verificadas').insert({ session_id: sid, conta_id: admin.id })).error).toBeNull()
    expect((await admin.cliente.rpc('eh_admin')).data).toBe(true)
    expect((await admin.cliente.rpc('admin_assinaturas')).error).toBeNull()
    expect((await admin.cliente.from('segundo_fator').select('conta_id').eq('conta_id', a.id)).data).toHaveLength(1)
  })

  it('admin desliga a verificação de uma conta, com motivo e registro no histórico', async () => {
    const naoAdmin = await b.cliente.rpc('admin_desligar_segundo_fator', { p_conta: a.id, p_motivo: 'perdeu o e-mail' })
    expect(naoAdmin.error?.message).toContain('SEM_PERMISSAO')
    const semMotivo = await admin.cliente.rpc('admin_desligar_segundo_fator', { p_conta: a.id, p_motivo: '  ' })
    expect(semMotivo.error?.message).toContain('MOTIVO_INVALIDO')

    const ok = await admin.cliente.rpc('admin_desligar_segundo_fator', { p_conta: a.id, p_motivo: 'perdeu o e-mail' })
    expect(ok.error).toBeNull()
    expect((await s.from('segundo_fator').select('ligado').eq('conta_id', a.id).single()).data?.ligado).toBe(false)
    expect((await s.from('aparelhos_confiaveis').select('id').eq('conta_id', a.id)).data).toEqual([])
    expect((await s.from('codigos_verificacao').select('id').eq('conta_id', a.id)).data).toEqual([])
    const hist = await s.from('historico_personal').select('tipo, de, para, motivo, por').eq('personal_id', a.id).eq('tipo', 'segundo_fator')
    expect(hist.data).toEqual([{ tipo: 'segundo_fator', de: 'ligado', para: 'desligado', motivo: 'perdeu o e-mail', por: admin.id }])

    const deNovo = await admin.cliente.rpc('admin_desligar_segundo_fator', { p_conta: a.id, p_motivo: 'x' })
    expect(deNovo.error?.message).toContain('SEGUNDO_FATOR_DESLIGADO')
  })
})

describe('barreira da verificação no banco (0051)', () => {
  it('sessão pendente não lê nem grava os dados do personal; verificada passa; sem verificação não muda nada', async () => {
    const p = await criarPersonalTeste()
    const semFator = await criarPersonalTeste()
    expect((await s.from('segundo_fator').insert({ conta_id: p.id, ligado: true, ligado_em: new Date().toISOString() })).error).toBeNull()
    expect((await s.from('alunos').insert({ personal_id: p.id, nome: 'Aluna Guardada' })).error).toBeNull()

    // Pendente: só a própria linha de contas (o servidor precisa dela); o resto some.
    expect((await p.cliente.from('contas').select('id').eq('id', p.id)).data).toEqual([{ id: p.id }])
    expect((await p.cliente.from('personais').select('id').eq('id', p.id)).data).toEqual([])
    expect((await p.cliente.from('alunos').select('id').eq('personal_id', p.id)).data).toEqual([])
    expect((await p.cliente.from('alunos').insert({ personal_id: p.id, nome: 'Invasor' })).error).not.toBeNull()
    const upd = await p.cliente.from('contas').update({ nome: 'Trocado' }).eq('id', p.id).select('id')
    expect(upd.error !== null || (upd.data ?? []).length === 0).toBe(true)
    // RPC SECURITY DEFINER que grava: o gatilho barra.
    const rpc = await p.cliente.rpc('fazer_pedido_lgpd', { p_texto: 'pedido sem verificar' })
    expect(rpc.error?.message).toContain('VERIFICACAO_PENDENTE')
    expect((await s.from('contas').select('nome').eq('id', p.id).single()).data?.nome).not.toBe('Trocado')

    // Verificada: tudo volta.
    expect((await s.from('sessoes_verificadas').insert({ session_id: await sessionId(p.cliente), conta_id: p.id })).error).toBeNull()
    expect((await p.cliente.from('personais').select('id').eq('id', p.id)).data).toEqual([{ id: p.id }])
    expect((await p.cliente.from('alunos').select('nome').eq('personal_id', p.id)).data).toEqual([{ nome: 'Aluna Guardada' }])
    expect((await p.cliente.rpc('fazer_pedido_lgpd', { p_texto: 'pedido verificado' })).error).toBeNull()

    // Sem a verificação ligada: nada muda.
    expect((await semFator.cliente.from('personais').select('id').eq('id', semFator.id)).data).toEqual([{ id: semFator.id }])
    expect((await semFator.cliente.from('alunos').insert({ personal_id: semFator.id, nome: 'Aluno Livre' })).error).toBeNull()
  })

  it('eventos de envio e erro: só o servidor; o admin desligar limpa o bloqueio', async () => {
    const p = await criarPersonalTeste()
    expect((await s.from('segundo_fator').insert({ conta_id: p.id, ligado: true, ligado_em: new Date().toISOString() })).error).toBeNull()
    expect((await s.from('eventos_verificacao').insert([{ conta_id: p.id, tipo: 'falha' }, { conta_id: p.id, tipo: 'envio' }])).error).toBeNull()
    expect((await p.cliente.from('eventos_verificacao').select('id')).error).not.toBeNull()
    expect((await admin.cliente.rpc('admin_desligar_segundo_fator', { p_conta: p.id, p_motivo: 'bloqueado' })).error).toBeNull()
    expect((await s.from('eventos_verificacao').select('id').eq('conta_id', p.id)).data).toEqual([])
  })
})
