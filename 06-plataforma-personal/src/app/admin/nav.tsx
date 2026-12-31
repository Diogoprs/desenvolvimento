"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITENS = [
  { href: "/admin", rotulo: "Início" },
  { href: "/admin/aprovacoes", rotulo: "Aprovações" },
  { href: "/admin/personais", rotulo: "Personais" },
  { href: "/admin/alunos", rotulo: "Alunos" },
  { href: "/admin/cref", rotulo: "CREF" },
  { href: "/admin/pedidos", rotulo: "Pedidos LGPD" },
  { href: "/admin/planos", rotulo: "Planos" },
  { href: "/admin/assinaturas", rotulo: "Assinaturas" },
  { href: "/admin/empresa", rotulo: "Empresa" },
];

// No celular os itens rolam na horizontal (uma linha só); no computador quebram em linhas.
export default function AdminNav({ pendentes }: { pendentes: number | null }) {
  const atual = usePathname();
  return (
    <nav aria-label="Administração" className="border-b border-zinc-300 bg-white">
      <ul className="mx-auto flex w-full max-w-3xl gap-1 overflow-x-auto px-4 py-2 sm:flex-wrap sm:overflow-visible sm:px-6">
        {ITENS.map((i) => {
          const ativo = i.href === "/admin" ? atual === "/admin" : atual.startsWith(i.href);
          return (
            <li key={i.href} className="shrink-0">
              <Link
                href={i.href}
                aria-current={ativo ? "page" : undefined}
                className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-4 font-medium focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-zinc-900 ${ativo ? "bg-zinc-900 text-white" : "hover:bg-zinc-100"}`}
              >
                {i.href === "/admin/aprovacoes" && pendentes !== null ? `${i.rotulo} (${pendentes})` : i.rotulo}
              </Link>
            </li>
          );
        })}
        <li className="shrink-0 sm:ml-auto">
          <Link href="/painel" className="inline-flex min-h-11 items-center whitespace-nowrap px-3 text-sm underline">Voltar ao painel</Link>
        </li>
      </ul>
    </nav>
  );
}
