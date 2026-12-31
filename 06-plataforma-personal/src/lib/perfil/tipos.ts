export type Atendimento = 'presencial' | 'online' | 'academia'
export type StatusCref = 'nao_enviado' | 'em_analise' | 'verificado' | 'recusado'
export type SituacaoCadastro = 'ativo' | 'em_analise' | 'desativado' | 'encerrado'

/** Espelha as colunas de personais, mais o nome (que vem de contas). */
export type PerfilPersonal = {
  id: string
  nome: string | null
  slug: string | null
  whatsapp: string | null
  instagram: string | null
  cep: string | null
  uf: string | null
  cidade: string | null
  bairro: string | null
  lat: number | null
  lng: number | null
  foto_url: string | null
  especialidades: string[]
  sobre: string | null
  como_treino: string | null
  atendimento: Atendimento[]
  regiao: string | null
  preco_aula: number | null
  preco_a_partir: boolean
  duracao_padrao_min: number
  cancelamento_horas: number
  cref_numero: string | null
  cref_uf: string | null
  cref_status: StatusCref
  cref_motivo: string | null
  /** Se a foto da carteira do CREF já foi enviada (o caminho do arquivo não sai do servidor). */
  cref_com_foto: boolean
  publicado: boolean
  despublicado_admin: boolean
  situacao_cadastro: SituacaoCadastro
  situacao_motivo: string | null
  /** Quando o próprio personal tirou a página do ar (null = nunca tirou ou já publicou de novo). */
  despublicado_em: string | null
}

export function perfilVazio(id: string): PerfilPersonal {
  return {
    id, nome: null, slug: null, whatsapp: null, instagram: null, cep: null, uf: null, cidade: null,
    bairro: null, lat: null, lng: null, foto_url: null, especialidades: [], sobre: null,
    como_treino: null, atendimento: [], regiao: null, preco_aula: null, preco_a_partir: false,
    duracao_padrao_min: 60, cancelamento_horas: 12, cref_numero: null, cref_uf: null,
    cref_status: 'nao_enviado', cref_motivo: null, cref_com_foto: false, publicado: false,
    despublicado_admin: false, situacao_cadastro: 'ativo', situacao_motivo: null, despublicado_em: null,
  }
}

/**
 * Colunas lidas de personais (sem CPF). O caminho da foto do CREF é lido só para virar
 * cref_com_foto em carregarPerfil: o caminho em si nunca vai para a tela.
 */
export const COLUNAS_PERFIL =
  'id, slug, whatsapp, instagram, cep, uf, cidade, bairro, lat, lng, foto_url, especialidades, sobre, como_treino, atendimento, regiao, preco_aula, preco_a_partir, duracao_padrao_min, cancelamento_horas, cref_numero, cref_uf, cref_status, cref_motivo, cref_foto_path, publicado, despublicado_admin, situacao_cadastro, situacao_motivo, despublicado_em'
