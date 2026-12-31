import Link from "next/link";
import { Suspense } from "react";
import BloqueioAgenda from "@/components/BloqueioAgenda";
import { exigirConta } from "@/lib/auth";
import { bloqueioAgenda } from "@/lib/perfil/bloqueio";
import { horariosLivres, type Regra } from "@/lib/agenda/horarios-livres";
import {
  dataLocal, dataValida, diaSemanaDeData, hojeISO, inicioDaSemana, inicioDoDia, lerPeriodo, nomeDiaCurto,
  paraHoraLocal, rotuloData, somarDias,
} from "@/lib/agenda/tempo";
import { criarClienteServidor } from "@/lib/supabase/server";
import { carregarCancelamentos, carregarLimite } from "@/lib/limites";
import AvisoLimite from "@/components/AvisoLimite";
import ContadorCancelamentos from "@/components/ContadorCancelamentos";
import ContadorLimite from "@/components/ContadorLimite";
import { classeBotaoSecundario } from "@/components/ui";
import AulaCartao, { type AulaDaAgenda } from "./aula-cartao";

export const metadata = { title: "Agenda | Treinador e Treinados" };

type Params = { data?: string; visao?: string; dur?: string };
const DURACOES_BASE = [30, 45, 60, 90];

function href(p: { data: string; visao: string; dur: number }) {
  return `/painel/agenda?data=${p.data}&visao=${p.visao}&dur=${p.dur}`;
}

async function Conteudo({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const { id } = await exigirConta();
  const hoje = hojeISO();
  const data = dataValida(params.data) ? params.data : hoje;
  const visao = params.visao === "semana" ? "semana" : "dia";

  const primeiro = visao === "semana" ? inicioDaSemana(data) : data;
  const ultimo = visao === "semana" ? somarDias(primeiro, 6) : data;
  const de = inicioDoDia(primeiro);
  const ate = inicioDoDia(somarDias(ultimo, 1));

  const supabase = await criarClienteServidor();
  // Em análise ou desativado, a Agenda fica bloqueada até o administrador aprovar.
  const bloqueio = await bloqueioAgenda(supabase, id);
  if (bloqueio) return <BloqueioAgenda {...bloqueio} />;
  const { data: perfil } = await supabase.from("personais").select("duracao_padrao_min").eq("id", id).single();
  const padrao = perfil?.duracao_padrao_min ?? 60;
  const duracoes = [...new Set([...DURACOES_BASE, padrao])].sort((x, y) => x - y);
  const durNum = Number(params.dur);
  const dur = duracoes.includes(durNum) ? durNum : padrao;
  // As séries só têm aulas geradas até um horizonte: gera até o fim do que está na tela.
  if (ultimo >= hoje) await supabase.rpc("estender_series", { p_ate: ultimo });

  const faixa = `[${de.toISOString()},${ate.toISOString()})`;
  const [aulasR, regrasR, bloqR, alteracoes, cancelamentos] = await Promise.all([
    supabase.from("aulas")
      .select("id, serie_id, periodo, status, vagas, local, obs, tipos_treino(nome), series_aula(dias_semana), aula_alunos(alunos(nome))")
      .eq("personal_id", id).overlaps("periodo", faixa),
    supabase.from("horarios_atendimento").select("dia_semana, inicio, fim").eq("personal_id", id),
    supabase.from("bloqueios").select("periodo").eq("personal_id", id).overlaps("periodo", faixa),
    carregarLimite(supabase, "alteracoes"),
    carregarCancelamentos(supabase),
  ]);
  if (aulasR.error || regrasR.error || bloqR.error) {
    return <p role="alert" className="text-red-700">Não conseguimos carregar sua agenda agora. Atualize a página e tente de novo.</p>;
  }

  const aulas = (aulasR.data ?? []).map((a) => {
    const p = lerPeriodo(a.periodo as string);
    const tipo = a.tipos_treino as unknown as { nome: string } | null;
    const serie = a.series_aula as unknown as { dias_semana: number[] } | null;
    const al = (a.aula_alunos ?? []) as unknown as { alunos: { nome: string } | null }[];
    const item: AulaDaAgenda & { inicio: Date; fim: Date } = {
      id: a.id, serieId: a.serie_id, diasSerie: serie?.dias_semana ?? [], status: a.status, inicio: p.inicio, fim: p.fim,
      data: dataLocal(p.inicio), hora: paraHoraLocal(p.inicio), horaFim: paraHoraLocal(p.fim),
      duracaoMin: Math.round((p.fim.getTime() - p.inicio.getTime()) / 60000),
      alunos: al.map((x) => x.alunos?.nome ?? "").filter(Boolean).sort(),
      tipo: tipo?.nome ?? "", local: a.local ?? "", vagas: a.vagas, obs: a.obs ?? "",
    };
    return item;
  }).sort((x, y) => x.inicio.getTime() - y.inicio.getTime());
  const bloqueios = (bloqR.data ?? []).map((b) => lerPeriodo(b.periodo as string));
  const regras = regrasR.data ?? [];
  const semRegras = regras.length === 0;
  const regrasTela = regras.map((r) => ({ dia_semana: r.dia_semana, inicio: r.inicio.slice(0, 5), fim: r.fim.slice(0, 5) }));

  const nav = (n: number) => href({ data: somarDias(data, n), visao, dur });
  const passo = visao === "semana" ? 7 : 1;
  const dias = visao === "semana" ? Array.from({ length: 7 }, (_, i) => somarDias(primeiro, i)) : [data];

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <ContadorLimite item="alteracoes" usado={alteracoes.usado} limite={alteracoes.limite} />
        <ContadorCancelamentos usados={cancelamentos.usados} livres={cancelamentos.livres} />
        <AvisoLimite item="alteracoes" usado={alteracoes.usado} limite={alteracoes.limite} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Link href={href({ data, visao: "dia", dur })} aria-current={visao === "dia" ? "page" : undefined}
          className={`${classeBotaoSecundario} ${visao === "dia" ? "!bg-zinc-900 !text-white" : ""}`}>Dia</Link>
        <Link href={href({ data, visao: "semana", dur })} aria-current={visao === "semana" ? "page" : undefined}
          className={`${classeBotaoSecundario} ${visao === "semana" ? "!bg-zinc-900 !text-white" : ""}`}>Semana</Link>
        <Link href={href({ data: hoje, visao, dur })} className={classeBotaoSecundario}>Hoje</Link>
      </div>

      <div className="flex items-center justify-between gap-2">
        <Link href={nav(-1)} aria-label="Dia anterior" className={`${classeBotaoSecundario} ${visao === "semana" ? "md:hidden" : ""}`}>&larr;</Link>
        {visao === "semana" && <Link href={nav(-7)} aria-label="Semana anterior" className={`${classeBotaoSecundario} hidden md:inline-block`}>&larr;</Link>}
        <h2 className="flex-1 text-center text-lg font-semibold capitalize" data-testid="titulo-visao">
          {visao === "dia" ? rotuloData(data) : `${primeiro.split("-").reverse().slice(0, 2).join("/")} a ${ultimo.split("-").reverse().slice(0, 2).join("/")}`}
        </h2>
        <Link href={nav(1)} aria-label="Próximo dia" className={`${classeBotaoSecundario} ${visao === "semana" ? "md:hidden" : ""}`}>&rarr;</Link>
        {visao === "semana" && <Link href={nav(7)} aria-label="Próxima semana" className={`${classeBotaoSecundario} hidden md:inline-block`}>&rarr;</Link>}
      </div>
      {passo === 7 && <p className="text-sm text-zinc-600 md:hidden">No celular, a semana aparece um dia por vez. Use as setas.</p>}

      {visao === "dia" ? (
        <DiaVisao
          data={data} aulas={aulas} dur={dur} semRegras={semRegras} duracoes={duracoes} regras={regrasTela}
          livres={horariosLivres({
            dataISO: data, regras, bloqueios, aulas, duracaoMin: dur,
          }).map((l) => paraHoraLocal(l.inicio))}
          hrefDur={(d) => href({ data, visao, dur: d })}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-7">
          {dias.map((dia) => {
            const doDia = aulas.filter((a) => a.data === dia);
            return (
              <section key={dia} aria-label={rotuloData(dia)}
                className={`space-y-2 ${dia === data ? "" : "hidden md:block"}`}>
                <h3 className="text-sm font-semibold capitalize">
                  <Link href={href({ data: dia, visao: "dia", dur })} className="underline">
                    {nomeDiaCurto(diaSemanaDeData(dia))} {dia.slice(8)}/{dia.slice(5, 7)}
                  </Link>
                </h3>
                {doDia.map((a) => <AulaCartao key={a.id} aula={a} regras={regrasTela} />)}
                {doDia.length === 0 && <p className="text-sm text-zinc-600">Sem aulas.</p>}
                <Link href={`/painel/agenda/marcar?data=${dia}`} className="inline-block text-sm underline">+ Marcar aula</Link>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function DiaVisao({ data, aulas, livres, dur, semRegras, hrefDur, duracoes, regras }: {
  data: string; aulas: AulaDaAgenda[]; livres: string[]; dur: number; semRegras: boolean; hrefDur: (d: number) => string;
  duracoes: number[]; regras: Regra[];
}) {
  const doDia = aulas.filter((a) => a.data === data);
  return (
    <div className="space-y-6">
      <section className="space-y-2" aria-label="Aulas do dia">
        <h3 className="text-lg font-semibold">Aulas</h3>
        {doDia.length === 0 ? <p className="text-zinc-600">Nenhuma aula neste dia.</p> : doDia.map((a) => <AulaCartao key={a.id} aula={a} regras={regras} />)}
      </section>
      <section className="space-y-2" aria-label="Horários livres">
        <h3 className="text-lg font-semibold">Horários livres</h3>
        <p className="text-sm text-zinc-600">
          Para aulas de{" "}
          {duracoes.map((d) => (
            <Link key={d} href={hrefDur(d)} aria-current={d === dur ? "true" : undefined}
              className={`mr-2 inline-block underline ${d === dur ? "font-bold" : ""}`}>{d} min</Link>
          ))}
        </p>
        {semRegras ? (
          <p className="text-zinc-600">Você ainda não definiu seus horários de atendimento. <Link href="/painel/agenda/horarios" className="underline">Definir agora</Link></p>
        ) : livres.length === 0 ? (
          <p className="text-zinc-600">Sem horários livres neste dia.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {livres.map((l) => (
              <li key={l}>
                <Link href={`/painel/agenda/marcar?data=${data}&hora=${l}&dur=${dur}`} data-testid="livre"
                  className="inline-flex min-h-11 items-center rounded-lg border border-emerald-700 bg-emerald-50 px-4 font-medium text-emerald-900 hover:bg-emerald-100">
                  {l}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function PaginaAgenda(props: { searchParams: Promise<Params> }) {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <div>
        <Link href="/painel" className="text-sm underline">Voltar ao painel</Link>
        <h1 className="mt-2 text-3xl font-bold">Agenda</h1>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href="/painel/agenda/marcar" className={`${classeBotaoSecundario} inline-block`}>Marcar aula</Link>
          <Link href="/painel/agenda/horarios" className={`${classeBotaoSecundario} inline-block`}>Horários de atendimento</Link>
        </div>
      </div>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
