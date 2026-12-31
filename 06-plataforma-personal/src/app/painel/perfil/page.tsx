import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import AvisoRegularizarServidor from "@/components/AvisoRegularizarServidor";
import { classeBotaoSecundario } from "@/components/ui";
import { exigirConta } from "@/lib/auth";
import { faltandoParaPublicar, percentualCompleto } from "@/lib/perfil/completo";
import { carregarPerfil, dominioDoSite } from "@/lib/perfil/carregar";
import type { StatusCref } from "@/lib/perfil/tipos";
import { rotuloCref } from "@/lib/validacao/cref";
import { criarClienteServidor } from "@/lib/supabase/server";
import FormularioPerfil from "./formulario";
import Publicacao from "./publicacao";

export const metadata = { title: "Meu perfil | Treinador e Treinados" };

const TEXTO_CREF: Record<StatusCref, string> = {
  nao_enviado: "CREF ainda não enviado",
  em_analise: "CREF em análise",
  verificado: "CREF verificado",
  recusado: "CREF recusado",
};

async function Conteudo() {
  const { id } = await exigirConta();
  const supabase = await criarClienteServidor();
  const dados = await carregarPerfil(supabase, id);
  if (!dados) redirect("/painel");
  const { perfil, qtdTipos } = dados;
  const host = dominioDoSite();
  const faltando = faltandoParaPublicar(perfil, qtdTipos);

  return (
    <div className="space-y-8">
      <Publicacao
        faltando={faltando}
        percentual={percentualCompleto(perfil, qtdTipos)}
        situacao={{
          situacao_cadastro: perfil.situacao_cadastro,
          situacao_motivo: perfil.situacao_motivo,
          publicado: perfil.publicado,
          despublicado_admin: perfil.despublicado_admin,
          despublicado_em: perfil.despublicado_em,
        }}
        temNomeELink={!!perfil.nome?.trim() && !!perfil.slug?.trim()}
        slug={perfil.slug}
        host={host}
      />

      <section aria-labelledby="titulo-cref" className="space-y-2 rounded-xl border border-zinc-300 p-4">
        <h2 id="titulo-cref" className="text-xl font-semibold">CREF</h2>
        <p>
          {TEXTO_CREF[perfil.cref_status]}
          {perfil.cref_numero ? ` (${rotuloCref(perfil.cref_numero, perfil.cref_uf)})` : ""}
        </p>
        {!(perfil.cref_numero?.trim() && perfil.cref_com_foto) && (
          <p className="text-sm text-zinc-700">Para o perfil ficar completo, envie o número e a foto da carteira do CREF.</p>
        )}
        {perfil.cref_status === "recusado" && perfil.cref_motivo && (
          <p className="text-sm text-red-700">Motivo: {perfil.cref_motivo}</p>
        )}
        <Link href="/painel/cref" className={`${classeBotaoSecundario} inline-block`}>
          {perfil.cref_status === "nao_enviado" || perfil.cref_status === "recusado" ? "Enviar CREF" : "Ver CREF"}
        </Link>
      </section>

      <FormularioPerfil perfil={perfil} host={host} />
    </div>
  );
}

export default function PaginaPerfil() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <div>
        <Link href="/painel" className="text-sm underline">Voltar ao painel</Link>
        <h1 className="mt-2 text-3xl font-bold">Meu perfil</h1>
      </div>
      <Suspense fallback={null}>
        <AvisoRegularizarServidor />
      </Suspense>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo />
      </Suspense>
    </main>
  );
}
