import Link from "next/link";
import { Suspense } from "react";
import AvisoLimite from "@/components/AvisoLimite";
import ContadorLimite from "@/components/ContadorLimite";
import { exigirConta } from "@/lib/auth";
import { carregarLimite } from "@/lib/limites";
import { criarClienteServidor } from "@/lib/supabase/server";
import ListaAlunos from "./lista-alunos";

export const metadata = { title: "Meus alunos | Treinador e Treinados" };

async function Conteudo() {
  const { id } = await exigirConta();
  const supabase = await criarClienteServidor();
  const [{ data, error }, { usado, limite }] = await Promise.all([
    supabase.from("alunos_status").select("id, nome, whatsapp, obs, arquivado, liberado")
      .eq("personal_id", id).order("criado_em").order("id"),
    carregarLimite(supabase, "alunos"),
  ]);

  if (error) {
    return <p role="alert" className="text-red-700">Não conseguimos carregar seus alunos agora. Atualize a página e tente de novo.</p>;
  }

  return (
    <div className="space-y-6">
      <ContadorLimite item="alunos" usado={usado} limite={limite} />
      <AvisoLimite item="alunos" usado={usado} limite={limite} />
      <ListaAlunos
        noLimite={usado >= limite}
        alunos={(data ?? []).map((a) => ({
          id: a.id, nome: a.nome, whatsapp: a.whatsapp ?? "", obs: a.obs ?? "",
          arquivado: a.arquivado === true, liberado: a.liberado !== false,
        }))}
      />
    </div>
  );
}

export default function PaginaAlunos() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <div>
        <Link href="/painel" className="text-sm underline">Voltar ao painel</Link>
        <h1 className="mt-2 text-3xl font-bold">Meus alunos</h1>
        <p className="mt-1 text-zinc-600">Quem você acompanha. O aluno conta uma vez só, por todo o acompanhamento.</p>
      </div>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo />
      </Suspense>
    </main>
  );
}
