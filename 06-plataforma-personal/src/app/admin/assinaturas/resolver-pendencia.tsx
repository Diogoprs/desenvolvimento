"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { classeBotao, classeBotaoSecundario, classeCampo, Erro } from "@/components/ui";
import { useHidratado } from "@/lib/hidratado";
import { resolverPendenciaAsaas } from "../actions";

/** "Marcar como resolvida": pede uma nota (fica registrada com quem e quando) e fecha a pendência. */
export default function ResolverPendencia({ id }: { id: number }) {
  const hidratado = useHidratado();
  const router = useRouter();
  const idNota = useId();
  const [aberto, setAberto] = useState(false);
  const [nota, setNota] = useState("");
  const [erro, setErro] = useState("");
  const [pendente, comecar] = useTransition();

  if (!aberto) {
    return (
      <button type="button" className={classeBotaoSecundario} disabled={!hidratado} onClick={() => setAberto(true)}>
        Marcar como resolvida
      </button>
    );
  }
  return (
    <div className="space-y-2">
      <label htmlFor={idNota} className="block font-medium">
        O que foi feito? (fica registrado)
      </label>
      <input id={idNota} className={classeCampo} value={nota} maxLength={300} onChange={(e) => setNota(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={classeBotao}
          disabled={!hidratado || pendente}
          onClick={() =>
            comecar(async () => {
              setErro("");
              const r = await resolverPendenciaAsaas(id, nota);
              if (r.erro) return setErro(r.erro);
              router.refresh();
            })
          }
        >
          {pendente ? "Aguarde..." : "Confirmar"}
        </button>
        <button type="button" className={classeBotaoSecundario} onClick={() => setAberto(false)}>
          Voltar
        </button>
      </div>
      <Erro texto={erro} />
    </div>
  );
}
