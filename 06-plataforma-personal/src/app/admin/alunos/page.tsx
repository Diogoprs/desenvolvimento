import Link from "next/link";
import { Suspense } from "react";
import { classeBotao, classeCampo, Erro } from "@/components/ui";
import { lerFiltrosAlunos, paraQuery, POR_PAGINA, SITUACOES_ALUNO } from "@/lib/admin/filtros";
import { dataSP, dma } from "@/lib/admin/rotulos";
import { exigirAdmin } from "@/lib/auth";
import { mensagemDeErro } from "@/lib/erros";
import { criarClienteServidor } from "@/lib/supabase/server";
import Paginacao, { LinkCsv } from "../paginacao";

export const metadata = { title: "Alunos | Administração" };

type Busca = Promise<Record<string, string | string[] | undefined>>;
type Aluno = {
  id: string; nome: string; personal_id: string; personal_nome: string; personal_slug: string | null;
  arquivado: boolean; criado_em: string; outros_personais: string[] | null; total: number;
};

async function Conteudo({ busca }: { busca: Busca }) {
  await exigirAdmin();
  const filtros = lerFiltrosAlunos(await busca);
  const supabase = await criarClienteServidor();
  const [{ data, error }, { data: opcoes }] = await Promise.all([
    supabase.rpc("admin_alunos", {
      p_busca: filtros.q || null, p_personal: filtros.personal || null, p_situacao: filtros.situacao || null,
      p_pagina: filtros.pagina, p_por_pagina: POR_PAGINA,
    }),
    supabase.rpc("admin_personais_opcoes"),
  ]);
  if (error) return <Erro texto={mensagemDeErro(error)} />;
  const alunos = (data ?? []) as Aluno[];
  const total = alunos.length > 0 ? Number(alunos[0].total) : 0;
  const personais = (opcoes ?? []) as { id: string; nome: string; alunos: number }[];
  const { pagina, ...semPagina } = filtros;
  const personalFiltrado = personais.find((p) => p.id === filtros.personal);
  return (
    <>
      <form method="get" role="search" className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0 sm:col-span-2">
          <label htmlFor="q" className="block font-medium">Buscar aluno por nome</label>
          <input id="q" name="q" type="search" defaultValue={filtros.q} maxLength={80} className={classeCampo} />
        </div>
        <div>
          <label htmlFor="personal" className="block font-medium">Personal</label>
          <select id="personal" name="personal" defaultValue={filtros.personal} className={classeCampo}>
            <option value="">Todos</option>
            {personais.map((p) => <option key={p.id} value={p.id}>{p.nome} ({p.alunos})</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="situacao" className="block font-medium">Situação do aluno</label>
          <select id="situacao" name="situacao" defaultValue={filtros.situacao} className={classeCampo}>
            <option value="">Todas</option>
            {SITUACOES_ALUNO.map((s) => <option key={s.valor} value={s.valor}>{s.rotulo}</option>)}
          </select>
        </div>
        <div className="sm:col-span-2">
          <button type="submit" className={`${classeBotao} w-full sm:w-auto`}>Buscar</button>
        </div>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-zinc-600" aria-live="polite" data-testid="total-alunos">
          {total === 1 ? "1 aluno" : `${total} alunos`}
          {personalFiltrado ? ` de ${personalFiltrado.nome}` : ""}
        </p>
        <LinkCsv href={`/admin/alunos/exportar${paraQuery(semPagina)}`} />
      </div>
      {alunos.length === 0 ? (
        <p>Nenhum aluno encontrado.</p>
      ) : (
        <ul className="space-y-3">
          {alunos.map((a) => (
            <li key={a.id} data-testid="item-aluno" className="space-y-1 rounded-xl border border-zinc-300 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold break-words">{a.nome}</h2>
                <span className={`rounded-full px-3 py-0.5 text-sm font-medium ${a.arquivado ? "bg-zinc-200 text-zinc-800" : "bg-emerald-100 text-emerald-950"}`}>
                  {a.arquivado ? "Arquivado" : "Ativo"}
                </span>
              </div>
              <p className="text-sm">
                Aluno de{" "}
                <Link href={`/admin/personais/${a.personal_id}`} className="font-medium underline underline-offset-2">{a.personal_nome}</Link>
                {a.outros_personais && a.outros_personais.length > 0 && <> · também aluno de {a.outros_personais.join(", ")}</>}
              </p>
              <p className="text-sm text-zinc-600">Cadastrado em {dma(dataSP(a.criado_em))}</p>
            </li>
          ))}
        </ul>
      )}
      <Paginacao base="/admin/alunos" filtros={semPagina} pagina={pagina} total={total} />
    </>
  );
}

export default function PaginaAdminAlunos(props: { searchParams: Busca }) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <div className="space-y-1">
        <h1 className="text-3xl font-bold">Alunos</h1>
        <p className="text-zinc-600">Todos os alunos cadastrados pelos personais. Estes dados são só para a administração.</p>
      </div>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo busca={props.searchParams} />
      </Suspense>
    </main>
  );
}
