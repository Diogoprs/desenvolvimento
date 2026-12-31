import { describe, it, expect } from 'vitest'
import { mensagemDeErro } from '@/lib/erros'

describe('mensagemDeErro', () => {
  it('CPF já cadastrado', () => {
    expect(mensagemDeErro(new Error('CPF_JA_CADASTRADO'))).toBe("Este CPF já tem uma conta. Use 'Entrar'.")
  })
  it('conta encerrada (CPF de conta encerrada e login banido) e reativação', () => {
    const msg = 'Esta conta foi encerrada. Fale com o suporte para reativar.'
    const generica = 'Não foi possível concluir o cadastro com estes dados. Se você já teve uma conta aqui, fale com o suporte.'
    // CPF de conta encerrada no cadastro (registrar_conta, 23505, ou código vindo pela URL): genérica.
    expect(mensagemDeErro(new Error('CONTA_ENCERRADA'))).toBe(generica)
    expect(mensagemDeErro('CONTA_ENCERRADA')).toBe(generica)
    expect(mensagemDeErro({ code: '23505', message: 'CONTA_ENCERRADA' })).toBe(generica)
    // A própria sessão encerrada (barreira, 42501) e o login banido: a mensagem da conta encerrada.
    expect(mensagemDeErro({ code: '42501', message: 'CONTA_ENCERRADA' })).toBe(msg)
    expect(mensagemDeErro({ code: 'user_banned', message: 'User is banned' })).toBe(msg)
    expect(mensagemDeErro(new Error('CONTA_NAO_ENCERRADA'))).toContain('não está encerrada')
    expect(mensagemDeErro(new Error('ADMIN_NAO_ENCERRA'))).toContain('administrador')
  })
  it('limite do plano', () => {
    expect(mensagemDeErro({ message: 'LIMITE_PLANO:alunos' })).toBe('Você chegou ao limite de alunos do seu plano.')
  })
  it('limite de alterações de agenda', () => {
    expect(mensagemDeErro({ message: 'LIMITE_PLANO:alteracoes' })).toContain('limite de alterações de agenda deste mês')
  })
  it('choque de horário', () => {
    expect(mensagemDeErro('CHOQUE_HORARIO')).toBe('Já existe uma aula nesse horário.')
  })
  it('choque de horário pelo código 23P01 da restrição de exclusão', () => {
    expect(mensagemDeErro({ code: '23P01', message: 'conflicting key value violates exclusion constraint "sem_choque"' })).toBe('Já existe uma aula nesse horário.')
  })
  it('aula lotada', () => {
    expect(mensagemDeErro({ message: 'AULA_LOTADA' })).toBe('Esta aula já está com todas as vagas preenchidas.')
  })
  it('aluno bloqueado', () => {
    expect(mensagemDeErro(new Error('ALUNO_BLOQUEADO'))).toBe('Este aluno está arquivado ou acima do limite do seu plano.')
  })
  it('códigos da agenda', () => {
    expect(mensagemDeErro(new Error('ALUNO_INVALIDO'))).toBe('Aluno não encontrado.')
    expect(mensagemDeErro(new Error('AULA_NAO_ENCONTRADA'))).toBe('Não encontramos esta aula.')
    expect(mensagemDeErro(new Error('SERIE_NAO_ENCONTRADA'))).toBe('Não encontramos esta série de aulas.')
    expect(mensagemDeErro(new Error('AULA_INVALIDA'))).toBe('Confira o horário e a duração da aula.')
    expect(mensagemDeErro(new Error('SERIE_INVALIDA'))).toBe('Confira os dias, o horário e as datas da série.')
  })
  it('aluno com aulas não pode ser apagado', () => {
    expect(mensagemDeErro({ code: '23503', message: 'update or delete on table "alunos" violates foreign key constraint "aula_alunos_aluno_id_fkey"' })).toBe('Este aluno tem aulas registradas. Arquive em vez de apagar.')
  })
  it('e-mail já registrado', () => {
    expect(mensagemDeErro(new Error('User already registered'))).toBe('Este e-mail já tem uma conta.')
  })
  it('outros erros de cadastro', () => {
    expect(mensagemDeErro(new Error('CPF_INVALIDO'))).toBe('CPF inválido. Confira os números.')
    expect(mensagemDeErro(new Error('ACEITE_OBRIGATORIO'))).toBe('É preciso aceitar os termos de uso.')
    expect(mensagemDeErro(new Error('NOME_INVALIDO'))).toBe('Informe seu nome.')
    expect(mensagemDeErro(new Error('CONTA_JA_CADASTRADA'))).toBe('Esta conta já está cadastrada.')
  })
  it('CREF: pedido mudou, não é personal, decisão inválida', () => {
    expect(mensagemDeErro({ message: 'CREF_MUDOU' })).toContain('Recarregue a página')
    expect(mensagemDeErro({ message: 'PERSONAL_NAO_ENCONTRADO' })).toBe('Só personais podem enviar o CREF.')
    expect(mensagemDeErro({ message: 'DECISAO_INVALIDA' })).toBe('Escolha verificar ou recusar.')
  })
  it('o resto vira mensagem genérica', () => {
    expect(mensagemDeErro(new Error('qualquer coisa'))).toBe('Algo deu errado. Tente de novo.')
    expect(mensagemDeErro(null)).toBe('Algo deu errado. Tente de novo.')
    expect(mensagemDeErro(undefined)).toBe('Algo deu errado. Tente de novo.')
  })
})
