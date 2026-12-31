import { Suspense } from "react";
import { exigirAdmin } from "@/lib/auth";
import { mensagemDeErro } from "@/lib/erros";
import { criarClienteServidor } from "@/lib/supabase/server";
import { mascararCpf } from "@/lib/validacao/cadastro";
import FilaCref, { type ItemFila } from "./fila";

export const metadata = { title: "Conferência do CREF | Treinador e Treinados" };

type Linha = {
  personal_id: string; nome: string; cpf: string; cref_numero: string; cref_uf: string | null;
  cref_foto_path: string | null; enviado_em: string | null;
};

async function Conteudo() {
  await exigirAdmin();
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("fila_cref");
  if (error) return <p role="alert" className="text-red-700">{mensagemDeErro(error)}</p>;

  // URL assinada de 10 minutos, com a sessão do admin (a política do bucket libera a leitura).
  const itens: ItemFila[] = await Promise.all(
    ((data ?? []) as Linha[]).map(async (l) => {
      const url = l.cref_foto_path
        ? (await supabase.storage.from("cref").createSignedUrl(l.cref_foto_path, 600)).data?.signedUrl ?? null
        : null;
      return {
        personalId: l.personal_id, nome: l.nome, cpf: mascararCpf(l.cpf),
        numero: l.cref_numero, uf: l.cref_uf, fotoUrl: url,
        enviadoEmIso: l.enviado_em ?? "",
        enviadoEm: l.enviado_em ? new Date(l.enviado_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "",
      };
    }),
  );
  return <FilaCref itens={itens} />;
}

export default function PaginaAdminCref() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <div>
        <h1 className="text-3xl font-bold">Conferência do CREF</h1>
      </div>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo />
      </Suspense>
    </main>
  );
}
