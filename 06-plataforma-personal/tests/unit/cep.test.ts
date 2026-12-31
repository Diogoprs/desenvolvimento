import { describe, it, expect, vi } from 'vitest'
import { buscarCep } from '@/lib/cep'

const resp = (body: unknown, ok = true) =>
  ({ ok, status: ok ? 200 : 500, json: async () => body }) as Response

const brasil = {
  cep: '01310100', state: 'SP', city: 'São Paulo', neighborhood: 'Bela Vista',
  street: 'Avenida Paulista',
  location: { coordinates: { latitude: '-23.56', longitude: '-46.65' } },
}
const via = { cep: '01310-100', uf: 'SP', localidade: 'São Paulo', bairro: 'Bela Vista', logradouro: 'Avenida Paulista' }

describe('buscarCep', () => {
  it('BrasilAPI ok', async () => {
    const f = vi.fn().mockResolvedValue(resp(brasil))
    const r = await buscarCep('01310-100', f as unknown as typeof fetch)
    expect(f).toHaveBeenCalledWith('https://brasilapi.com.br/api/cep/v2/01310100')
    expect(r).toEqual({ cep: '01310100', uf: 'SP', cidade: 'São Paulo', bairro: 'Bela Vista', logradouro: 'Avenida Paulista', lat: -23.56, lng: -46.65 })
  })
  it('coordenadas vazias viram null', async () => {
    const f = vi.fn().mockResolvedValue(resp({ ...brasil, location: { coordinates: {} } }))
    const r = await buscarCep('01310100', f as unknown as typeof fetch)
    expect(r?.lat).toBeNull()
    expect(r?.lng).toBeNull()
  })
  it('BrasilAPI 500 e ViaCEP ok', async () => {
    const f = vi.fn().mockResolvedValueOnce(resp({}, false)).mockResolvedValueOnce(resp(via))
    const r = await buscarCep('01310100', f as unknown as typeof fetch)
    expect(f).toHaveBeenLastCalledWith('https://viacep.com.br/ws/01310100/json/')
    expect(r).toEqual({ cep: '01310100', uf: 'SP', cidade: 'São Paulo', bairro: 'Bela Vista', logradouro: 'Avenida Paulista', lat: null, lng: null })
  })
  it('ViaCEP erro: true vira null', async () => {
    const f = vi.fn().mockResolvedValueOnce(resp({}, false)).mockResolvedValueOnce(resp({ erro: true }))
    expect(await buscarCep('99999999', f as unknown as typeof fetch)).toBeNull()
  })
  it('os dois falham (rede)', async () => {
    const f = vi.fn().mockRejectedValue(new Error('rede'))
    expect(await buscarCep('01310100', f as unknown as typeof fetch)).toBeNull()
  })
  it('CEP inválido não chama a rede', async () => {
    const f = vi.fn()
    expect(await buscarCep('123', f as unknown as typeof fetch)).toBeNull()
    expect(f).not.toHaveBeenCalled()
  })
})
