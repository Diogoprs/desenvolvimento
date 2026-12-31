import Link from "next/link";
import { Suspense } from "react";
import BloqueioAgenda from "@/components/BloqueioAgenda";
import { exigirConta } from "@/lib/auth";
import { bloqueioAgenda } from "@/lib/perfil/bloqueio";
import { criarClienteServidor } from "@/lib/supabase/server";
import { carregarLimite } from "@/lib/limites";
import AvisoLimite from "@/components/AvisoLimite";
import ContadorLimite from "@/components/ContadorLimite";
import { agoraMs, dataLocal, lerPeriodo, paraHoraLocal } from "@/lib/agenda/tempo";
import Horarios from "./horarios";

export const metadata = { title: "Horários de atendimento | Treinador e Treinados" };

async function Conteudo() {
  const { id } = await exigirConta();
  const supabase = await criarClienteServidor();
  // Em análise ou desativado, a Agenda fica bloqueada até o administrador aprovar.
  const bloqueio = await bloqueioAgenda(supabase, id);
  if (bloqueio) return <BloqueioAgenda {...bloqueio} />;
  const [h, b, alteracoes] = await Promise.all([
    supabase.from("horarios_atendimento").select("id, dia_semana, inicio, fim")
      .eq("personal_id", id).order("dia_semana").order("inicio"),
    supabase.from("bloqueios").select("id, periodo, motivo").eq("personal_id", id).order("periodo"),
    carregarLimite(supabase, "alteracoes"),
  ]);
  if (h.error || b.error) {
    return <p role="alert" className="text-red-700">Não conseguimos carregar seus horários agora. Atualize a página e tente de novo.</p>;
  }
  const agora = agoraMs();
  const bloqueios = (b.data ?? []).map((x) => {
    const p = lerPeriodo(x.periodo as string);
    return { id: x.id, motivo: x.motivo ?? "", fim: p.fim.getTime(),
      de: `${dataLocal(p.inicio).split("-").reverse().join("/")} ${paraHoraLocal(p.inicio)}`,
      ate: `${dataLocal(p.fim).split("-").reverse().join("/")} ${paraHoraLocal(p.fim)}` };
  }).filter((x) => x.fim > agora);
  return (
    <>
    <div className="space-y-2">
      <ContadorLimite item="alteracoes" usado={alteracoes.usado} limite={alteracoes.limite} />
      <AvisoLimite item="alteracoes" usado={alteracoes.usado} limite={alteracoes.limite} />
    </div>
    <Horarios
      horarios={(h.data ?? []).map((x) => ({ id: x.id, dia: x.dia_semana, inicio: x.inicio.slice(0, 5), fim: x.fim.slice(0, 5) }))}
      bloqueios={bloqueios}
    />
    </>
  );
}

export default function PaginaHorarios() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <div>
        <Link href="/painel/agenda" className="text-sm underline">Voltar à agenda</Link>
        <h1 className="mt-2 text-3xl font-bold">Horários de atendimento</h1>
        <p className="mt-1 text-zinc-600">Os dias e horas em que você atende, e os períodos em que não pode atender.</p>
      </div>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo />
      </Suspense>
    </main>
  );
}
