import Link from "next/link";
import { Suspense } from "react";
import AvisoLimite from "@/components/AvisoLimite";
import ContadorLimite from "@/components/ContadorLimite";
import { exigirConta } from "@/lib/auth";
import { carregarLimite } from "@/lib/limites";
import { criarClienteServidor } from "@/lib/supabase/server";
import ListaFotos, { type FotoDaLista } from "./lista-fotos";

export const metadata = { title: "Minhas fotos | Treinador e Treinados" };

async function Conteudo() {
  const { id } = await exigirConta();
  const supabase = await criarClienteServidor();
  const [{ data }, { usado, limite }] = await Promise.all([
    supabase
      .from("fotos_status")
      .select("id, storage_path, legenda, liberado")
      .eq("personal_id", id)
      .order("ordem")
      .order("criado_em")
      .order("id"),
    carregarLimite(supabase, "fotos"),
  ]);
  const fotos: FotoDaLista[] = (data ?? []).map((f) => ({
    id: f.id,
    url: supabase.storage.from("portfolio").getPublicUrl(f.storage_path).data.publicUrl,
    legenda: f.legenda ?? "",
    liberado: f.liberado !== false,
  }));

  return (
    <div className="space-y-6">
      <ContadorLimite item="fotos" usado={usado} limite={limite} />
      <AvisoLimite item="fotos" usado={usado} limite={limite} />
      <ListaFotos fotos={fotos} noLimite={usado >= limite} />
    </div>
  );
}

export default function PaginaFotos() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <div>
        <Link href="/painel" className="text-sm underline">Voltar ao painel</Link>
        <h1 className="mt-2 text-3xl font-bold">Minhas fotos</h1>
        <p className="mt-1 text-zinc-600">Mostre seu espaço e seu trabalho. Elas aparecem no seu perfil público.</p>
      </div>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo />
      </Suspense>
    </main>
  );
}
