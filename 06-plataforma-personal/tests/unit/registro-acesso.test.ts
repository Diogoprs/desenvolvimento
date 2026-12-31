import { describe, expect, it, vi } from 'vitest'
import { ipDaRequisicao, userAgentDaRequisicao } from '@/lib/legal/acesso'

const inserir = vi.fn()
vi.mock('@/lib/supabase/admin', () => ({
  criarClienteAdmin: () => ({ from: (tabela: string) => ({ insert: (linha: unknown) => inserir(tabela, linha) }) }),
}))

const h = (o: Record<string, string>) => new Headers(o)

describe('ipDaRequisicao', () => {
  it('usa o primeiro endereço do x-forwarded-for', () => {
    expect(ipDaRequisicao(h({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1', 'x-real-ip': '198.51.100.2' }))).toBe('203.0.113.7')
    expect(ipDaRequisicao(h({ 'x-forwarded-for': ' 2001:db8::1 ' }))).toBe('2001:db8::1')
  })

  it('sem x-forwarded-for, usa o x-real-ip', () => {
    expect(ipDaRequisicao(h({ 'x-real-ip': '198.51.100.2' }))).toBe('198.51.100.2')
    expect(ipDaRequisicao(h({ 'x-forwarded-for': '', 'x-real-ip': '198.51.100.2' }))).toBe('198.51.100.2')
  })

  it('valor que não é IP vira nulo (não quebra a gravação)', () => {
    expect(ipDaRequisicao(h({ 'x-forwarded-for': 'unknown' }))).toBeNull()
    expect(ipDaRequisicao(h({ 'x-real-ip': '<script>' }))).toBeNull()
    expect(ipDaRequisicao(h({}))).toBeNull()
  })

  it('IPv4 com porta perde a porta', () => {
    expect(ipDaRequisicao(h({ 'x-forwarded-for': '203.0.113.7:51234' }))).toBe('203.0.113.7')
  })
})

describe('userAgentDaRequisicao', () => {
  it('corta em 500 caracteres; vazio vira nulo', () => {
    expect(userAgentDaRequisicao(h({ 'user-agent': 'Mozilla/5.0' }))).toBe('Mozilla/5.0')
    expect(userAgentDaRequisicao(h({ 'user-agent': 'a'.repeat(900) }))?.length).toBe(500)
    expect(userAgentDaRequisicao(h({}))).toBeNull()
  })
})

describe('registrarAcesso', () => {
  it('grava conta, evento, IP e navegador pela service_role', async () => {
    inserir.mockResolvedValue({ error: null })
    const { registrarAcesso } = await import('@/lib/legal/registrar-acesso')
    await registrarAcesso('11111111-1111-1111-1111-111111111111', 'login', h({ 'x-forwarded-for': '203.0.113.7', 'user-agent': 'UA' }))
    expect(inserir).toHaveBeenCalledWith('registros_acesso', {
      conta_id: '11111111-1111-1111-1111-111111111111', evento: 'login', ip: '203.0.113.7', user_agent: 'UA',
    })
  })

  it('falha na gravação não derruba o login (fica no log)', async () => {
    inserir.mockResolvedValue({ error: { message: 'x' } })
    const erro = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { registrarAcesso } = await import('@/lib/legal/registrar-acesso')
    await expect(registrarAcesso('11111111-1111-1111-1111-111111111111', 'logout', h({}))).resolves.toBeUndefined()
    expect(erro).toHaveBeenCalled()
    erro.mockRestore()
  })

  it('erro de rede na gravação também não derruba', async () => {
    const erro = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    inserir.mockImplementation(() => { throw new Error('rede') })
    const { registrarAcesso } = await import('@/lib/legal/registrar-acesso')
    await expect(registrarAcesso('11111111-1111-1111-1111-111111111111', 'troca_senha', h({}))).resolves.toBeUndefined()
    expect(erro).toHaveBeenCalled()
    erro.mockRestore()
  })
})
