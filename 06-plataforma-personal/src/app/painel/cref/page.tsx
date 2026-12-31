import Link from "next/link";
import { Suspense } from "react";
import { exigirConta } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";
import type { StatusCref } from "@/lib/perfil/tipos";
import { rotuloCref } from "@/lib/validacao/cref";
import FormularioCref from "./formulario";

export const metadata = { title: "Meu CREF | Treinador e Treinados" };

const TEXTO: Record<StatusCref, string> = {
  nao_enviado: "Você ainda não enviou o CREF.",
  em_analise: "Em análise. Avisamos aqui quando a conferência terminar.",
  verificado: "CREF verificado. O selo aparece na sua página pública.",
  recusado: "CREF recusado. Corrija e envie de novo.",
};

async function Conteudo() {
  const { id } = await exigirConta();
  const supabase = await criarClienteServidor();
  const { data } = await supabase
    .from("personais").select("cref_numero, cref_uf, cref_status, cref_motivo").eq("id", id).maybeSingle();
  const status = (data?.cref_status ?? "nao_enviado") as StatusCref;

  return (
    <div className="space-y-6">
      <section aria-labelledby="situacao-cref" className="space-y-2 rounded-xl border border-zinc-300 p-4">
        <h2 id="situacao-cref" className="text-xl font-semibold">Situação</h2>
        <p data-testid="situacao-cref">{TEXTO[status]}</p>
        {data?.cref_numero && <p className="text-sm text-zinc-600">CREF {rotuloCref(data.cref_numero, data.cref_uf)}</p>}
        {status === "recusado" && data?.cref_motivo && (
          <p role="alert" className="text-sm text-red-700">Motivo: {data.cref_motivo}</p>
        )}
      </section>
      <FormularioCref
        personalId={id}
        numeroInicial={data?.cref_numero ?? ""}
        ufInicial={data?.cref_uf ?? ""}
        verificado={status === "verificado"}
      />
    </div>
  );
}

export default function PaginaCref() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <div>
        <Link href="/painel/perfil" className="text-sm underline">Voltar ao perfil</Link>
        <h1 className="mt-2 text-3xl font-bold">Meu CREF</h1>
      </div>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo />
      </Suspense>
    </main>
  );
}
