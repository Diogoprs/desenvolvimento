import Link from "next/link";
import { Suspense } from "react";
import BloqueioAgenda from "@/components/BloqueioAgenda";
import { exigirConta } from "@/lib/auth";
import { bloqueioAgenda } from "@/lib/perfil/bloqueio";
import { dataValida, hojeISO } from "@/lib/agenda/tempo";
import { criarClienteServidor } from "@/lib/supabase/server";
import { ajustarDuracaoAvulsa, dataMaximaAulaAvulsa } from "@/lib/agenda/aula-avulsa";
import FormularioAula from "./formulario";

export const metadata = { title: "Marcar aula | Treinador e Treinados" };
type Params = { data?: string; hora?: string; dur?: string };

async function Conteudo({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const { id } = await exigirConta();
  const supabase = await criarClienteServidor();
  // Em análise ou desativado, a Agenda fica bloqueada até o administrador aprovar.
  const bloqueio = await bloqueioAgenda(supabase, id);
  if (bloqueio) return <BloqueioAgenda {...bloqueio} />;
  const [alunos, tipos, academias, regras, perfil] = await Promise.all([
    supabase.from("alunos_status").select("id, nome, arquivado, liberado").eq("personal_id", id).order("nome"),
    supabase.from("tipos_treino").select("id, nome, duracao_min").eq("personal_id", id).order("nome"),
    supabase.from("academias").select("id, nome").eq("personal_id", id).order("nome"),
    supabase.from("horarios_atendimento").select("dia_semana, inicio, fim").eq("personal_id", id),
    supabase.from("personais").select("duracao_padrao_min").eq("id", id).single(),
  ]);
  if (alunos.error || tipos.error || academias.error || regras.error) {
    return <p role="alert" className="text-red-700">Não conseguimos carregar os dados agora. Atualize a página e tente de novo.</p>;
  }
  const dur = Number(params.dur);
  return (
    <FormularioAula
      inicial={{
        data: dataValida(params.data) ? params.data : hojeISO(),
        hora: /^([01]\d|2[0-3]):[0-5]\d$/.test(params.hora ?? "") ? params.hora! : "08:00",
        // O formulário abre como aula avulsa: a duração sugerida já vem dentro de 15–300.
        duracao: ajustarDuracaoAvulsa(Number.isInteger(dur) && dur >= 10 && dur <= 480 ? dur : (perfil.data?.duracao_padrao_min ?? 60)),
      }}
      alunos={(alunos.data ?? []).filter((a) => a.arquivado !== true && a.liberado !== false).map((a) => ({ id: a.id, nome: a.nome }))}
      tipos={(tipos.data ?? []).map((t) => ({ id: t.id, nome: t.nome, duracao: t.duracao_min }))}
      academias={(academias.data ?? []).map((a) => a.nome)}
      regras={(regras.data ?? []).map((r) => ({ dia_semana: r.dia_semana, inicio: r.inicio.slice(0, 5), fim: r.fim.slice(0, 5) }))}
      dataMaxima={dataMaximaAulaAvulsa(hojeISO())}
    />
  );
}

export default function PaginaMarcar(props: { searchParams: Promise<Params> }) {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <div>
        <Link href="/painel/agenda" className="text-sm underline">Voltar à agenda</Link>
        <h1 className="mt-2 text-3xl font-bold">Marcar aula</h1>
        <p className="mt-1 text-zinc-600">Uma aula só, em grupo, ou repetida toda semana.</p>
      </div>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
