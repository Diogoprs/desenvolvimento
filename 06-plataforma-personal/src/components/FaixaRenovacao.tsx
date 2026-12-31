"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, type ReactNode } from "react";
import PainelRenovacao from "@/components/PainelRenovacao";
import { useHidratado } from "@/lib/hidratado";
import type { DadosRenovacao } from "@/lib/painel/dados";

export type TomRenovacao = "aviso" | "vencido" | "regularizar";

const TITULO: Record<TomRenovacao, string> = {
  vencido: "Renove seu plano",
  aviso: "Seu plano vence em breve",
  regularizar: "Regularize seu plano",
};

/**
 * Janela de renovação com <dialog> nativo em modo modal: o resto da página fica inerte (o foco
 * não sai da janela), Esc fecha, o título nomeia a janela e o foco volta para o botão que a abriu.
 * `children` é o conteúdo do botão que abre (a faixa do plano, ou o botão do aviso de regularização);
 * `classeBotao` e `testeBotao`/`tomBotao` vão no próprio botão.
 */
export function JanelaRenovacao({
  tom,
  dados,
  classeBotao,
  testeBotao,
  tomBotao,
  children,
}: {
  tom: TomRenovacao;
  dados: DadosRenovacao;
  classeBotao: string;
  testeBotao?: string;
  tomBotao?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const hidratado = useHidratado();
  const janela = useRef<HTMLDialogElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const idTitulo = useId();
  const mudou = useRef(false);
  const [aberta, setAberta] = useState(false);

  function abrir() {
    mudou.current = false;
    setAberta(true);
    janela.current?.showModal();
  }

  function aoFechar() {
    setAberta(false);
    botao.current?.focus();
    // Ligar ou desligar a renovação muda a faixa: atualiza só depois de fechar, para o aviso ficar visível.
    if (mudou.current) router.refresh();
  }

  return (
    <>
      <button
        ref={botao}
        type="button"
        data-testid={testeBotao}
        data-tom={tomBotao}
        aria-haspopup="dialog"
        disabled={!hidratado}
        onClick={abrir}
        className={classeBotao}
      >
        {children}
      </button>

      <dialog
        ref={janela}
        aria-labelledby={idTitulo}
        onClose={aoFechar}
        onClick={(e) => {
          if (e.target === e.currentTarget) janela.current?.close(); // clique fora do conteúdo
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl bg-white p-0 text-zinc-900 shadow-xl backdrop:bg-black/50"
      >
        <div className="space-y-4 p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <h2 id={idTitulo} className="text-xl font-semibold">
              {TITULO[tom]}
            </h2>
            <button
              type="button"
              onClick={() => janela.current?.close()}
              className="-mt-2 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-zinc-900"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
              <span className="sr-only">Fechar</span>
            </button>
          </div>
          {aberta && (
            <PainelRenovacao
              dados={dados}
              linkTrocar
              aoMudar={() => void (mudou.current = true)}
              aoSair={() => janela.current?.close()}
            />
          )}
        </div>
      </dialog>
    </>
  );
}

/**
 * Faixa do plano que abre a janela de renovação: plano vencido, nos 3 dias para regularizar, ou aviso dos
 * últimos dias para quem está na renovação manual.
 */
export default function FaixaRenovacao({
  tom,
  classe,
  texto,
  icone,
  dados,
}: {
  tom: TomRenovacao;
  classe: string;
  texto: string;
  icone: React.ReactNode;
  dados: DadosRenovacao;
}) {
  return (
    <JanelaRenovacao
      tom={tom}
      dados={dados}
      classeBotao={`w-full text-left ${classe}`}
      testeBotao="faixa-plano"
      tomBotao={tom}
    >
      <span className="flex items-center gap-2">
        {icone}
        <span>{texto}</span>
      </span>
      <span className="shrink-0 underline underline-offset-2">{tom === "regularizar" ? "Pagar" : "Renovar"}</span>
    </JanelaRenovacao>
  );
}
