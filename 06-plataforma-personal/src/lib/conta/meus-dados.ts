// "Baixar meus dados" (LGPD art. 18, II e V; spec 6.13): monta o arquivo com os dados guardados do
// próprio personal. Sem senha (fica só no provedor de autenticação) e sem a foto da carteira do CREF
// (o arquivo diz só se ela foi enviada). As leituras são da sessão e sempre filtradas pelo id da conta.

export type Linha = Record<string, unknown>;

export type EntradaMeusDados = {
  agora: Date;
  email: string;
  conta: Linha | null;
  personal: Linha | null;
  fotos: Linha[];
  tiposTreino: Linha[];
  treinos: Linha[];
  academias: Linha[];
  alunos: Linha[];
  horarios: Linha[];
  bloqueios: Linha[];
  series: Linha[];
  aulas: Linha[];
  alteracoesAgenda: Linha[];
  assinatura: Linha | null;
  cobrancas: Linha[];
  aceites: Linha[];
  pedidos: Linha[];
  /** URL pública de uma foto do portfólio (bucket público). */
  urlFoto: (caminho: string) => string;
};

const CAMPOS_CREF = ["cref_numero", "cref_uf", "cref_status", "cref_motivo", "cref_enviado_em"] as const;

function sem(linha: Linha | null, campos: string[]): Linha | null {
  if (!linha) return null;
  const copia: Linha = { ...linha };
  for (const c of campos) delete copia[c];
  return copia;
}

export function montarMeusDados(e: EntradaMeusDados) {
  const p = e.personal;
  const perfil = sem(p, [...CAMPOS_CREF, "cref_foto_path", "situacao_antes_encerramento", "motivo_antes_encerramento"]);
  const cref = p
    ? { ...Object.fromEntries(CAMPOS_CREF.map((c) => [c, p[c] ?? null])), foto_da_carteira_enviada: !!p.cref_foto_path }
    : null;
  return {
    sobre: {
      gerado_em: e.agora.toISOString(),
      plataforma: "Treinador e Treinados",
      descricao:
        "Dados guardados da sua conta de personal. A senha não aparece (fica só no serviço de login) e a foto da carteira do CREF também não (aparece só se foi enviada). Os registros de acesso (data, hora e IP de cada entrada, guardados por 6 meses), o histórico do cadastro e os dados da verificação em duas etapas não entram neste arquivo: peça ao encarregado de dados (página de Privacidade) e enviamos.",
    },
    conta: e.conta ? { ...e.conta, email: e.email } : { email: e.email },
    perfil,
    cref,
    fotos: e.fotos.map((f) => ({ ...f, url: typeof f.storage_path === "string" ? e.urlFoto(f.storage_path) : null })),
    tipos_de_treino: e.tiposTreino,
    treinos: e.treinos,
    academias: e.academias,
    alunos: e.alunos,
    agenda: {
      horarios_de_atendimento: e.horarios,
      bloqueios: e.bloqueios,
      aulas_fixas: e.series,
      aulas: e.aulas,
      alteracoes: e.alteracoesAgenda,
    },
    assinatura: e.assinatura,
    cobrancas: e.cobrancas,
    aceites_dos_termos: e.aceites,
    pedidos_ao_encarregado: e.pedidos,
  };
}

/** Nome do arquivo: meus-dados-AAAA-MM-DD.json (dia em São Paulo). */
export function nomeArquivoMeusDados(agora: Date): string {
  return `meus-dados-${agora.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" })}.json`;
}
