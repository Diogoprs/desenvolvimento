"use client";

import { useEffect, useState } from "react";
import { useHidratado } from "@/lib/hidratado";

async function copiar(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    // Navegador sem a API (ou sem permissão): o jeito antigo.
    const campo = document.createElement("textarea");
    campo.value = texto;
    campo.setAttribute("readonly", "");
    campo.style.position = "fixed";
    campo.style.opacity = "0";
    document.body.appendChild(campo);
    campo.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    campo.remove();
    return ok;
  }
}

/**
 * "Copiar meu link": copia o endereço público e avisa "Link copiado".
 * Usa data-copiar-pronto (e não data-hidratado) porque fica no layout de todas as telas do painel
 * e os testes das outras telas contam os data-hidratado da página.
 */
export default function BotaoCopiarLink({ url, className }: { url: string; className: string }) {
  const hidratado = useHidratado();
  const [estado, setEstado] = useState<"" | "ok" | "erro">("");

  useEffect(() => {
    if (estado !== "ok") return;
    const t = setTimeout(() => setEstado(""), 3000);
    return () => clearTimeout(t);
  }, [estado]);

  return (
    <span className="relative inline-flex">
      <button
        type="button"
        data-copiar-pronto={String(hidratado)}
        disabled={!hidratado}
        onClick={async () => setEstado((await copiar(url)) ? "ok" : "erro")}
        className={className}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          {estado === "ok" ? <path d="m5 12.5 4.5 4.5L19 7.5" /> : <path d="M9 9h10.5v10.5H9zM15 9V4.5H4.5V15H9" />}
        </svg>
        Copiar meu link
      </button>
      <span
        role="status"
        className={estado === "" ? "sr-only" : `absolute top-full right-0 z-50 mt-1 w-max max-w-[80vw] rounded-lg px-3 py-2 text-sm font-medium shadow-md ${
          estado === "ok" ? "bg-zinc-900 text-white" : "border border-red-700 bg-white text-red-800"
        }`}
      >
        {estado === "ok" ? "Link copiado" : estado === "erro" ? <>Não deu para copiar. Seu link: <span className="break-all">{url}</span></> : ""}
      </span>
    </span>
  );
}
