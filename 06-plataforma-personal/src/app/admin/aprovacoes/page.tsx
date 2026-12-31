import Link from "next/link";
import { Suspense } from "react";
import { Erro } from "@/components/ui";
import { exigirAdmin } from "@/lib/auth";
import { mensagemDeErro } from "@/lib/erros";
import { criarClienteServidor } from "@/lib/supabase/server";

export const metadata = { title: "Aprovações | Administração" };

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  });

async function Conteudo() {
  await exigirAdmin();
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("admin_fila_aprovacoes");
  if (error) return <Erro texto={mensagemDeErro(error)} />;
  const fila = (data ?? []) as { id: string; nome: string; analise_pedida_em: string | null }[];
  if (fila.length === 0) return <p data-testid="fila-vazia">Nenhum cadastro aguardando.</p>;
  return (
    <>
      <p className="text-sm text-zinc-600">
        {fila.length === 1 ? "1 cadastro aguardando" : `${fila.length} cadastros aguardando`}, do mais antigo ao mais novo.
      </p>
      <ul className="space-y-3">
        {fila.map((f) => (
          <li key={f.id} data-testid="item-aprovacao">
            <Link
              href={`/admin/aprovacoes/${f.id}`}
              className="flex min-h-11 flex-col rounded-xl border border-zinc-300 p-4 hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
            >
              <span className="text-lg font-semibold break-words">{f.nome}</span>
              {f.analise_pedida_em && <span className="text-sm text-zinc-600">Pedido em {quando(f.analise_pedida_em)}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function PaginaAprovacoes() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <h1 className="text-3xl font-bold">Aprovações</h1>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo />
      </Suspense>
    </main>
  );
}
