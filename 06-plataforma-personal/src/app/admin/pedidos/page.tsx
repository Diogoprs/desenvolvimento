import Link from "next/link";
import { Suspense } from "react";
import { Erro } from "@/components/ui";
import { exigirAdmin } from "@/lib/auth";
import { mensagemDeErro } from "@/lib/erros";
import { criarClienteServidor } from "@/lib/supabase/server";
import FilaPedidos, { type ItemPedido } from "./fila";

export const metadata = { title: "Pedidos LGPD | Administração" };

type Linha = {
  id: string; conta_id: string; nome: string; email: string | null; texto: string; criado_em: string; prazo: string;
  situacao: string; resposta: string | null; respondido_em: string | null; atrasado: boolean;
};
type Busca = Promise<Record<string, string | string[] | undefined>>;

const dma = (instante: string) => new Date(instante).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

async function Conteudo({ busca }: { busca: Busca }) {
  await exigirAdmin();
  const respondidos = (await busca).situacao === "respondido";
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("admin_pedidos_lgpd", { p_situacao: respondidos ? "respondido" : "aberto" });
  if (error) return <Erro texto={mensagemDeErro(error)} />;
  const itens: ItemPedido[] = ((data ?? []) as Linha[]).map((l) => ({
    id: l.id, contaId: l.conta_id, nome: l.nome, email: l.email ?? "", texto: l.texto,
    criadoEm: dma(l.criado_em), prazo: dma(l.prazo), atrasado: l.atrasado, respondido: l.situacao === "respondido",
    resposta: l.resposta, respondidoEm: l.respondido_em ? dma(l.respondido_em) : null,
  }));
  const atrasados = itens.filter((i) => i.atrasado).length;

  return (
    <>
      <nav aria-label="Quais pedidos mostrar" className="flex flex-wrap gap-2 text-sm">
        <Link
          href="/admin/pedidos"
          aria-current={respondidos ? undefined : "page"}
          className={`inline-flex min-h-11 items-center rounded-full border px-4 ${respondidos ? "border-zinc-300" : "border-zinc-900 bg-zinc-900 text-white"}`}
        >
          Abertos
        </Link>
        <Link
          href="/admin/pedidos?situacao=respondido"
          aria-current={respondidos ? "page" : undefined}
          className={`inline-flex min-h-11 items-center rounded-full border px-4 ${respondidos ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300"}`}
        >
          Respondidos
        </Link>
      </nav>
      {!respondidos && atrasados > 0 && (
        <p role="alert" data-testid="aviso-atrasados" className="rounded-xl border-2 border-red-700 bg-red-50 p-3 font-medium text-red-900">
          {atrasados === 1 ? "1 pedido passou do prazo de 15 dias." : `${atrasados} pedidos passaram do prazo de 15 dias.`} Responda primeiro.
        </p>
      )}
      <FilaPedidos itens={itens} />
    </>
  );
}

export default function PaginaPedidos({ searchParams }: { searchParams: Busca }) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <div className="space-y-1">
        <h1 className="text-3xl font-bold">Pedidos LGPD</h1>
        <p className="text-zinc-600">
          Pedidos dos titulares ao encarregado. O prazo de resposta é de 15 dias a partir do pedido. Responda aqui (o personal vê a
          resposta em Minha conta) e, se precisar, também por e-mail.
        </p>
      </div>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo busca={searchParams} />
      </Suspense>
    </main>
  );
}
