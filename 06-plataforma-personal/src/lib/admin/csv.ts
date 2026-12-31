// Planilhas (CSV) do painel gerencial. UTF-8 com BOM e ";" (o Excel em português abre certo),
// linhas com CRLF e fórmulas neutralizadas. O CPF do personal só entra mascarado; aluno não tem CPF.
import { rotuloCref } from "@/lib/validacao/cref";
import { ROTULO_CREF, ROTULO_SITUACAO, dataSP, dma, noAr, rotuloFaixa } from "./rotulos";

export type Celula = string | number | boolean | null | undefined;

const SEP = ";";

export function celulaCsv(v: Celula): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "Sim" : "Não";
  let t = String(v);
  // Uma célula que começa com = + - @ (ou tab/CR) vira fórmula no Excel: prefixa com apóstrofo.
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[";\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

export function gerarCsv(cabecalho: string[], linhas: Celula[][]): string {
  const todas = [cabecalho, ...linhas].map((l) => l.map(celulaCsv).join(SEP));
  return `﻿${todas.join("\r\n")}\r\n`;
}

export function nomeArquivoCsv(tipo: "personais" | "alunos", hojeISO: string): string {
  return `${tipo}-${hojeISO}.csv`;
}

export type LinhaPersonalCsv = {
  nome: string; cpf_mascarado: string; slug: string | null; cidade: string | null; uf: string | null;
  cref_status: string; cref_numero: string | null; cref_uf: string | null;
  plano_em_vigor: string; faixa_plano: string; valido_ate: string | null;
  publicado: boolean; despublicado_admin: boolean; situacao_cadastro: string; criado_em: string;
};

export type LinhaAlunoCsv = {
  nome: string; personal_nome: string; personal_slug: string | null; arquivado: boolean;
  criado_em: string; outros_personais: string[] | null;
};

const dmaOuVazio = (iso: string | null) => (iso ? dma(iso) : "");

export function linhasCsvPersonais(rows: LinhaPersonalCsv[], nomePlano: (id: string) => string) {
  const cabecalho = [
    "Nome", "CPF (mascarado)", "Link", "Cidade", "UF", "Situação", "No ar", "CREF", "Número do CREF",
    "Plano", "Válido até", "Cadastrado em",
  ];
  const linhas: Celula[][] = rows.map((r) => [
    r.nome,
    r.cpf_mascarado,
    r.slug ? `/${r.slug}` : "",
    r.cidade,
    r.uf,
    ROTULO_SITUACAO[r.situacao_cadastro] ?? r.situacao_cadastro,
    noAr(r),
    ROTULO_CREF[r.cref_status] ?? r.cref_status,
    r.cref_numero ? rotuloCref(r.cref_numero, r.cref_uf) : "",
    rotuloFaixa(r.faixa_plano, nomePlano),
    dmaOuVazio(r.valido_ate),
    dma(dataSP(r.criado_em)),
  ]);
  return { cabecalho, linhas };
}

export function linhasCsvAlunos(rows: LinhaAlunoCsv[]) {
  const cabecalho = ["Aluno", "Personal", "Link do personal", "Situação", "Também aluno de", "Cadastrado em"];
  const linhas: Celula[][] = rows.map((r) => [
    r.nome,
    r.personal_nome,
    r.personal_slug ? `/${r.personal_slug}` : "",
    r.arquivado ? "Arquivado" : "Ativo",
    (r.outros_personais ?? []).join(", "),
    dma(dataSP(r.criado_em)),
  ]);
  return { cabecalho, linhas };
}
