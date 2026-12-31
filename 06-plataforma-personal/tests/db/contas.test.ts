import { afterAll, describe, expect, it } from 'vitest'
import { cpfValido } from '@/lib/validacao/cpf'
import {
  clienteAnonimo,
  criarPersonalTeste,
  forcarPlanoGratis,
  clienteServico,
  criarUsuarioTeste,
  gerarCpfValido,
  limparTeste,
} from './ajuda'

function mascarar(cpf: string): string {
  return `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`
}

afterAll(async () => {
  await limparTeste()
})

describe('gerarCpfValido', () => {
  it('gera CPFs com 11 dígitos e dígitos verificadores válidos', () => {
    for (let i = 0; i < 50; i++) {
      const cpf = gerarCpfValido()
      expect(cpf).toMatch(/^\d{11}$/)
      expect(cpfValido(cpf)).toBe(true)
    }
  })
})

describe('registrar_conta', () => {
  it('com CPF válido cria a conta, o papel personal e a linha em personais', async () => {
    const cpf = gerarCpfValido()
    const { id, cliente } = await criarPersonalTeste({ cpf: mascarar(cpf) })

    const conta = await cliente.from('contas').select('id, nome, cpf, aceite_termos_em').eq('id', id)
    expect(conta.error).toBeNull()
    expect(conta.data).toHaveLength(1)
    expect(conta.data![0].cpf).toBe(cpf)
    expect(conta.data![0].aceite_termos_em).toBeTruthy()

    const papeis = await cliente.from('papeis').select('papel').eq('conta_id', id)
    expect(papeis.error).toBeNull()
    expect(papeis.data).toEqual([{ papel: 'personal' }])

    const personal = await cliente
      .from('personais')
      .select('id, cref_status, publicado, despublicado_admin')
      .eq('id', id)
    expect(personal.error).toBeNull()
    expect(personal.data).toEqual([
      { id, cref_status: 'nao_enviado', publicado: false, despublicado_admin: false },
    ])
  })

  it('recusa o mesmo CPF (com máscara) em outro usuário com CPF_JA_CADASTRADO', async () => {
    const cpf = gerarCpfValido()
    await criarPersonalTeste({ cpf })
    const outro = await criarUsuarioTeste()
    const { error } = await outro.cliente.rpc('registrar_conta', {
      p_nome: 'Outra Pessoa',
      p_cpf: mascarar(cpf),
      p_aceite: true,
      p_personal: true,
    })
    expect(error).not.toBeNull()
    expect(error!.message).toContain('CPF_JA_CADASTRADO')
  })

  it('recusa CPF com dígitos inválidos (111.111.111-11)', async () => {
    const usuario = await criarUsuarioTeste()
    const { error } = await usuario.cliente.rpc('registrar_conta', {
      p_nome: 'CPF Inválido',
      p_cpf: '111.111.111-11',
      p_aceite: true,
      p_personal: true,
    })
    expect(error).not.toBeNull()
    expect(error!.message).toContain('CPF_INVALIDO')
    const conta = await usuario.cliente.from('contas').select('id').eq('id', usuario.id)
    expect(conta.data ?? []).toHaveLength(0)
  })
})

describe('RLS de contas e personais', () => {
  it('o personal A não vê a conta nem o personal do B', async () => {
    const a = await criarPersonalTeste()
    const b = await criarPersonalTeste()

    const conta = await a.cliente.from('contas').select('id').eq('id', b.id)
    expect(conta.error).toBeNull()
    expect(conta.data).toEqual([])

    const personal = await a.cliente.from('personais').select('id').eq('id', b.id)
    expect(personal.error).toBeNull()
    expect(personal.data).toEqual([])
  })

  it('o anônimo não lê personais (vazio ou erro)', async () => {
    await criarPersonalTeste()
    const { data, error } = await clienteAnonimo().from('personais').select('id')
    if (!error) expect(data).toEqual([])
  })

  it('o personal não muda publicado direto', async () => {
    const p = await criarPersonalTeste()
    const { error } = await p.cliente.from('personais').update({ publicado: true }).eq('id', p.id)
    expect(error).not.toBeNull()
    expect(error!.message).toContain('CAMPO_PROTEGIDO:publicado')

    const depois = await p.cliente.from('personais').select('publicado').eq('id', p.id)
    expect(depois.data).toEqual([{ publicado: false }])
  })

  it('o anônimo não lê contas (vazio ou erro)', async () => {
    await criarPersonalTeste()
    const { data, error } = await clienteAnonimo().from('contas').select('cpf')
    if (!error) expect(data).toEqual([])
  })

  it('o personal não muda o número do CREF direto', async () => {
    const p = await criarPersonalTeste()
    const { error } = await p.cliente.from('personais').update({ cref_numero: '123456-G/SP' }).eq('id', p.id)
    expect(error).not.toBeNull()
    expect(error!.message).toContain('CAMPO_PROTEGIDO:cref')

    const depois = await clienteServico().from('personais').select('cref_numero').eq('id', p.id)
    expect(depois.data).toEqual([{ cref_numero: null }])
  })

  it('o usuário logado não se dá papel (insert em papeis)', async () => {
    const p = await criarPersonalTeste()
    const { error } = await p.cliente.from('papeis').insert({ conta_id: p.id, papel: 'admin' })
    expect(error).not.toBeNull()

    const papeis = await clienteServico().from('papeis').select('papel').eq('conta_id', p.id)
    expect(papeis.data).toEqual([{ papel: 'personal' }])
  })

  it('o dono não muda o próprio CPF em contas', async () => {
    const cpf = gerarCpfValido()
    const p = await criarPersonalTeste({ cpf })
    const { error } = await p.cliente.from('contas').update({ cpf: gerarCpfValido() }).eq('id', p.id)
    expect(error).not.toBeNull()

    const depois = await clienteServico().from('contas').select('cpf').eq('id', p.id)
    expect(depois.data).toEqual([{ cpf }])
  })

  it('o personal A não altera a linha de personais do B', async () => {
    const a = await criarPersonalTeste()
    const b = await criarPersonalTeste()
    await a.cliente.from('personais').update({ sobre: 'invadido' }).eq('id', b.id)

    const depois = await clienteServico().from('personais').select('sobre').eq('id', b.id)
    expect(depois.data).toEqual([{ sobre: null }])
  })

  it('o servidor (service_role) muda publicado', async () => {
    const p = await criarPersonalTeste()
    const { error } = await clienteServico().from('personais').update({ publicado: true }).eq('id', p.id)
    expect(error).toBeNull()
    const depois = await p.cliente.from('personais').select('publicado').eq('id', p.id)
    expect(depois.data).toEqual([{ publicado: true }])
  })

  it('o personal pode atualizar campos comuns do próprio perfil', async () => {
    const p = await criarPersonalTeste()
    const { error } = await p.cliente.from('personais').update({ sobre: 'Treino funcional' }).eq('id', p.id)
    expect(error).toBeNull()
    const depois = await p.cliente.from('personais').select('sobre').eq('id', p.id)
    expect(depois.data).toEqual([{ sobre: 'Treino funcional' }])
  })
})

describe('limite_atual', () => {
  it('devolve 10 (plano grátis) para o próprio personal fora do primeiro mês livre', async () => {
    const p = await criarPersonalTeste()
    await forcarPlanoGratis(p.id)
    const { data, error } = await p.cliente.rpc('limite_atual', { p_personal: p.id })
    expect(error).toBeNull()
    expect(data).toBe(10)
  })
})
