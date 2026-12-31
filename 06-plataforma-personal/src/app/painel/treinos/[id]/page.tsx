import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { exigirConta } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";
import EditorTreino, { type DiaEd } from "./editor";

export const metadata = { title: "Editar treino | Treinador e Treinados" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Conteudo({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { id: uid } = await exigirConta();
  const supabase = await criarClienteServidor();
  const { data: t } = await supabase
    .from("treinos").select("id, titulo, objetivo, nivel, descricao, dias, rascunho")
    .eq("id", id).eq("personal_id", uid).maybeSingle();
  if (!t) notFound();

  // Dias gravados antes de qualquer regra podem estar incompletos; mostra o que der.
  const lido = Array.isArray(t.dias) ? (t.dias as DiaEd[]) : [];
  const dias: DiaEd[] = lido.map((d) => ({
    nome: String(d?.nome ?? ""),
    exercicios: (Array.isArray(d?.exercicios) ? d.exercicios : []).map((e) => ({
      nome: String(e?.nome ?? ""), series: String(e?.series ?? ""), repeticoes: String(e?.repeticoes ?? ""),
      tempo: String(e?.tempo ?? ""), descanso: String(e?.descanso ?? ""), obs: String(e?.obs ?? ""),
    })),
  }));

  return (
    <EditorTreino
      id={t.id}
      inicial={{
        titulo: t.titulo, objetivo: t.objetivo ?? "", nivel: t.nivel ?? "", descricao: t.descricao ?? "",
        dias, rascunho: t.rascunho,
      }}
    />
  );
}

export default function PaginaTreino({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <div>
        <Link href="/painel/treinos" className="text-sm underline">Voltar aos treinos</Link>
        <h1 className="mt-2 text-3xl font-bold">Editar treino</h1>
      </div>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo params={params} />
      </Suspense>
    </main>
  );
}
