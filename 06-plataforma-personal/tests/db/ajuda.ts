// Ajuda para os testes de banco (rodam contra o Supabase de desenvolvimento).
// A service_role só é usada aqui, no processo de teste; nunca é impressa.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { randomBytes, randomInt } from 'node:crypto'
import { aceitesAtuais } from '@/lib/legal/documentos'

const PADRAO_EMAIL_TESTE = /^teste\+[^@]*@exemplo\.test$/

function variavel(nome: string): string {
  const valor = process.env[nome]
  if (!valor) throw new Error(`Variável ${nome} ausente no .env.local`)
  return valor
}

const opcoesSemSessao = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
} as const

export function clienteServico(): SupabaseClient {
  return createClient(
    variavel('NEXT_PUBLIC_SUPABASE_URL'),
    variavel('SUPABASE_SERVICE_ROLE_KEY'),
    opcoesSemSessao,
  )
}

/**
 * Cliente service_role que pede ao banco para ignorar o limite de plano (cabeçalho
 * x-ignorar-limite). O gatilho só aceita o pedido quando quem executa é a service_role.
 * Simula o admin/servidor inserindo além do limite (ex.: plano vencido).
 */
export function clienteServicoSemLimite(): SupabaseClient {
  return createClient(
    variavel('NEXT_PUBLIC_SUPABASE_URL'),
    variavel('SUPABASE_SERVICE_ROLE_KEY'),
    { ...opcoesSemSessao, global: { headers: { 'x-ignorar-limite': 'on' } } },
  )
}

export function clienteAnonimo(): SupabaseClient {
  return createClient(
    variavel('NEXT_PUBLIC_SUPABASE_URL'),
    variavel('NEXT_PUBLIC_SUPABASE_ANON_KEY'),
    opcoesSemSessao,
  )
}

function digitoCpf(base: string): number {
  let soma = 0
  for (let i = 0; i < base.length; i++) soma += Number(base[i]) * (base.length + 1 - i)
  const resto = (soma * 10) % 11
  return resto === 10 ? 0 : resto
}

export function gerarCpfValido(): string {
  let base = ''
  do {
    base = Array.from({ length: 9 }, () => String(randomInt(10))).join('')
  } while (/^(\d)\1{8}$/.test(base))
  const d1 = digitoCpf(base)
  const d2 = digitoCpf(base + d1)
  return `${base}${d1}${d2}`
}

/** Cria um usuário confirmado (sem conta) e devolve um cliente já logado com ele. */
export async function criarUsuarioTeste(): Promise<{
  id: string
  email: string
  cliente: SupabaseClient
}> {
  const email = `teste+${Date.now()}-${randomBytes(4).toString('hex')}@exemplo.test`
  const senha = `Senha-${randomBytes(12).toString('hex')}`
  const { data, error } = await clienteServico().auth.admin.createUser({
    email,
    password: senha,
    email_confirm: true,
  })
  if (error || !data.user) throw new Error(`Falha ao criar usuário de teste: ${error?.message}`)

  const cliente = clienteAnonimo()
  const entrada = await cliente.auth.signInWithPassword({ email, password: senha })
  if (entrada.error) throw new Error(`Falha ao entrar com o usuário de teste: ${entrada.error.message}`)

  return { id: data.user.id, email, cliente }
}

/** Cria um usuário confirmado, entra com senha e registra a conta como personal. */
export async function criarPersonalTeste(opc?: { cpf?: string }): Promise<{
  id: string
  email: string
  cliente: SupabaseClient
}> {
  const usuario = await criarUsuarioTeste()
  const { error } = await usuario.cliente.rpc('registrar_conta', {
    p_nome: 'Personal de Teste',
    p_cpf: opc?.cpf ?? gerarCpfValido(),
    p_aceite: true,
    p_personal: true,
    p_docs: aceitesAtuais(),
  })
  if (error) throw new Error(`registrar_conta falhou: ${error.message}`)
  return usuario
}

/** Apaga todos os usuários de teste (teste+*@exemplo.test); o cascade limpa as linhas. */
export async function limparTeste(): Promise<void> {
  const admin = clienteServico().auth.admin
  const apagar: string[] = []
  for (let pagina = 1; ; pagina++) {
    const { data, error } = await admin.listUsers({ page: pagina, perPage: 1000 })
    if (error) throw new Error(`Falha ao listar usuários: ${error.message}`)
    for (const u of data.users) {
      if (u.email && PADRAO_EMAIL_TESTE.test(u.email)) apagar.push(u.id)
    }
    if (data.users.length < 1000) break
  }
  for (const id of apagar) {
    // registros_acesso não tem FK (fica 6 meses mesmo sem a conta); nos testes, sai junto.
    await clienteServico().from('registros_acesso').delete().eq('conta_id', id)
    const { error } = await admin.deleteUser(id)
    if (error) throw new Error(`Falha ao apagar usuário de teste: ${error.message}`)
  }
}

/**
 * Recua `contas.criado_em` para 40 dias atrás (pelo service role), tirando o personal do primeiro
 * mês livre: sem assinatura, ele passa a ter o limite do plano grátis (5), como antes da Task 15.
 */
export async function forcarPlanoGratis(userId: string): Promise<void> {
  const { error } = await clienteServico()
    .from('contas')
    .update({ criado_em: new Date(Date.now() - 40 * 86_400_000).toISOString() })
    .eq('id', userId)
  if (error) throw new Error(`forcarPlanoGratis falhou: ${error.message}`)
}

/**
 * Encerra a conta como o servidor faz depois da nova prova de identidade:
 * encerrar_conta(p_uid) só pela service_role.
 */
export function encerrarComoServidor(id: string) {
  return clienteServico().rpc('encerrar_conta', { p_uid: id })
}
