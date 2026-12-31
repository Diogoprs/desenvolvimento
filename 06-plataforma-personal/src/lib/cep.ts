export type Endereco = {
  cep: string
  uf: string
  cidade: string
  bairro: string
  logradouro: string
  lat: number | null
  lng: number | null
}

function numero(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

async function brasilApi(cep: string, f: typeof fetch): Promise<Endereco | null> {
  const r = await f(`https://brasilapi.com.br/api/cep/v2/${cep}`)
  if (!r.ok) return null
  const d = await r.json()
  if (!d?.city) return null
  return {
    cep,
    uf: d.state ?? '',
    cidade: d.city,
    bairro: d.neighborhood ?? '',
    logradouro: d.street ?? '',
    lat: numero(d.location?.coordinates?.latitude),
    lng: numero(d.location?.coordinates?.longitude),
  }
}

async function viaCep(cep: string, f: typeof fetch): Promise<Endereco | null> {
  const r = await f(`https://viacep.com.br/ws/${cep}/json/`)
  if (!r.ok) return null
  const d = await r.json()
  if (!d || d.erro) return null
  return {
    cep,
    uf: d.uf ?? '',
    cidade: d.localidade ?? '',
    bairro: d.bairro ?? '',
    logradouro: d.logradouro ?? '',
    lat: null,
    lng: null,
  }
}

export async function buscarCep(cep: string, f: typeof fetch = fetch): Promise<Endereco | null> {
  const limpo = cep.replace(/\D/g, '')
  if (limpo.length !== 8) return null
  try {
    const a = await brasilApi(limpo, f)
    if (a) return a
  } catch {
    // tenta o ViaCEP
  }
  try {
    return await viaCep(limpo, f)
  } catch {
    return null
  }
}

/** fetch com limite de 5 segundos, para o CEP não ficar pendurado. */
export const fetchComPrazo: typeof fetch = (entrada, init) =>
  fetch(entrada, { ...init, signal: AbortSignal.timeout(5000) })
