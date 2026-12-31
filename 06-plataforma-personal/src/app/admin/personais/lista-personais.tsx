"use client";

import Link from "next/link";
import { ROTULO_CREF } from "@/lib/admin/rotulos";
import { useHidratado } from "@/lib/hidratado";
import type { SituacaoCadastro } from "@/lib/perfil/tipos";
import { rotuloCref } from "@/lib/validacao/cref";
import { AcoesSituacao } from "./acoes-situacao";

export type LinhaPersonal = {
  id: string; nome: string; cpf: string; slug: string | null; cidade: string | null;
  crefStatus: string; crefNumero: string | null; crefUf: string | null;
  plano: string; validoAte: string | null; noAr: boolean;
  situacao: SituacaoCadastro; motivo: string | null; pedidoEm: string | null; faltando: string[];
};

const SITUACAO: Record<SituacaoCadastro, { texto: string; classe: string }> = {
  em_analise: { texto: "Em análise", classe: "bg-amber-100 text-amber-950" },
  ativo: { texto: "Ativo", classe: "bg-emerald-100 text-emerald-950" },
  desativado: { texto: "Desativado", classe: "bg-red-100 text-red-950" },
  encerrado: { texto: "Encerrado", classe: "bg-zinc-800 text-white" },
};
const dma = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

function Item({ l }: { l: LinhaPersonal }) {
  const sit = SITUACAO[l.situacao] ?? { texto: l.situacao, classe: "bg-zinc-100" };
  return (
    <li data-testid="item-personal" data-situacao={l.situacao} className="space-y-3 rounded-xl border border-zinc-300 p-4">
      <div>
        <h2 className="text-xl font-semibold break-words">
          <Link href={`/admin/personais/${l.id}`} className="underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900">
            {l.nome}
          </Link>
        </h2>
        <p className="text-sm text-zinc-600 break-all">
          {l.slug ? `/${l.slug}` : "Sem link"}{l.cidade ? ` · ${l.cidade}` : ""} · CPF {l.cpf}
        </p>
      </div>
      <ul className="flex flex-wrap gap-2 text-sm" aria-label="Situação">
        <li data-testid="situacao-cadastro" className={`rounded-full px-3 py-1 font-medium ${sit.classe}`}>{sit.texto}</li>
        <li data-testid="situacao-publicacao" className="rounded-full bg-zinc-100 px-3 py-1">
          {l.noAr ? "No ar" : "Fora do ar"}
        </li>
        <li className="rounded-full bg-zinc-100 px-3 py-1">
          {ROTULO_CREF[l.crefStatus] ?? l.crefStatus}{l.crefNumero ? ` · ${rotuloCref(l.crefNumero, l.crefUf)}` : ""}
        </li>
        <li className="rounded-full bg-zinc-100 px-3 py-1">
          {l.plano}{l.validoAte ? ` até ${dma(l.validoAte)}` : ""}
        </li>
      </ul>

      {l.situacao === "em_analise" && (
        <div className="space-y-1 text-sm">
          {l.pedidoEm && <p className="text-zinc-600">Pedido em {l.pedidoEm}</p>}
          {l.faltando.length > 0 ? (
            <p data-testid="faltando-admin"><span className="font-medium">Falta no perfil:</span> {l.faltando.join(", ")}</p>
          ) : (
            <p data-testid="faltando-admin">Perfil completo.</p>
          )}
        </div>
      )}
      {l.situacao === "desativado" && (
        <div className="space-y-1 text-sm">
          {l.motivo && <p className="break-words"><span className="font-medium">Motivo:</span> {l.motivo}</p>}
          {/* Reativar põe no ar como está: o admin precisa ver se o perfil ainda está incompleto. */}
          {l.faltando.length > 0 && (
            <p data-testid="faltando-admin"><span className="font-medium">Falta no perfil:</span> {l.faltando.join(", ")}</p>
          )}
        </div>
      )}

      <AcoesSituacao id={l.id} situacao={l.situacao} />
      <Link href={`/admin/personais/${l.id}`} className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-2">
        Ver ficha completa<span className="sr-only"> de {l.nome}</span>
      </Link>
    </li>
  );
}

export default function ListaPersonais({ linhas }: { linhas: LinhaPersonal[] }) {
  const hidratado = useHidratado();
  return (
    <div data-hidratado={String(hidratado)}>
      {linhas.length === 0 ? (
        <p>Nenhum personal encontrado.</p>
      ) : (
        <ul className="space-y-4">{linhas.map((l) => <Item key={l.id} l={l} />)}</ul>
      )}
    </div>
  );
}
