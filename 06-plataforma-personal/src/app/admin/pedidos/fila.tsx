"use client";

import Link from "next/link";
import { useActionState } from "react";
import { classeBotao, classeCampo, Erro } from "@/components/ui";
import { useHidratado } from "@/lib/hidratado";
import { responderPedido, type EstadoResposta } from "./actions";

export type ItemPedido = {
  id: string;
  contaId: string;
  nome: string;
  email: string;
  texto: string;
  criadoEm: string;
  prazo: string;
  atrasado: boolean;
  respondido: boolean;
  resposta: string | null;
  respondidoEm: string | null;
};

function Responder({ id }: { id: string }) {
  const hidratado = useHidratado();
  const [estado, acao, pendente] = useActionState<EstadoResposta, FormData>(responderPedido, {});
  return (
    <form action={acao} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <label htmlFor={`resposta-${id}`} className="font-medium">Resposta</label>
      <textarea id={`resposta-${id}`} name="resposta" rows={3} maxLength={4000} className={classeCampo} />
      <Erro texto={estado.erro} />
      <p role="status" className="text-sm font-medium text-emerald-800">{estado.ok ?? ""}</p>
      <button type="submit" disabled={pendente || !hidratado} className={classeBotao}>
        {pendente ? "Salvando..." : "Marcar como respondido"}
      </button>
    </form>
  );
}

export default function FilaPedidos({ itens }: { itens: ItemPedido[] }) {
  const hidratado = useHidratado();
  if (itens.length === 0) return <p data-hidratado={String(hidratado)}>Nenhum pedido aqui.</p>;
  return (
    <ul data-hidratado={String(hidratado)} className="space-y-3">
      {itens.map((p) => (
        <li
          key={p.id}
          data-testid="item-pedido"
          className={`space-y-3 rounded-xl border p-4 ${p.atrasado ? "border-2 border-red-700 bg-red-50" : "border-zinc-300"}`}
        >
          <div className="space-y-1">
            <p className="font-semibold">
              <Link href={`/admin/personais/${p.contaId}`} className="underline underline-offset-2">{p.nome}</Link>
              {p.email && <span className="ml-2 break-all font-normal text-zinc-700">{p.email}</span>}
            </p>
            <p className="text-sm text-zinc-700">
              Pedido em {p.criadoEm} ·{" "}
              {p.respondido ? (
                <>Respondido em {p.respondidoEm}</>
              ) : p.atrasado ? (
                <strong className="text-red-800">Prazo vencido em {p.prazo}</strong>
              ) : (
                <>Prazo: {p.prazo}</>
              )}
            </p>
          </div>
          <p className="whitespace-pre-wrap break-words">{p.texto}</p>
          {p.respondido ? (
            <p className="whitespace-pre-wrap break-words rounded bg-zinc-50 p-2">
              <strong>Resposta:</strong> {p.resposta}
            </p>
          ) : (
            <Responder id={p.id} />
          )}
        </li>
      ))}
    </ul>
  );
}
