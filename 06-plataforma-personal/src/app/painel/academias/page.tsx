import Link from "next/link";
import { Suspense } from "react";
import AvisoLimite from "@/components/AvisoLimite";
import ContadorLimite from "@/components/ContadorLimite";
import { exigirConta } from "@/lib/auth";
import { carregarLimite } from "@/lib/limites";
import { criarClienteServidor } from "@/lib/supabase/server";
import ListaAcademias from "./lista-academias";

export const metadata = { title: "Minhas academias | Treinador e Treinados" };

async function Conteudo() {
  const { id } = await exigirConta();
  const supabase = await criarClienteServidor();
  const [{ data }, { usado, limite }] = await Promise.all([
    supabase.from("academias_status").select("id, nome, endereco, cep, liberado")
      .eq("personal_id", id).order("criado_em").order("id"),
    carregarLimite(supabase, "academias"),
  ]);

  return (
    <div className="space-y-6">
      <ContadorLimite item="academias" usado={usado} limite={limite} />
      <AvisoLimite item="academias" usado={usado} limite={limite} />
      <ListaAcademias
        noLimite={usado >= limite}
        academias={(data ?? []).map((a) => ({
          id: a.id, nome: a.nome, endereco: a.endereco ?? "", cep: a.cep ?? "", liberado: a.liberado !== false,
        }))}
      />
    </div>
  );
}

export default function PaginaAcademias() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <div>
        <Link href="/painel" className="text-sm underline">Voltar ao painel</Link>
        <h1 className="mt-2 text-3xl font-bold">Minhas academias</h1>
        <p className="mt-1 text-zinc-600">Os lugares onde você atende.</p>
      </div>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo />
      </Suspense>
    </main>
  );
}
