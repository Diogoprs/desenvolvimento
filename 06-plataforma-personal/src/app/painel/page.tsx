import Link from "next/link";
import { Suspense } from "react";
import AvisoRegularizarServidor from "@/components/AvisoRegularizarServidor";
import ContadorLimite from "@/components/ContadorLimite";
import { classeBotao, classeBotaoSecundario } from "@/components/ui";
import { hojeISO, inicioDoDia, lerPeriodo, paraHoraLocal, rotuloData, somarDias } from "@/lib/agenda/tempo";
import { exigirConta } from "@/lib/auth";
import { carregarPerfil } from "@/lib/perfil/carregar";
import { faltandoParaPublicar, percentualCompleto } from "@/lib/perfil/completo";
import { desativado, paginaNoAr } from "@/lib/perfil/situacao";
import SituacaoCadastro from "@/components/perfil/situacao-cadastro";
import { criarClienteServidor } from "@/lib/supabase/server";

export const metadata = { title: "Painel | Treinador e Treinados" };

const cartao = "space-y-3 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5";

type Aula = { id: string; hora: string; horaFim: string; alunos: string[]; local: string; tipo: string; status: string };

async function Conteudo() {
  const { id } = await exigirConta();
  const supabase = await criarClienteServidor();
  const hoje = hojeISO();
  // As séries só têm aulas geradas até um horizonte: garante as de hoje.
  await supabase.rpc("estender_series", { p_ate: hoje });

  const faixa = `[${inicioDoDia(hoje).toISOString()},${inicioDoDia(somarDias(hoje, 1)).toISOString()})`;
  const [perfilR, contaR, aulasR, limitesR, mesLivreR] = await Promise.all([
    carregarPerfil(supabase, id),
    supabase.from("contas").select("nome").eq("id", id).maybeSingle(),
    supabase
      .from("aulas")
      .select("id, periodo, status, local, tipos_treino(nome), aula_alunos(alunos(nome))")
      .eq("personal_id", id)
      .neq("status", "cancelada")
      .overlaps("periodo", faixa),
    supabase.rpc("meus_limites"),
    // Plano do mês livre (nome e limite vêm da tabela planos, não do texto).
    supabase.from("planos").select("nome, limite").eq("id", "plano3").maybeSingle(),
  ]);

  const nome = ((contaR.data?.nome as string | undefined) ?? "").trim().split(/\s+/)[0] ?? "";
  const aulas: Aula[] = (aulasR.data ?? [])
    .map((a) => {
      const p = lerPeriodo(a.periodo as string);
      const al = (a.aula_alunos ?? []) as unknown as { alunos: { nome: string } | null }[];
      const tipo = a.tipos_treino as unknown as { nome: string } | null;
      return {
        id: a.id as string,
        inicio: p.inicio.getTime(),
        hora: paraHoraLocal(p.inicio),
        horaFim: paraHoraLocal(p.fim),
        alunos: al.map((x) => x.alunos?.nome ?? "").filter(Boolean).sort(),
        local: (a.local as string | null) ?? "",
        tipo: tipo?.nome ?? "",
        status: a.status as string,
      };
    })
    .sort((x, y) => x.inicio - y.inicio);
  const limites = (limitesR.data ?? []) as { item: string; usado: number; limite: number }[];
  const mesLivre = mesLivreR.data as { nome: string; limite: number } | null;

  const perfil = perfilR?.perfil ?? null;
  const pct = perfil ? percentualCompleto(perfil, perfilR!.qtdTipos) : 0;
  const falta = perfil ? faltandoParaPublicar(perfil, perfilR!.qtdTipos) : [];
  const noAr = perfil ? paginaNoAr(perfil) : false;
  // O convite para publicar só aparece para quem depende só de si (nem em análise, nem desativado).
  const convidarPublicar = !!perfil && !noAr && perfil.situacao_cadastro !== "em_analise" && !desativado(perfil);

  return (
    <div className="space-y-5">
      {nome && <p className="text-lg text-zinc-600">Olá, {nome}.</p>}

      {convidarPublicar && perfil && (
        <section aria-labelledby="t-publique" className="space-y-3 rounded-2xl bg-zinc-900 p-4 text-white sm:p-5">
          <h2 id="t-publique" className="text-xl font-semibold">Publique seu perfil</h2>
          <p className="text-zinc-200">
            {perfil.slug
              ? "Seu perfil ainda não está publicado. Complete o que falta e clique em Publicar para os alunos encontrarem você."
              : "Monte seu perfil para os alunos encontrarem você. São só 3 passos rápidos."}
          </p>
          <Link
            href={perfil.slug ? "/painel/perfil" : "/painel/boas-vindas"}
            className="inline-flex min-h-11 items-center rounded-lg bg-white px-6 py-3 font-medium text-zinc-900 hover:bg-zinc-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {perfil.slug ? "Ver meu perfil" : "Começar agora"}
          </Link>
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <section aria-labelledby="t-hoje" className={cartao}>
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="t-hoje" className="text-xl font-semibold">Aulas de hoje</h2>
            <span className="text-sm text-zinc-600 capitalize">{rotuloData(hoje)}</span>
          </div>
          {aulasR.error ? (
            <p role="alert" className="text-red-700">Não conseguimos carregar as aulas agora. Atualize a página.</p>
          ) : aulas.length === 0 ? (
            <p className="text-zinc-600">Nenhuma aula hoje.</p>
          ) : (
            <ul className="divide-y divide-zinc-200">
              {aulas.map((a) => (
                <li key={a.id} data-testid="aula-hoje" className="flex gap-4 py-3 first:pt-0 last:pb-0">
                  <p className="w-14 shrink-0 text-lg font-semibold tabular-nums">{a.hora}</p>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium break-words">{a.alunos.length > 0 ? a.alunos.join(", ") : "Sem aluno"}</p>
                    <p className="text-sm text-zinc-600 break-words">
                      {[a.tipo, a.local || "Local não informado", `até ${a.horaFim}`].filter(Boolean).join(" · ")}
                    </p>
                    {a.status !== "marcada" && (
                      <p className="text-sm font-medium text-zinc-700">{a.status === "concluida" ? "Concluída" : "Faltou"}</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Link href="/painel/agenda" className="inline-block text-sm font-medium underline underline-offset-2">Abrir a agenda</Link>
        </section>

        {perfil && (
          <section aria-labelledby="t-perfil" className={cartao}>
            <h2 id="t-perfil" className="text-xl font-semibold">Perfil {pct}% completo</h2>
            <SituacaoCadastro dados={perfil} />
            <div
              role="progressbar"
              aria-labelledby="t-perfil"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              className="h-3 overflow-hidden rounded-full bg-zinc-200"
            >
              <div className="h-full rounded-full bg-emerald-600" style={{ width: `${pct}%` }} />
            </div>
            {falta.length > 0 ? (
              <p className="text-zinc-700">
                Próximo passo: <span className="font-medium">{falta[0]}</span>
                {falta.length > 1 && <span className="text-zinc-600"> (e mais {falta.length - 1})</span>}
              </p>
            ) : (
              <p className="text-zinc-700">{noAr
                  ? "Seu perfil está completo e no ar."
                  : desativado(perfil)
                    ? "Corrija o que foi pedido e envie para análise no seu perfil."
                    : perfil.situacao_cadastro === "em_analise"
                      ? "Seu perfil está completo. Sua página aparece depois que o administrador aprovar."
                      : "Tudo pronto para publicar."}</p>
            )}
            <Link href={perfil.slug ? "/painel/perfil" : "/painel/boas-vindas"} className={`${classeBotaoSecundario} inline-block`}>
              {falta.length > 0 ? "Completar perfil" : "Ver meu perfil"}
            </Link>
          </section>
        )}
      </div>

      <section aria-labelledby="t-limites" className={cartao} data-testid="quadro-limites">
        <h2 id="t-limites" className="text-xl font-semibold">Seus limites</h2>
        {limitesR.error ? (
          <p role="alert" data-testid="limites-erro" className="text-red-700">Não foi possível carregar seus limites agora.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {limites.map((l) => (
              <li
                key={l.item}
                className={`rounded-xl border px-3 py-2 ${l.usado >= l.limite ? "border-amber-700 bg-amber-50" : "border-zinc-200"}`}
              >
                <ContadorLimite item={l.item} usado={l.usado} limite={l.limite} />
              </li>
            ))}
          </ul>
        )}
        <p className="text-sm text-zinc-600">
          {mesLivre
            ? `O primeiro mês é livre, com os limites do ${mesLivre.nome} (até ${mesLivre.limite} de cada item). `
            : "O primeiro mês é livre. "}
          Depois vale o plano que você escolher. O que passar do limite fica oculto, mas nada é apagado: ao assinar
          um plano maior, tudo volta.
        </p>
        <Link href="/painel/plano" className={`${classeBotao} inline-block`}>Meu plano</Link>
      </section>
    </div>
  );
}

export default function Painel() {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 space-y-5 px-4 py-6 sm:px-6 sm:py-8">
      <h1 className="text-3xl font-bold">Painel</h1>
      <Suspense fallback={null}>
        <AvisoRegularizarServidor />
      </Suspense>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo />
      </Suspense>
    </main>
  );
}
