import { redirect } from "next/navigation";
import { Suspense } from "react";
import { exigirConta } from "@/lib/auth";
import { dominioDoSite } from "@/lib/perfil/carregar";
import { criarClienteServidor } from "@/lib/supabase/server";
import Assistente from "./assistente";

export const metadata = { title: "Boas-vindas | Treinador e Treinados" };

async function Conteudo() {
  const { id } = await exigirConta();
  const supabase = await criarClienteServidor();
  const [{ data: personal }, { data: conta }, { data: mesLivre }] = await Promise.all([
    supabase.from("personais").select("id").eq("id", id).maybeSingle(),
    supabase.from("contas").select("nome").eq("id", id).maybeSingle(),
    // Plano do mês livre: nome e limite vêm da tabela planos.
    supabase.from("planos").select("nome, limite").eq("id", "plano3").maybeSingle(),
  ]);
  if (!personal) redirect("/painel");
  return (
    <>
      <aside aria-labelledby="t-mes-livre" className="space-y-1 rounded-2xl border border-emerald-700 bg-emerald-50 p-4 text-emerald-950">
        <h2 id="t-mes-livre" className="font-semibold">Seu primeiro mês é livre</h2>
        <p className="text-sm" data-testid="texto-mes-livre">
          {mesLivre
            ? `Por um mês a partir do cadastro você usa os limites do ${mesLivre.nome as string} (até ${mesLivre.limite as number} de cada item), sem pagar nada. `
            : "Por um mês a partir do cadastro você usa os limites do plano mais completo, sem pagar nada. "}
          Depois, escolha um plano ou siga no Grátis. O que passar do limite fica oculto, nada é apagado. A faixa no
          topo mostra quantos dias faltam.
        </p>
      </aside>
      <Assistente personalId={id} nomeInicial={conta?.nome ?? ""} host={dominioDoSite()} />
    </>
  );
}

export default function BoasVindas() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 space-y-6 px-4 py-8 sm:px-6">
      <div>
        <h1 className="text-3xl font-bold">Vamos montar seu perfil</h1>
        <p className="mt-1 text-zinc-600">São só 3 passos rápidos. Depois você completa o resto com calma.</p>
      </div>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo />
      </Suspense>
    </main>
  );
}
