"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { classeBotao, classeBotaoSecundario, classeCampo, Erro } from "@/components/ui";
import { useHidratado } from "@/lib/hidratado";
import type { SituacaoCadastro } from "@/lib/perfil/tipos";
import { aprovarCadastro, desaprovarCadastro, desativarCadastro, reativarCadastro, reativarConta, type Resultado } from "../actions";

// Pede motivo: desaprovar (em análise) e desativar (ativo). O personal vê o motivo no painel.
type ComMotivo = "desaprovar" | "desativar";
const CONFIRMAR: Record<ComMotivo, string> = { desaprovar: "Confirmar desaprovação", desativar: "Confirmar desativação" };

/** Aprovar, desaprovar, desativar e reativar (16c). Usado na lista e na ficha do personal. */
export function AcoesSituacao({ id, situacao }: { id: string; situacao: SituacaoCadastro }) {
  const router = useRouter();
  const [abrindo, setAbrindo] = useState<ComMotivo | null>(null);
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState("");
  const [pendente, comecar] = useTransition();

  function agir(f: () => Promise<Resultado>) {
    setErro("");
    comecar(async () => {
      const r = await f();
      if (r.erro) return setErro(r.erro);
      setAbrindo(null);
      setMotivo("");
      router.refresh();
    });
  }

  function alternar(acao: ComMotivo) {
    setErro("");
    setAbrindo((atual) => (atual === acao ? null : acao));
  }

  const idMotivo = `motivo-${id}`;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {situacao === "em_analise" && (
          <>
            <button type="button" disabled={pendente} onClick={() => agir(() => aprovarCadastro(id))} className={classeBotao}>
              Aprovar
            </button>
            <button type="button" disabled={pendente} aria-expanded={abrindo === "desaprovar"} onClick={() => alternar("desaprovar")} className={classeBotaoSecundario}>
              Desaprovar
            </button>
          </>
        )}
        {situacao === "ativo" && (
          <button type="button" disabled={pendente} aria-expanded={abrindo === "desativar"} onClick={() => alternar("desativar")} className={classeBotaoSecundario}>
            Desativar
          </button>
        )}
        {situacao === "desativado" && (
          <button type="button" disabled={pendente} onClick={() => agir(() => reativarCadastro(id))} className={classeBotao}>
            Reativar
          </button>
        )}
      </div>
      {abrindo && (
        <div className="space-y-2">
          <label htmlFor={idMotivo} className="block font-medium">Motivo (o personal vai ver)</label>
          <textarea
            id={idMotivo} value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} maxLength={500}
            placeholder={abrindo === "desaprovar" ? "Ex.: a foto do CREF está ilegível" : "Ex.: denúncia de perfil falso"}
            className={classeCampo}
          />
          <button
            type="button" disabled={pendente}
            onClick={() => agir(() => (abrindo === "desaprovar" ? desaprovarCadastro(id, motivo) : desativarCadastro(id, motivo)))}
            className={classeBotao}
          >
            {CONFIRMAR[abrindo]}
          </button>
        </div>
      )}
      <Erro texto={erro} />
    </div>
  );
}

/** Conta encerrada pelo personal: só o admin reativa, dentro dos 5 anos de guarda. */
function ReativarConta({ id }: { id: string }) {
  const router = useRouter();
  const [confirmando, setConfirmando] = useState(false);
  const [erro, setErro] = useState("");
  const [pendente, comecar] = useTransition();

  function reativar() {
    setErro("");
    comecar(async () => {
      const r = await reativarConta(id);
      if (r.erro) return setErro(r.erro);
      setConfirmando(false);
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      {!confirmando ? (
        <button type="button" onClick={() => setConfirmando(true)} className={classeBotao}>Reativar conta</button>
      ) : (
        <div className="space-y-2 rounded-lg bg-zinc-50 p-3">
          <p>
            O login volta a funcionar e o cadastro volta à situação de antes do encerramento. A guarda de 5 anos
            deixa de contar (se o cadastro estava desativado, recomeça). A assinatura cancelada não volta sozinha.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pendente} onClick={reativar} className={classeBotao}>
              {pendente ? "Reativando..." : "Confirmar reativação"}
            </button>
            <button type="button" disabled={pendente} onClick={() => setConfirmando(false)} className={classeBotaoSecundario}>
              Cancelar
            </button>
          </div>
        </div>
      )}
      <Erro texto={erro} />
    </div>
  );
}

/** Na ficha: as mesmas ações (ou "Reativar conta", se encerrada), com a marca de hidratação usada pelos testes. */
export default function AcoesFicha({ id, situacao }: { id: string; situacao: SituacaoCadastro }) {
  const hidratado = useHidratado();
  return (
    <div data-hidratado={String(hidratado)} data-testid="acoes-ficha">
      {situacao === "encerrado" ? <ReativarConta id={id} /> : <AcoesSituacao id={id} situacao={situacao} />}
    </div>
  );
}
