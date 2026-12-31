import { describe, it, expect } from 'vitest'
import { mensagemDeErro } from '@/lib/erros'
import { destinoSeguro, esquemaEmail, esquemaNovaSenha, MSG } from '@/lib/validacao/cadastro'

describe('esqueci minha senha', () => {
  it('o destino /redefinir-senha passa pela lista permitida do callback', () => {
    expect(destinoSeguro('/redefinir-senha')).toBe('/redefinir-senha')
  })
  it('a mensagem única é a combinada', () => {
    expect(MSG.esqueci).toBe('Se houver uma conta com esse e-mail, enviamos o link.')
  })
  it('e-mail: aceita e apara; recusa o inválido', () => {
    expect(esquemaEmail.parse({ email: '  a@b.com ' }).email).toBe('a@b.com')
    expect(esquemaEmail.safeParse({ email: 'abc' }).success).toBe(false)
  })
  it('nova senha: mínimo de 8 como no cadastro, e as duas iguais', () => {
    expect(esquemaNovaSenha.safeParse({ senha: '12345678', confirmacao: '12345678' }).success).toBe(true)
    const curta = esquemaNovaSenha.safeParse({ senha: '1234567', confirmacao: '1234567' })
    expect(curta.success).toBe(false)
    expect(!curta.success && curta.error.issues[0].message).toBe(MSG.senha)
    const diferente = esquemaNovaSenha.safeParse({ senha: '12345678', confirmacao: '12345679' })
    expect(!diferente.success && diferente.error.issues[0]).toMatchObject({ path: ['confirmacao'], message: MSG.confirmacao })
  })
  it('erros do Auth viram português', () => {
    expect(mensagemDeErro({ code: 'same_password', message: 'New password should be different from the old password.' })).toBe(
      'Escolha uma senha diferente da atual.',
    )
    expect(mensagemDeErro({ code: 'weak_password', message: 'x' })).toBe('A senha precisa ter pelo menos 8 caracteres.')
  })
})
