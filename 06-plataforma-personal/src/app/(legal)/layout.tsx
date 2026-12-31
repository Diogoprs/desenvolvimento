import Link from "next/link";
import { DOCUMENTOS } from "@/lib/legal/documentos";

// Moldura das páginas legais (/termos, /privacidade, /seguranca, /servicos-externos, /cookies).
export default function LayoutLegal({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex-1 bg-zinc-50">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex w-full max-w-5xl items-center px-4 sm:px-6">
          <Link href="/" className="inline-flex min-h-14 items-center text-lg font-bold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900">
            Treinador e Treinados
          </Link>
        </div>
      </header>
      <div className="mx-auto grid w-full max-w-5xl gap-8 px-4 py-8 sm:px-6 md:grid-cols-[13rem_1fr] md:py-12">
        <nav aria-label="Outros documentos" className="md:sticky md:top-6 md:self-start">
          <p className="pb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">Documentos</p>
          <ul className="flex flex-wrap gap-1 md:flex-col">
            {DOCUMENTOS.map((d) => (
              <li key={d.id}>
                <Link href={d.caminho} className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-zinc-700 hover:bg-zinc-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900">
                  {d.rotulo}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <main className="min-w-0 rounded-2xl border border-zinc-200 bg-white p-5 sm:p-8">{children}</main>
      </div>
    </div>
  );
}
