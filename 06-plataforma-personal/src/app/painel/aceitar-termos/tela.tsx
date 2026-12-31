"use client";

import Link from "next/link";
import { useActionState } from "react";
import { classeBotao, classeBotaoSecundario, Erro } from "@/components/ui";
import { useHidratado } from "@/lib/hidratado";
import { sair } from "../conta/actions";
import { aceitarTermos, type EstadoAceite } from "./actions";

type DocPendente = { id: string; titulo: string; caminho: string; versao: number; vigencia: string; resumo: string };

const cartao = "space-y-4 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5";

export default function TelaAceite({ documentos }: { documentos: DocPendente[] }) {
  const hidratado = useHidratado();
  const [eAceite, acaoAceite, pAceite] = useActionState<EstadoAceite, FormData>(aceitarTermos, {});

  return (
    <div data-hidratado={String(hidratado)} className="space-y-5">
      <section aria-labelledby="t-mudou" className={cartao}>
        <h2 id="t-mudou" className="text-xl font-semibold">O que mudou</h2>
        <ul className="space-y-4">
          {documentos.map((d) => (
            <li key={d.id} className="space-y-1">
              <p className="font-semibold">{d.titulo}</p>
              <p className="text-sm text-zinc-600">Versão {d.versao}, vigente desde {d.vigencia}</p>
              <p>{d.resumo}</p>
              <Link href={d.caminho} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center underline underline-offset-2">
                Ler {d.titulo}<span className="sr-only"> (abre em nova aba)</span>
              </Link>
            </li>
          ))}
        </ul>
        <form action={acaoAceite} className="space-y-3">
          <p className="text-sm text-zinc-700">
            Ao clicar em Aceitar, você declara que leu e concorda com {documentos.length === 1 ? "o documento acima" : "os documentos acima"}.
          </p>
          <Erro texto={eAceite.erro} />
          <button type="submit" disabled={pAceite || !hidratado} className={`${classeBotao} w-full sm:w-auto`}>
            {pAceite ? "Salvando..." : "Aceitar"}
          </button>
        </form>
      </section>

      <section aria-labelledby="t-nao" className={cartao}>
        <h2 id="t-nao" className="text-xl font-semibold">Não concorda?</h2>
        {/* Texto neutro de propósito: como o encerramento da conta funciona fica em Minha conta
            (e nos Termos), não aqui. Minha conta fica fora da trava de novo aceite (src/proxy.ts). */}
        <p className="text-zinc-700">
          Sem aceitar, o painel fica fechado. Você pode sair agora e decidir depois. Para encerrar sua conta, vá em
          Minha conta.
        </p>
        <div className="flex flex-wrap gap-3">
          <form action={sair}>
            <button type="submit" disabled={!hidratado} className={classeBotaoSecundario}>Sair</button>
          </form>
          <Link href="/painel/conta" className={`${classeBotaoSecundario} inline-flex items-center`}>Ir para Minha conta</Link>
        </div>
      </section>
    </div>
  );
}
