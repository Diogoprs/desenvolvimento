import { redirect } from "next/navigation";
import { Suspense } from "react";
import { exigirConta } from "@/lib/auth";
import { documentosPendentes, formatarVigencia, type AceiteGravado } from "@/lib/legal/documentos";
import { criarClienteServidor } from "@/lib/supabase/server";
import TelaAceite from "./tela";

export const metadata = { title: "Atualizamos nossos termos | Treinador e Treinados" };

// Tela de novo aceite. O proxy manda para cá quem tem versão nova de um documento
// obrigatório ainda não aceita. Sem pendência, volta ao painel. Cobre a tela toda (menu e faixa do
// painel ficam por baixo), com Aceitar, Sair e o caminho para Minha conta (encerrar a conta).
async function Conteudo() {
  const { id } = await exigirConta();
  const supabase = await criarClienteServidor();
  const { data } = await supabase.from("aceites").select("documento, versao, aceito_em").eq("conta_id", id);
  const pendentes = documentosPendentes((data ?? []) as AceiteGravado[]);
  if (pendentes.length === 0) redirect("/painel");
  return (
    <TelaAceite
      documentos={pendentes.map((d) => ({
        id: d.id, titulo: d.titulo, caminho: d.caminho, versao: d.versao,
        vigencia: formatarVigencia(d.vigenteDesde), resumo: d.resumoMudanca,
      }))}
    />
  );
}

export default function PaginaAceitarTermos() {
  return (
    <div data-testid="aceitar-termos" className="fixed inset-0 z-50 overflow-y-auto bg-zinc-50">
      <main className="mx-auto w-full max-w-xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
        <div className="space-y-2">
          <p className="text-sm font-semibold tracking-wide text-zinc-600 uppercase">Treinador e Treinados</p>
          <h1 className="text-3xl font-bold">Atualizamos nossos termos</h1>
          <p className="text-zinc-700">
            Para continuar usando o painel, leia o que mudou e aceite a versão nova. Se não concordar, você pode
            sair ou ir para Minha conta.
          </p>
        </div>
        <Suspense fallback={<p>Carregando...</p>}>
          <Conteudo />
        </Suspense>
      </main>
    </div>
  );
}
