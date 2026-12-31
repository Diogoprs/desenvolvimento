/** Reduz pelo maior lado, mantendo a proporção. Nunca aumenta e nunca devolve lado zero. */
export function dimensoesReduzidas(
  largura: number,
  altura: number,
  ladoMax: number,
): { largura: number; altura: number } {
  const maior = Math.max(largura, altura)
  if (maior <= ladoMax) return { largura, altura }
  const fator = ladoMax / maior
  return {
    largura: Math.max(1, Math.round(largura * fator)),
    altura: Math.max(1, Math.round(altura * fator)),
  }
}

/**
 * Reduz a imagem no navegador e devolve um WebP (qualidade 0,85; JPEG se o navegador não gerar WebP), respeitando a orientação do EXIF.
 * Lança Error('NAO_E_IMAGEM') se o arquivo não for uma imagem que o navegador consegue abrir.
 */
export async function reduzirImagem(arquivo: File, ladoMax = 1600): Promise<Blob> {
  if (!arquivo.type.startsWith('image/')) throw new Error('NAO_E_IMAGEM')

  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(arquivo, { imageOrientation: 'from-image' })
  } catch {
    throw new Error('NAO_E_IMAGEM')
  }

  try {
    const { largura, altura } = dimensoesReduzidas(bitmap.width, bitmap.height, ladoMax)
    const canvas = document.createElement('canvas')
    canvas.width = largura
    canvas.height = altura
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('NAO_E_IMAGEM')
    ctx.drawImage(bitmap, 0, 0, largura, altura)
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('NAO_E_IMAGEM'))),
        'image/webp',
        0.85,
      )
    })
  } finally {
    bitmap.close()
  }
}
