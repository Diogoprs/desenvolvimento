import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { clienteAnonimo, clienteServico, criarPersonalTeste, forcarPlanoGratis, limparTeste } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>

let a: Personal
let b: Personal
const arquivos: string[] = []

beforeAll(async () => {
  a = await criarPersonalTeste()
  await forcarPlanoGratis(a.id)
  b = await criarPersonalTeste()
  await forcarPlanoGratis(b.id)
})

afterAll(async () => {
  if (arquivos.length) await clienteServico().storage.from('avatares').remove(arquivos)
  await limparTeste()
})

const urlAvatar = (id: string) =>
  `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/avatares/${id}/perfil.webp`

async function completarPerfil(p: Personal, slug: string) {
  const { error } = await p.cliente
    .from('personais')
    .update({
      slug,
      foto_url: urlAvatar(p.id),
      whatsapp: '11987654321',
      cep: '01310100',
      uf: 'SP',
      cidade: 'São Paulo',
      especialidades: ['Emagrecimento'],
      sobre: 'Personal há 10 anos.',
      atendimento: ['presencial'],
      preco_aula: 120,
    })
    .eq('id', p.id)
  expect(error).toBeNull()
  // O CREF só é gravado pelo servidor ou pela RPC enviar_cref: número e foto da carteira (UF opcional).
  const s = await clienteServico().from('personais').update({ cref_numero: '012345-G', cref_uf: 'SP', cref_foto_path: `${p.id}/c.png` }).eq('id', p.id)
  expect(s.error).toBeNull()
}

async function lerPublicado(p: Personal) {
  const { data, error } = await p.cliente.from('personais').select('publicado').eq('id', p.id).single()
  expect(error).toBeNull()
  return data!.publicado as boolean
}

describe('publicar_perfil', () => {
  it('perfil incompleto lança PERFIL_INCOMPLETO com os campos', async () => {
    const { error } = await a.cliente.rpc('publicar_perfil')
    expect(error?.message).toMatch(/^PERFIL_INCOMPLETO:/)
    expect(error?.message).toContain('Foto de perfil')
    expect(error?.message).toContain('Pelo menos 1 tipo de treino')
    expect(await lerPublicado(a)).toBe(false)
  })

  it('sem tipo de treino ainda falta só esse item', async () => {
    await completarPerfil(a, `perfil-a-${Date.now().toString(36)}`)
    const { error } = await a.cliente.rpc('publicar_perfil')
    expect(error?.message).toBe('PERFIL_INCOMPLETO:Pelo menos 1 tipo de treino')
  })

  it('perfil completo publica e despublicar_perfil tira do ar', async () => {
    const ins = await a.cliente.from('tipos_treino').insert({ personal_id: a.id, nome: 'Funcional' })
    expect(ins.error).toBeNull()
    const r = await a.cliente.rpc('publicar_perfil')
    expect(r.error).toBeNull()
    expect(await lerPublicado(a)).toBe(true)

    const d = await a.cliente.rpc('despublicar_perfil')
    expect(d.error).toBeNull()
    expect(await lerPublicado(a)).toBe(false)
  })

  it('desativado (ou despublicado_admin antigo) não publica, mesmo com perfil completo', async () => {
    const s = await clienteServico().from('personais').update({ despublicado_admin: true }).eq('id', a.id)
    expect(s.error).toBeNull()
    const r = await a.cliente.rpc('publicar_perfil')
    expect(r.error?.message).toContain('CADASTRO_DESATIVADO')
    expect(await lerPublicado(a)).toBe(false)
    await clienteServico().from('personais').update({ despublicado_admin: false, situacao_cadastro: 'desativado' }).eq('id', a.id)
    expect((await a.cliente.rpc('publicar_perfil')).error?.message).toContain('CADASTRO_DESATIVADO')
    expect(await lerPublicado(a)).toBe(false)
  })

  it('o dono continua sem poder gravar publicado direto', async () => {
    const { error } = await b.cliente.from('personais').update({ publicado: true }).eq('id', b.id)
    expect(error?.message).toContain('CAMPO_PROTEGIDO:publicado')
  })

  it('anônimo não chama publicar_perfil nem despublicar_perfil', async () => {
    const anon = clienteAnonimo()
    expect((await anon.rpc('publicar_perfil')).error).not.toBeNull()
    expect((await anon.rpc('despublicar_perfil')).error).not.toBeNull()
  })
})

describe('slug_disponivel', () => {
  it('true para livre, true para o meu, false para o de outro', async () => {
    const { data: meu } = await a.cliente.from('personais').select('slug').eq('id', a.id).single()
    expect((await a.cliente.rpc('slug_disponivel', { p_slug: 'livre-' + Date.now().toString(36) })).data).toBe(true)
    expect((await a.cliente.rpc('slug_disponivel', { p_slug: meu!.slug })).data).toBe(true)
    expect((await b.cliente.rpc('slug_disponivel', { p_slug: meu!.slug })).data).toBe(false)
  })
})

describe('bucket avatares', () => {
  const corpo = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/webp' })

  it('o dono grava na própria pasta e qualquer um lê pela URL pública', async () => {
    const caminho = `${a.id}/perfil.webp`
    arquivos.push(caminho)
    const up = await a.cliente.storage.from('avatares').upload(caminho, corpo, { upsert: true, contentType: 'image/webp' })
    expect(up.error).toBeNull()
    const sobrescreve = await a.cliente.storage.from('avatares').upload(caminho, corpo, { upsert: true, contentType: 'image/webp' })
    expect(sobrescreve.error).toBeNull()

    const url = clienteAnonimo().storage.from('avatares').getPublicUrl(caminho).data.publicUrl
    const r = await fetch(url)
    expect(r.status).toBe(200)
  })

  it('não grava nem apaga na pasta de outro personal', async () => {
    const dele = `${a.id}/perfil.webp`
    const invasao = await b.cliente.storage.from('avatares').upload(dele, corpo, { upsert: true, contentType: 'image/webp' })
    expect(invasao.error).not.toBeNull()
    const outra = `${a.id}/outra.webp`
    arquivos.push(outra)
    expect((await b.cliente.storage.from('avatares').upload(outra, corpo, { contentType: 'image/webp' })).error).not.toBeNull()
    await b.cliente.storage.from('avatares').remove([dele])
    const { data } = await clienteServico().storage.from('avatares').list(a.id)
    expect(data?.map((x) => x.name)).toContain('perfil.webp')
  })

  it('anônimo não grava', async () => {
    const { error } = await clienteAnonimo().storage.from('avatares').upload(`${a.id}/anon.webp`, corpo, { contentType: 'image/webp' })
    expect(error).not.toBeNull()
  })
})

describe('foto_url, lat e lng no banco', () => {
  const atualizar = (p: Personal, campos: Record<string, unknown>) =>
    p.cliente.from('personais').update(campos).eq('id', p.id)

  it('aceita a própria pasta e null; recusa URL externa e pasta de outro', async () => {
    expect((await atualizar(b, { foto_url: urlAvatar(b.id) })).error).toBeNull()
    expect((await atualizar(b, { foto_url: urlAvatar(b.id) + '?v=123' })).error).toBeNull()
    expect((await atualizar(b, { foto_url: 'https://evil.example/x.png' })).error).not.toBeNull()
    expect((await atualizar(b, { foto_url: urlAvatar(a.id) })).error).not.toBeNull()
    expect((await atualizar(b, { foto_url: null })).error).toBeNull()
  })

  it('recusa lat e lng fora da faixa', async () => {
    expect((await atualizar(b, { lat: 91 })).error).not.toBeNull()
    expect((await atualizar(b, { lng: -181 })).error).not.toBeNull()
    expect((await atualizar(b, { lat: -23.56, lng: -46.65 })).error).toBeNull()
  })
})
