"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

// Menu do painel: embaixo no celular (< 768 px), na lateral no computador.
// No celular, Fotos, Academias, CREF, Plano e Conta ficam em "Mais"; no computador aparecem todos.

type Item = { href: string; rotulo: string; icone: keyof typeof ICONES };

const PRINCIPAIS: Item[] = [
  { href: "/painel", rotulo: "Início", icone: "inicio" },
  { href: "/painel/agenda", rotulo: "Agenda", icone: "agenda" },
  { href: "/painel/alunos", rotulo: "Alunos", icone: "alunos" },
  { href: "/painel/treinos", rotulo: "Treinos", icone: "treinos" },
  { href: "/painel/perfil", rotulo: "Perfil", icone: "perfil" },
];

const MAIS: Item[] = [
  { href: "/painel/fotos", rotulo: "Fotos", icone: "fotos" },
  { href: "/painel/academias", rotulo: "Academias", icone: "academias" },
  { href: "/painel/cref", rotulo: "CREF", icone: "cref" },
  { href: "/painel/plano", rotulo: "Plano", icone: "plano" },
  { href: "/painel/conta", rotulo: "Conta", icone: "conta" },
];

const ICONES = {
  inicio: "M3 11.5 12 4l9 7.5M5.5 10v9.5h5v-6h3v6h5V10",
  agenda: "M4 6.5h16v13H4zM4 10.5h16M8.5 4v4M15.5 4v4",
  alunos: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c.5-3.5 3.2-5.5 6.5-5.5s6 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.8c2 .7 3.2 2.5 3.5 5.2",
  treinos: "M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11",
  perfil: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5c.8-4 3.8-6 7.5-6s6.7 2 7.5 6",
  mais: "M5 12h.01M12 12h.01M19 12h.01",
  fotos: "M4 6.5h16v12H4zM8.5 11a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM20 15.5l-4.5-4.5L7 18.5",
  academias: "M4 20.5V9l8-5 8 5v11.5M9.5 20.5v-6h5v6",
  cref: "M12 3.5 19 6v5.5c0 4.2-3 7.6-7 9-4-1.4-7-4.8-7-9V6zM9 12l2 2 4-4",
  plano: "M3.5 7h17v10h-17zM3.5 10.5h17M7 14h3",
  conta: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.4 13.5l1.6 1-2 3.4-1.8-.6a7.5 7.5 0 0 1-2 1.2L15 20.5h-4l-.3-2a7.5 7.5 0 0 1-2-1.2l-1.8.6-2-3.4 1.6-1a7.5 7.5 0 0 1 0-3l-1.6-1 2-3.4 1.8.6a7.5 7.5 0 0 1 2-1.2l.3-2h4l.3 2a7.5 7.5 0 0 1 2 1.2l1.8-.6 2 3.4-1.6 1a7.5 7.5 0 0 1 0 3Z",
} as const;

function Icone({ nome }: { nome: keyof typeof ICONES }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 shrink-0" fill="none" stroke="currentColor"
      strokeWidth={nome === "mais" ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d={ICONES[nome]} />
    </svg>
  );
}

function ativo(atual: string | null, href: string): boolean {
  if (!atual) return false;
  return href === "/painel" ? atual === "/painel" : atual === href || atual.startsWith(`${href}/`);
}

const foco = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900";

/** Lista do menu. `atual` nulo = sem item marcado (fallback enquanto o caminho não é conhecido). */
export function ListaMenuPainel({ atual }: { atual: string | null }) {
  const [maisAberto, setMaisAberto] = useState(false);
  const algumMaisAtivo = MAIS.some((i) => ativo(atual, i.href));

  useEffect(() => {
    if (!maisAberto) return;
    const fechar = (e: KeyboardEvent) => e.key === "Escape" && setMaisAberto(false);
    window.addEventListener("keydown", fechar);
    return () => window.removeEventListener("keydown", fechar);
  }, [maisAberto]);

  const linkPrincipal = (i: Item) => {
    const marcado = ativo(atual, i.href);
    return (
      <li key={i.href} className="flex-1 md:flex-none">
        <Link
          href={i.href}
          aria-current={marcado ? "page" : undefined}
          onClick={() => setMaisAberto(false)}
          className={`flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-xs font-medium md:min-h-11 md:flex-row md:justify-start md:gap-3 md:px-3 md:text-base ${foco} ${
            marcado ? "text-zinc-900 md:bg-zinc-900 md:text-white" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
          }`}
        >
          <span className={`flex items-center justify-center rounded-full px-3 py-0.5 md:p-0 ${marcado ? "bg-zinc-200 md:bg-transparent" : ""}`}>
            <Icone nome={i.icone} />
          </span>
          {i.rotulo}
        </Link>
      </li>
    );
  };

  const linkMais = (i: Item) => {
    const marcado = ativo(atual, i.href);
    return (
      <li key={i.href}>
        <Link
          href={i.href}
          aria-current={marcado ? "page" : undefined}
          onClick={() => setMaisAberto(false)}
          className={`flex min-h-12 items-center gap-3 rounded-lg px-3 font-medium md:min-h-11 ${foco} ${
            marcado ? "bg-zinc-900 text-white" : "text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900"
          }`}
        >
          <Icone nome={i.icone} />
          {i.rotulo}
        </Link>
      </li>
    );
  };

  return (
    <>
      {/* Celular: painel do "Mais", acima da barra. Só existe aberto (sem links repetidos na página). */}
      {maisAberto && (
        <>
          <button type="button" aria-hidden="true" tabIndex={-1} onClick={() => setMaisAberto(false)}
            className="fixed inset-0 -z-10 bg-zinc-900/30 md:hidden" />
          <ul id="menu-mais" className="absolute inset-x-2 bottom-full mb-2 space-y-1 rounded-2xl border border-zinc-200 bg-white p-2 shadow-lg md:hidden">
            {MAIS.map(linkMais)}
          </ul>
        </>
      )}

      <ul className="flex items-stretch bg-white md:flex-col md:gap-1">
        {PRINCIPAIS.map(linkPrincipal)}
        <li className="flex-1 md:hidden">
          <button
            type="button"
            aria-expanded={maisAberto}
            aria-controls="menu-mais"
            onClick={() => setMaisAberto((v) => !v)}
            className={`flex min-h-14 w-full flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-xs font-medium ${foco} ${
              maisAberto || algumMaisAtivo ? "text-zinc-900" : "text-zinc-600 hover:bg-zinc-100"
            }`}
          >
            <span className={`flex items-center justify-center rounded-full px-3 py-0.5 ${maisAberto || algumMaisAtivo ? "bg-zinc-200" : ""}`}>
              <Icone nome="mais" />
            </span>
            Mais
          </button>
        </li>
      </ul>

      {/* Computador: os itens do "Mais" sempre à mostra. */}
      <div className="hidden md:mt-6 md:block">
        <p className="px-3 pb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">Mais</p>
        <ul className="space-y-1">{MAIS.map(linkMais)}</ul>
      </div>
    </>
  );
}

function MenuComCaminho() {
  return <ListaMenuPainel atual={usePathname()} />;
}

/** Casca do menu. O caminho atual (usePathname) pode suspender em rotas com parâmetro: daí o Suspense no layout. */
export default function MenuPainel({ children }: { children?: React.ReactNode }) {
  return (
    <nav
      aria-label="Menu do painel"
      data-testid="menu-painel"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-200 bg-white px-1 pb-[env(safe-area-inset-bottom)] md:sticky md:top-0 md:inset-x-auto md:bottom-auto md:z-auto md:flex md:h-dvh md:w-60 md:shrink-0 md:flex-col md:overflow-y-auto md:border-t-0 md:border-r md:px-3 md:py-6"
    >
      <Link href="/painel" className={`mb-6 hidden px-3 text-lg font-bold tracking-tight md:block ${foco}`}>
        Treinador e Treinados
      </Link>
      {children ?? <MenuComCaminho />}
    </nav>
  );
}
