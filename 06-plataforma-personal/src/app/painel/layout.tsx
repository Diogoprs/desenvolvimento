import Link from "next/link";
import { Suspense } from "react";
import BotaoCopiarLink from "@/components/BotaoCopiarLink";
import FaixaRenovacao from "@/components/FaixaRenovacao";
import MenuPainel, { ListaMenuPainel } from "@/components/MenuPainel";
import { carregarDadosPainel, urlDoSite } from "@/lib/painel/dados";

// Moldura de todas as telas do painel: menu (embaixo no celular, na lateral no computador),
// "Ver minha página" e "Copiar meu link" no topo, e a faixa do plano.
// Só a parte com dados do personal fica dentro de Suspense (Cache Components): o resto é estático.
// O espaço do menu inferior no celular fica no <body> (globals.css), para o rodapé do site também
// ficar acima do menu.

const classeAcao =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 text-sm font-medium text-zinc-900 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900";

async function AcoesDoTopo() {
  const { slug } = await carregarDadosPainel();
  if (!slug) {
    return (
      <Link href="/painel/boas-vindas" className={classeAcao}>
        Escolher meu link
      </Link>
    );
  }
  const url = `${urlDoSite()}/${slug}`;
  return (
    <>
      <a href={`/${slug}`} target="_blank" rel="noopener noreferrer" className={classeAcao}>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 4.5h5.5V10M19.5 4.5 11 13M17 14v5.5H4.5V7H10" />
        </svg>
        Ver minha página
        <span className="sr-only">(abre em nova aba)</span>
      </a>
      <BotaoCopiarLink url={url} className={classeAcao} />
    </>
  );
}

const TOM = {
  normal: "border-zinc-200 bg-zinc-100 text-zinc-900 hover:bg-zinc-200",
  aviso: "border-amber-300 bg-amber-100 text-amber-950 hover:bg-amber-200",
  vencido: "border-red-800 bg-red-700 text-white hover:bg-red-800",
  regularizar: "border-amber-800 bg-amber-300 text-amber-950 hover:bg-amber-400",
} as const;

const ICONE_ALERTA = (
  <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 4 2.5 20h19zM12 10v4.5M12 17.5h.01" />
  </svg>
);

async function FaixaPlano() {
  const { situacao, textoFaixa, renovacao } = await carregarDadosPainel();
  const tom =
    situacao.tipo === "vencido"
      ? "vencido"
      : situacao.tipo === "regularizar"
        ? "regularizar"
        : (situacao.tipo === "experiencia" || situacao.tipo === "pago") && situacao.aviso
          ? "aviso"
          : "normal";
  const classe = `flex min-h-11 items-center justify-between gap-3 border-b px-4 py-2 text-sm sm:px-6 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-current ${TOM[tom]} ${tom === "vencido" || tom === "regularizar" ? "font-semibold" : "font-medium"}`;
  // Janela de renovação: plano vencido ou nos 3 dias para regularizar (6.18); ou aviso do
  // plano pago para quem renova manualmente.
  if (renovacao && (tom === "vencido" || tom === "regularizar" || (tom === "aviso" && situacao.tipo === "pago" && !renovacao.auto))) {
    return <FaixaRenovacao tom={tom} classe={classe} texto={textoFaixa} icone={ICONE_ALERTA} dados={renovacao} />;
  }
  return (
    <Link href="/painel/plano" data-testid="faixa-plano" data-tom={tom} className={classe}>
      <span className="flex items-center gap-2">
        {tom !== "normal" && ICONE_ALERTA}
        <span>{textoFaixa}</span>
      </span>
      <span className="shrink-0 underline underline-offset-2">Ver plano</span>
    </Link>
  );
}

export default function LayoutPainel({ children }: LayoutProps<"/painel">) {
  return (
    <div className="flex flex-1 flex-col md:flex-row">
      <Suspense fallback={<MenuPainel><ListaMenuPainel atual={null} /></MenuPainel>}>
        <MenuPainel />
      </Suspense>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="border-b border-zinc-200 bg-white">
          <div className="flex min-h-15 flex-wrap items-center justify-end gap-2 px-4 py-2 sm:px-6">
            <Suspense fallback={<span className="min-h-11" />}>
              <AcoesDoTopo />
            </Suspense>
          </div>
        </div>
        <Suspense fallback={<div className="min-h-11 border-b border-zinc-200 bg-zinc-100" />}>
          <FaixaPlano />
        </Suspense>
        {children}
      </div>
    </div>
  );
}
