import Link from "next/link";
import { Suspense } from "react";
import AvisoLimite from "@/components/AvisoLimite";
import ContadorLimite from "@/components/ContadorLimite";
import { exigirConta } from "@/lib/auth";
import { carregarLimite } from "@/lib/limites";
import { criarClienteServidor } from "@/lib/supabase/server";
import ListaTreinos from "./lista-treinos";
import TiposTreino from "./tipos-treino";

export const metadata = { title: "Treinos | Treinador e Treinados" };

async function Conteudo() {
  const { id } = await exigirConta();
  const supabase = await criarClienteServidor();
  const [tipos, treinos, limTipos, limTreinos] = await Promise.all([
    supabase.from("tipos_treino_status").select("id, nome, descricao, duracao_min, preco, liberado")
      .eq("personal_id", id).order("criado_em").order("id"),
    supabase.from("treinos_status").select("id, titulo, rascunho, nivel, liberado")
      .eq("personal_id", id).order("criado_em").order("id"),
    carregarLimite(supabase, "tipos_treino"),
    carregarLimite(supabase, "treinos"),
  ]);

  return (
    <div className="space-y-10">
      <section aria-labelledby="tipos" className="space-y-4">
        <h2 id="tipos" className="text-2xl font-semibold">Tipos de treino</h2>
        <p className="text-zinc-600">Os tipos de aula que você oferece, com duração e preço.</p>
        <ContadorLimite item="tipos_treino" usado={limTipos.usado} limite={limTipos.limite} />
        <AvisoLimite item="tipos_treino" usado={limTipos.usado} limite={limTipos.limite} />
        <TiposTreino
          noLimite={limTipos.usado >= limTipos.limite}
          tipos={(tipos.data ?? []).map((t) => ({
            id: t.id, nome: t.nome, descricao: t.descricao ?? "",
            duracao_min: t.duracao_min == null ? "" : String(t.duracao_min),
            preco: t.preco == null ? "" : String(t.preco),
            liberado: t.liberado !== false,
          }))}
        />
      </section>
      <section aria-labelledby="prontos" className="space-y-4">
        <h2 id="prontos" className="text-2xl font-semibold">Treinos prontos</h2>
        <p className="text-zinc-600">Monte treinos para entregar aos alunos. Rascunhos também contam no limite.</p>
        <ContadorLimite item="treinos" usado={limTreinos.usado} limite={limTreinos.limite} />
        <AvisoLimite item="treinos" usado={limTreinos.usado} limite={limTreinos.limite} />
        <ListaTreinos
          noLimite={limTreinos.usado >= limTreinos.limite}
          treinos={(treinos.data ?? []).map((t) => ({
            id: t.id, titulo: t.titulo, rascunho: t.rascunho, nivel: t.nivel ?? "", liberado: t.liberado !== false,
          }))}
        />
      </section>
    </div>
  );
}

export default function PaginaTreinos() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <div>
        <Link href="/painel" className="text-sm underline">Voltar ao painel</Link>
        <h1 className="mt-2 text-3xl font-bold">Treinos</h1>
      </div>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo />
      </Suspense>
    </main>
  );
}
