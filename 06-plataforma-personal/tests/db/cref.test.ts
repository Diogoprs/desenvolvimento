import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { clienteAnonimo, clienteServico, criarPersonalTeste, limparTeste } from './ajuda'

type Personal = Awaited<ReturnType<typeof criarPersonalTeste>>

let p: Personal
let outro: Personal
let admin: Personal
const slug = `cref-${Date.now().toString(36)}`
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])

beforeAll(async () => {
  p = await criarPersonalTeste()
  outro = await criarPersonalTeste()
  admin = await criarPersonalTeste()
  const s = clienteServico()
  expect((await s.from('papeis').insert({ conta_id: admin.id, papel: 'admin' })).error).toBeNull()
  // Perfil publicável: só o necessário para perfil_publico devolver a linha.
  const { error } = await s.from('personais').update({ slug, publicado: true }).eq('id', p.id)
  expect(error).toBeNull()
})

afterAll(async () => {
  const bucket = clienteServico().storage.from('cref')
  const { data: arquivos } = await bucket.list(p.id)
  if (arquivos?.length) await bucket.remove(arquivos.map((a) => `${p.id}/${a.name}`))
  await limparTeste()
})

// O cref_enviado_em que o admin vê na fila (texto exato, com microssegundos).
const envio = async () => {
  const { data } = await admin.cliente.rpc('fila_cref')
  return (data as { personal_id: string; enviado_em: string }[]).find((i) => i.personal_id === p.id)?.enviado_em ?? null
}

const status = async () => {
  const { data } = await p.cliente
    .from('personais').select('cref_status, cref_motivo, cref_numero, cref_uf').eq('id', p.id).single()
  return data!
}

describe('CREF', () => {
  it('rejeita número, UF e caminho inválidos', async () => {
    const f = `${p.id}/carteira.webp`
    expect((await p.cliente.rpc('enviar_cref', { p_numero: 'abc', p_uf: 'SP', p_foto_path: f })).error?.message).toContain('CREF_INVALIDO')
    expect((await p.cliente.rpc('enviar_cref', { p_numero: '123456-G', p_uf: 'XX', p_foto_path: f })).error?.message).toContain('UF_INVALIDA')
    expect((await p.cliente.rpc('enviar_cref', { p_numero: '123456-G/RJ', p_uf: 'SP', p_foto_path: f })).error?.message).toContain('CREF_INVALIDO')
    for (const caminho of [`${outro.id}/c.webp`, `${p.id}/a/b.webp`, `${p.id}/..`, 'c.webp']) {
      const r = await p.cliente.rpc('enviar_cref', { p_numero: '123456-G', p_uf: 'SP', p_foto_path: caminho })
      expect(r.error?.message, caminho).toContain('FOTO_CREF_INVALIDA')
    }
    expect((await status()).cref_status).toBe('nao_enviado')
  })

  it('anônimo não executa as RPCs', async () => {
    const a = clienteAnonimo()
    expect((await a.rpc('enviar_cref', { p_numero: '1', p_uf: 'SP', p_foto_path: 'x/y' })).error).not.toBeNull()
    expect((await a.rpc('fila_cref')).error).not.toBeNull()
  })

  it('o personal envia e fica em análise; não decide nem lê a fila', async () => {
    const { error } = await p.cliente.rpc('enviar_cref', { p_numero: '123456 g/sp', p_uf: 'sp', p_foto_path: `${p.id}/carteira.webp` })
    expect(error).toBeNull()
    const s = await status()
    expect(s).toMatchObject({ cref_status: 'em_analise', cref_numero: '123456-G', cref_uf: 'SP', cref_motivo: null })

    const d = await p.cliente.rpc('decidir_cref', { p_personal: p.id, p_aprovado: true, p_motivo: null, p_enviado_em: null })
    expect(d.error?.code).toBe('42501')
    expect((await p.cliente.rpc('fila_cref')).error?.code).toBe('42501')
    expect((await status()).cref_status).toBe('em_analise')
    // Escrita direta continua bloqueada pelo gatilho.
    const direto = await p.cliente.from('personais').update({ cref_status: 'verificado' }).eq('id', p.id)
    expect(direto.error?.code).toBe('42501')
  })

  it('o admin vê a fila com o CPF; o outro personal não está nela', async () => {
    const { data, error } = await admin.cliente.rpc('fila_cref')
    expect(error).toBeNull()
    const item = (data as { personal_id: string; cpf: string; nome: string; enviado_em: string }[]).find((i) => i.personal_id === p.id)
    expect(item?.cpf).toMatch(/^\d{11}$/)
    expect(item?.enviado_em).toBeTruthy()
    expect((data as { personal_id: string }[]).some((i) => i.personal_id === outro.id)).toBe(false)
  })

  it('recusar exige motivo; recusado mostra o motivo e permite reenviar', async () => {
    const sem = await admin.cliente.rpc('decidir_cref', { p_personal: p.id, p_aprovado: false, p_motivo: '  ', p_enviado_em: await envio() })
    expect(sem.error?.message).toContain('MOTIVO_OBRIGATORIO')
    const ok = await admin.cliente.rpc('decidir_cref', { p_personal: p.id, p_aprovado: false, p_motivo: 'Foto ilegível', p_enviado_em: await envio() })
    expect(ok.error).toBeNull()
    expect(await status()).toMatchObject({ cref_status: 'recusado', cref_motivo: 'Foto ilegível' })

    const re = await p.cliente.rpc('enviar_cref', { p_numero: '123456-G', p_uf: 'SP', p_foto_path: `${p.id}/carteira.webp` })
    expect(re.error).toBeNull()
    expect(await status()).toMatchObject({ cref_status: 'em_analise', cref_motivo: null })
  })

  it('verificar liga o selo na página pública e reenviar volta para análise', async () => {
    expect((await admin.cliente.rpc('decidir_cref', { p_personal: p.id, p_aprovado: true, p_motivo: null, p_enviado_em: await envio() })).error).toBeNull()
    const pub = await clienteAnonimo().rpc('perfil_publico', { p_slug: slug })
    expect(pub.data?.cref_verificado).toBe(true)

    expect((await p.cliente.rpc('enviar_cref', { p_numero: '123456-G', p_uf: 'SP', p_foto_path: `${p.id}/carteira.webp` })).error).toBeNull()
    expect((await status()).cref_status).toBe('em_analise')
    const pub2 = await clienteAnonimo().rpc('perfil_publico', { p_slug: slug })
    expect(pub2.data?.cref_verificado).toBe(false)
  })

  it('decidir um personal que não enviou dá erro', async () => {
    const r = await admin.cliente.rpc('decidir_cref', { p_personal: outro.id, p_aprovado: true, p_motivo: null, p_enviado_em: null })
    expect(r.error?.message).toContain('CREF_NAO_ENCONTRADO')
  })

  it('decisão presa ao envio visto: reenvio depois de abrir a fila recusa com CREF_MUDOU', async () => {
    const f = `${p.id}/${crypto.randomUUID()}.webp`
    expect((await p.cliente.rpc('enviar_cref', { p_numero: '123456-G', p_uf: 'SP', p_foto_path: f })).error).toBeNull()
    const visto = await envio() // o admin carrega a fila
    expect(visto).toBeTruthy()
    const f2 = `${p.id}/${crypto.randomUUID()}.webp`
    expect((await p.cliente.rpc('enviar_cref', { p_numero: '654321-P', p_uf: 'RJ', p_foto_path: f2 })).error).toBeNull()
    const r = await admin.cliente.rpc('decidir_cref', { p_personal: p.id, p_aprovado: true, p_motivo: null, p_enviado_em: visto })
    expect(r.error?.message).toContain('CREF_MUDOU')
    expect((await status()).cref_status).toBe('em_analise')
    // Com o envio atual, vale; decidir de novo (já decidido) com o mesmo carimbo é recusado.
    const atual = await envio()
    expect((await admin.cliente.rpc('decidir_cref', { p_personal: p.id, p_aprovado: true, p_motivo: null, p_enviado_em: atual })).error).toBeNull()
    expect((await admin.cliente.rpc('decidir_cref', { p_personal: p.id, p_aprovado: false, p_motivo: 'x', p_enviado_em: atual })).error?.message).toContain('CREF_MUDOU')
    // Reenviar para deixar em análise para os testes seguintes.
    expect((await p.cliente.rpc('enviar_cref', { p_numero: '123456-G', p_uf: 'SP', p_foto_path: f })).error).toBeNull()
  })

  it('a foto é privada: dono e admin leem; anônimo e outro personal não', async () => {
    const caminho = `${p.id}/carteira.webp`
    const up = await p.cliente.storage.from('cref').upload(caminho, PNG, { contentType: 'image/png' })
    expect(up.error).toBeNull()
    expect((await p.cliente.storage.from('cref').download(caminho)).error).toBeNull()
    expect((await admin.cliente.storage.from('cref').createSignedUrl(caminho, 60)).error).toBeNull()
    expect((await outro.cliente.storage.from('cref').download(caminho)).error).not.toBeNull()
    expect((await clienteAnonimo().storage.from('cref').download(caminho)).error).not.toBeNull()
    // Gravar na pasta de outro é barrado.
    const x = await outro.cliente.storage.from('cref').upload(`${p.id}/falso.webp`, PNG, { contentType: 'image/png' })
    expect(x.error).not.toBeNull()
    // Bucket não é público.
    const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/cref/${caminho}`
    expect((await fetch(url)).ok).toBe(false)
  })

  it('a foto é imutável para o dono: sobrescrever e apagar são barrados; foto nova + reenvio funciona', async () => {
    const caminho = `${p.id}/carteira.webp`
    const outroPng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0])
    const sobre = await p.cliente.storage.from('cref').upload(caminho, outroPng, { contentType: 'image/png', upsert: true })
    expect(sobre.error).not.toBeNull()
    const atualiza = await p.cliente.storage.from('cref').update(caminho, outroPng, { contentType: 'image/png' })
    expect(atualiza.error).not.toBeNull()
    await p.cliente.storage.from('cref').remove([caminho]) // sem policy de delete: não apaga nada
    const lido = await p.cliente.storage.from('cref').download(caminho)
    expect(lido.error).toBeNull()
    expect((await lido.data!.arrayBuffer()).byteLength).toBe(PNG.length)

    const nova = `${p.id}/${crypto.randomUUID()}.webp`
    expect((await p.cliente.storage.from('cref').upload(nova, outroPng, { contentType: 'image/png' })).error).toBeNull()
    expect((await p.cliente.rpc('enviar_cref', { p_numero: '123456-G', p_uf: 'SP', p_foto_path: nova })).error).toBeNull()
    expect((await status()).cref_status).toBe('em_analise')
    await clienteServico().storage.from('cref').remove([nova])
  })
})
