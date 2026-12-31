import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { clienteAnonimo, clienteServico, criarPersonalTeste, forcarPlanoGratis, limparTeste } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>
let a: Personal
let b: Personal
const arquivos: string[] = []
const corpo = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/webp' })

beforeAll(async () => {
  a = await criarPersonalTeste()
  await forcarPlanoGratis(a.id)
  b = await criarPersonalTeste()
  await forcarPlanoGratis(b.id)
})

afterAll(async () => {
  if (arquivos.length) await clienteServico().storage.from('portfolio').remove(arquivos)
  await limparTeste()
})

describe('bucket portfolio', () => {
  it('o dono atualiza (upsert) na própria pasta e o outro personal não', async () => {
    const caminho = `${a.id}/upsert.webp`
    arquivos.push(caminho)
    expect((await a.cliente.storage.from('portfolio').upload(caminho, corpo, { contentType: 'image/webp' })).error).toBeNull()
    const novo = new Blob([new Uint8Array([9, 9, 9])], { type: 'image/webp' })
    expect((await a.cliente.storage.from('portfolio').update(caminho, novo, { contentType: 'image/webp' })).error).toBeNull()
    const outro = await b.cliente.storage.from('portfolio').update(caminho, novo, { contentType: 'image/webp' })
    expect(outro.error).not.toBeNull()
    const baixado = await clienteServico().storage.from('portfolio').download(caminho)
    expect((await baixado.data!.arrayBuffer()).byteLength).toBe(3)
  })

  it('o dono grava e apaga na própria pasta e qualquer um lê pela URL pública', async () => {
    const caminho = `${a.id}/teste.webp`
    arquivos.push(caminho)
    const up = await a.cliente.storage.from('portfolio').upload(caminho, corpo, { contentType: 'image/webp' })
    expect(up.error).toBeNull()
    const url = clienteAnonimo().storage.from('portfolio').getPublicUrl(caminho).data.publicUrl
    expect((await fetch(url)).status).toBe(200)
    expect((await a.cliente.storage.from('portfolio').remove([caminho])).error).toBeNull()
    const { data } = await clienteServico().storage.from('portfolio').list(a.id)
    expect(data?.map((x) => x.name)).not.toContain('teste.webp')
  })

  it('não grava nem apaga na pasta de outro personal', async () => {
    const dele = `${a.id}/dele.webp`
    arquivos.push(dele)
    expect((await a.cliente.storage.from('portfolio').upload(dele, corpo, { contentType: 'image/webp' })).error).toBeNull()
    expect((await b.cliente.storage.from('portfolio').upload(`${a.id}/invasao.webp`, corpo, { contentType: 'image/webp' })).error).not.toBeNull()
    await b.cliente.storage.from('portfolio').remove([dele])
    const { data } = await clienteServico().storage.from('portfolio').list(a.id)
    expect(data?.map((x) => x.name)).toContain('dele.webp')
  })

  it('anônimo não grava e o bucket recusa tipo que não é imagem', async () => {
    const anon = await clienteAnonimo().storage.from('portfolio').upload(`${a.id}/anon.webp`, corpo, { contentType: 'image/webp' })
    expect(anon.error).not.toBeNull()
    const texto = new Blob(['oi'], { type: 'text/plain' })
    const r = await a.cliente.storage.from('portfolio').upload(`${a.id}/nota.txt`, texto, { contentType: 'text/plain' })
    expect(r.error).not.toBeNull()
  })
})

describe('fotos.storage_path', () => {
  const inserir = (cliente: typeof a.cliente, id: string, caminho: string) =>
    cliente.from('fotos').insert({ personal_id: id, storage_path: caminho }).select('id').single()

  it('aceita só um arquivo direto na própria pasta', async () => {
    const ok = await inserir(a.cliente, a.id, `${a.id}/x.webp`)
    expect(ok.error).toBeNull()
    const id = ok.data!.id
    const ruins = [`${b.id}/x.webp`, `${a.id}/sub/x.webp`, `${a.id}/../${b.id}/x.webp`, `${a.id}/..`, 'qualquer/coisa.webp', `${a.id}/`]
    for (const caminho of ruins) {
      expect((await inserir(a.cliente, a.id, caminho)).error, caminho).not.toBeNull()
      expect((await a.cliente.from('fotos').update({ storage_path: caminho }).eq('id', id)).error, caminho).not.toBeNull()
    }
    expect((await a.cliente.from('fotos').update({ storage_path: `${a.id}/y.jpg` }).eq('id', id)).error).toBeNull()
  })
})
