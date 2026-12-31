import { Suspense } from "react";
import { classeBotao, classeCampo, Erro } from "@/components/ui";
import { lerFiltrosPersonais, paraQuery, POR_PAGINA, SITUACOES_CADASTRO } from "@/lib/admin/filtros";
import { noAr, rotuloFaixa } from "@/lib/admin/rotulos";
import { exigirAdmin } from "@/lib/auth";
import { rolarPlanosAgendados } from "@/lib/planos/rolar";
import { mensagemDeErro } from "@/lib/erros";
import type { SituacaoCadastro } from "@/lib/perfil/tipos";
import { criarClienteServidor } from "@/lib/supabase/server";
import Paginacao, { LinkCsv } from "../paginacao";
import ListaPersonais, { type LinhaPersonal } from "./lista-personais";

export const metadata = { title: "Personais | Administração" };

type Busca = Promise<Record<string, string | string[] | undefined>>;

// Data e hora do pedido de análise no fuso de São Paulo.
const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  });

async function Conteudo({ busca }: { busca: Busca }) {
  await exigirAdmin();
  await rolarPlanosAgendados(); // troca de plano já paga que venceu (0045), antes de listar
  const filtros = lerFiltrosPersonais(await busca);
  const supabase = await criarClienteServidor();
  const [{ data, error }, { data: planos }] = await Promise.all([
    supabase.rpc("admin_personais_lista", {
      p_busca: filtros.q || null, p_situacao: filtros.situacao || null, p_plano: filtros.plano || null,
      p_cidade: filtros.cidade || null, p_pagina: filtros.pagina, p_por_pagina: POR_PAGINA,
    }),
    supabase.from("planos").select("id, nome, ordem").order("ordem"),
  ]);
  if (error) return <Erro texto={mensagemDeErro(error)} />;
  const nomes = new Map((planos ?? []).map((p) => [p.id as string, p.nome as string]));
  const nomePlano = (id: string) => nomes.get(id) ?? id;
  const rows = (data ?? []) as Record<string, unknown>[];
  const total = rows.length > 0 ? Number(rows[0].total) : 0;
  const linhas: LinhaPersonal[] = rows.map((l) => ({
    id: l.id as string,
    nome: l.nome as string,
    cpf: l.cpf_mascarado as string,
    slug: (l.slug as string | null) ?? null,
    cidade: (l.cidade as string | null) ?? null,
    crefStatus: l.cref_status as string,
    crefNumero: (l.cref_numero as string | null) ?? null,
    crefUf: (l.cref_uf as string | null) ?? null,
    plano: rotuloFaixa(l.faixa_plano as string, nomePlano),
    validoAte: (l.valido_ate as string | null) ?? null,
    noAr: noAr(l as { publicado: boolean; situacao_cadastro: string; despublicado_admin: boolean }),
    situacao: l.situacao_cadastro as SituacaoCadastro,
    motivo: (l.situacao_motivo as string | null) ?? null,
    pedidoEm: l.analise_pedida_em ? quando(l.analise_pedida_em as string) : null,
    faltando: (l.faltando as string[] | null) ?? [],
  }));
  const { pagina, ...semPagina } = filtros;
  const opcoesPlano = [{ valor: "mes_gratis", rotulo: "Mês grátis" }, ...(planos ?? []).map((p) => ({ valor: p.id as string, rotulo: p.nome as string }))];
  return (
    <>
      <form method="get" role="search" className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0 sm:col-span-2">
          <label htmlFor="q" className="block font-medium">Buscar por nome ou link</label>
          <input id="q" name="q" type="search" defaultValue={filtros.q} maxLength={80} className={classeCampo} />
        </div>
        <div>
          <label htmlFor="situacao" className="block font-medium">Situação do cadastro</label>
          <select id="situacao" name="situacao" defaultValue={filtros.situacao} className={classeCampo}>
            <option value="">Todas</option>
            {SITUACOES_CADASTRO.map((f) => <option key={f.valor} value={f.valor}>{f.rotulo}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="plano" className="block font-medium">Plano</label>
          <select id="plano" name="plano" defaultValue={filtros.plano} className={classeCampo}>
            <option value="">Todos</option>
            {opcoesPlano.map((f) => <option key={f.valor} value={f.valor}>{f.rotulo}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="cidade" className="block font-medium">Cidade</label>
          <input id="cidade" name="cidade" type="search" defaultValue={filtros.cidade} maxLength={80} className={classeCampo} />
        </div>
        <div className="flex items-end">
          <button type="submit" className={`${classeBotao} w-full sm:w-auto`}>Buscar</button>
        </div>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-zinc-600" aria-live="polite" data-testid="total-personais">
          {total === 1 ? "1 personal" : `${total} personais`}
          {filtros.situacao ? ` · ${SITUACOES_CADASTRO.find((f) => f.valor === filtros.situacao)?.rotulo.toLowerCase()}` : ""}
          {filtros.plano ? ` · ${rotuloFaixa(filtros.plano, nomePlano)}` : ""}
        </p>
        <LinkCsv href={`/admin/personais/exportar${paraQuery(semPagina)}`} />
      </div>
      <ListaPersonais linhas={linhas} />
      <Paginacao base="/admin/personais" filtros={semPagina} pagina={pagina} total={total} />
    </>
  );
}

export default function PaginaAdminPersonais(props: { searchParams: Busca }) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <div className="space-y-1">
        <h1 className="text-3xl font-bold">Personais</h1>
        <p className="text-zinc-600">Os cadastros em análise aparecem primeiro, do pedido mais antigo para o mais novo. Abra a ficha para ver tudo de um personal.</p>
      </div>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo busca={props.searchParams} />
      </Suspense>
    </main>
  );
}
