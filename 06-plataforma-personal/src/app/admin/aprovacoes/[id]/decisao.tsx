"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { classeBotao, classeBotaoSecundario, classeCampo, Erro } from "@/components/ui";
import { useHidratado } from "@/lib/hidratado";
import { decidirCref } from "../../cref/actions";
import { aprovarEAvancar, recusarEAvancar } from "../actions";

export type DadosCref = {
  rotulo: string | null;
  status: "nao_enviado" | "em_analise" | "verificado" | "recusado";
  motivo: string | null;
  fotoUrl: string | null;
  enviadoEmIso: string | null;
};

const CONFEF = "https://www.confef.org.br/confef/registrados/";
const STATUS_CREF: Record<DadosCref["status"], string> = {
  nao_enviado: "CREF não enviado", em_analise: "CREF em análise", verificado: "CREF verificado", recusado: "CREF recusado",
};

/** O selo do CREF é uma decisão separada, mas pode ser tomada nesta mesma tela. */
export function BlocoCref({ personalId, nome, cref }: { personalId: string; nome: string; cref: DadosCref }) {
  const router = useRouter();
  const [recusando, setRecusando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState("");
  const [pendente, comecar] = useTransition();

  function decidir(aprovado: boolean) {
    setErro("");
    comecar(async () => {
      const r = await decidirCref(personalId, aprovado, cref.enviadoEmIso ?? "", motivo);
      if (r.erro) return setErro(r.erro);
      setRecusando(false);
      setMotivo("");
      router.refresh();
    });
  }

  return (
    <section aria-labelledby="t-cref" className="space-y-3 rounded-xl border border-zinc-300 p-4">
      <h2 id="t-cref" className="text-xl font-semibold">CREF</h2>
      <p data-testid="cref-status">
        {STATUS_CREF[cref.status]}{cref.rotulo ? ` · ${cref.rotulo}` : ""}
      </p>
      {cref.status === "recusado" && cref.motivo && <p className="text-sm break-words">Motivo da recusa: {cref.motivo}</p>}
      {cref.fotoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={cref.fotoUrl} alt={`Carteira do CREF de ${nome}`} className="max-h-96 w-full rounded-lg border border-zinc-300 object-contain" />
      ) : (
        <p className="text-sm text-zinc-600">Nenhuma foto da carteira enviada.</p>
      )}
      <div className="flex flex-wrap gap-2">
        <a href={CONFEF} target="_blank" rel="noreferrer" className={`${classeBotaoSecundario} inline-flex items-center`}>
          Consultar no CONFEF
        </a>
        {cref.status === "em_analise" && (
          <>
            <button type="button" onClick={() => decidir(true)} disabled={pendente || !cref.fotoUrl} className={classeBotao}>
              Verificar CREF
            </button>
            <button type="button" onClick={() => setRecusando((v) => !v)} disabled={pendente} aria-expanded={recusando} className={classeBotaoSecundario}>
              Recusar CREF
            </button>
          </>
        )}
      </div>
      {recusando && (
        <div className="space-y-2">
          <label htmlFor="motivo-cref" className="block font-medium">Motivo da recusa do CREF</label>
          <textarea id="motivo-cref" value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} maxLength={500} className={classeCampo} />
          <button type="button" onClick={() => decidir(false)} disabled={pendente} className={classeBotao}>Confirmar recusa do CREF</button>
        </div>
      )}
      <Erro texto={erro} />
    </section>
  );
}

/** Aprovar ou recusar o cadastro; depois abre o próximo da fila (ou a fila vazia). */
export function Decisao({ personalId }: { personalId: string }) {
  const hidratado = useHidratado();
  const router = useRouter();
  const [recusando, setRecusando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState("");
  const [pendente, comecar] = useTransition();

  function agir(f: () => ReturnType<typeof aprovarEAvancar>) {
    setErro("");
    comecar(async () => {
      const r = await f();
      if (r.erro) return setErro(r.erro);
      router.push(r.proximo ? `/admin/aprovacoes/${r.proximo}` : "/admin/aprovacoes");
    });
  }

  return (
    <section data-hidratado={String(hidratado)} aria-labelledby="t-decisao" className="space-y-3 rounded-xl border-2 border-zinc-900 p-4">
      <h2 id="t-decisao" className="text-xl font-semibold">Decisão sobre o cadastro</h2>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pendente} onClick={() => agir(() => aprovarEAvancar(personalId))} className={classeBotao}>
          Aprovar
        </button>
        <button type="button" disabled={pendente} aria-expanded={recusando} onClick={() => { setErro(""); setRecusando((v) => !v); }} className={classeBotaoSecundario}>
          Recusar
        </button>
      </div>
      {recusando && (
        <div className="space-y-2">
          <label htmlFor="motivo-cadastro" className="block font-medium">Motivo da recusa (o personal vai ver)</label>
          <textarea id="motivo-cadastro" value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} maxLength={500} className={classeCampo} />
          <button type="button" disabled={pendente} onClick={() => agir(() => recusarEAvancar(personalId, motivo))} className={classeBotao}>
            Confirmar recusa
          </button>
        </div>
      )}
      <Erro texto={erro} />
    </section>
  );
}
