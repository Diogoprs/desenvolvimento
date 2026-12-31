"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { classeBotao, classeBotaoSecundario, classeCampo, Erro } from "@/components/ui";
import { desligarSegundoFatorConta } from "../actions";

/** Ficha do personal: o admin desliga a verificação em duas etapas de quem perdeu o acesso ao e-mail. */
export default function DesligarVerificacao({ id }: { id: string }) {
  const router = useRouter();
  const [abrindo, setAbrindo] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState("");
  const [pendente, comecar] = useTransition();

  function desligar() {
    setErro("");
    comecar(async () => {
      const r = await desligarSegundoFatorConta(id, motivo);
      if (r.erro) return setErro(r.erro);
      setAbrindo(false);
      setMotivo("");
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      {!abrindo ? (
        <button type="button" onClick={() => setAbrindo(true)} aria-expanded={false} className={classeBotaoSecundario}>
          Desligar verificação
        </button>
      ) : (
        <div className="space-y-2 rounded-lg bg-zinc-50 p-3">
          <p className="text-sm">
            Use só quando o personal perdeu o acesso ao e-mail e confirmou quem é por outro meio. Os aparelhos
            confiáveis deixam de valer. Fica registrado no histórico, com o motivo.
          </p>
          <label htmlFor={`motivo-2fa-${id}`} className="block font-medium">Motivo</label>
          <textarea
            id={`motivo-2fa-${id}`} value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} maxLength={500}
            placeholder="Ex.: perdeu o acesso ao e-mail; identidade confirmada por telefone" className={classeCampo}
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pendente} onClick={desligar} className={classeBotao}>
              {pendente ? "Desligando..." : "Confirmar e desligar"}
            </button>
            <button type="button" disabled={pendente} onClick={() => setAbrindo(false)} className={classeBotaoSecundario}>
              Cancelar
            </button>
          </div>
        </div>
      )}
      <Erro texto={erro} />
    </div>
  );
}
