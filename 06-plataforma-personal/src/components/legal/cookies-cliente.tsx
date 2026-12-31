"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { COOKIE_ESCOLHA, VALIDADE_ESCOLHA_S, lerEscolhaCookies, type EscolhaCookies } from "@/lib/legal/cookies";

// Aviso de cookies (primeira visita) e preferências (página /cookies). A escolha fica no cookie
// necessário `cookies_escolha`; nada não essencial é gravado antes do "Aceitar" (hoje não há nenhum).

const ouvintes = new Set<() => void>();

function assinar(fn: () => void) {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}

/** undefined = ainda no servidor / antes de hidratar; null = sem escolha. */
function useEscolha(): EscolhaCookies | null | undefined {
  return useSyncExternalStore(assinar, () => lerEscolhaCookies(document.cookie), () => undefined);
}

function gravarEscolha(valor: EscolhaCookies) {
  const seguro = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${COOKIE_ESCOLHA}=${valor}; Path=/; Max-Age=${VALIDADE_ESCOLHA_S}; SameSite=Lax${seguro}`;
  ouvintes.forEach((fn) => fn());
}

const classeBotaoClaro =
  "min-h-11 rounded-lg bg-white px-4 py-2 font-medium text-zinc-900 hover:bg-zinc-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";
const classeBotaoContorno =
  "min-h-11 rounded-lg border border-white/70 px-4 py-2 font-medium text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

export function AvisoCookies() {
  const escolha = useEscolha();
  if (escolha !== null) return null;
  return (
    <section
      aria-label="Aviso de cookies"
      data-testid="aviso-cookies"
      className="aviso-cookies fixed inset-x-2 bottom-2 z-50 mx-auto max-w-3xl rounded-2xl bg-zinc-900 p-4 text-white shadow-lg sm:inset-x-4 sm:bottom-4"
    >
      <p className="text-sm">
        Usamos só cookies necessários para o site funcionar, como o que mantém você conectado. Se um dia usarmos
        outros, só será com o seu aceite.{" "}
        <Link href="/cookies" className="underline underline-offset-2">Saiba mais</Link>
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => gravarEscolha("aceitos")} className={classeBotaoClaro}>Aceitar</button>
        <button type="button" onClick={() => gravarEscolha("necessarios")} className={classeBotaoContorno}>
          Recusar não essenciais
        </button>
      </div>
    </section>
  );
}

export function PreferenciasCookies() {
  const escolha = useEscolha();
  const texto = escolha === "aceitos" ? "Aceitos" : escolha === "necessarios" ? "Somente os necessários" : escolha === null ? "Você ainda não escolheu" : "Carregando...";
  const botao = "min-h-11 rounded-lg px-4 py-2 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:opacity-60";
  return (
    <div data-testid="preferencias-cookies" className="not-prose space-y-3 rounded-2xl border border-zinc-200 bg-white p-4">
      <p>
        Sua escolha atual: <strong role="status">{texto}</strong>
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={escolha === undefined} onClick={() => gravarEscolha("aceitos")}
          className={`${botao} bg-zinc-900 text-white hover:bg-zinc-700`}>Aceitar</button>
        <button type="button" disabled={escolha === undefined} onClick={() => gravarEscolha("necessarios")}
          className={`${botao} border border-zinc-400 hover:bg-zinc-100`}>Recusar não essenciais</button>
      </div>
    </div>
  );
}
