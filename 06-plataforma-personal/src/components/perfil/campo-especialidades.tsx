"use client";

import { useState } from "react";
import { classeCampo, classeBotaoSecundario, Dica, Erro } from "@/components/ui";

const SUGESTOES = [
  "Emagrecimento", "Hipertrofia", "Funcional", "Condicionamento", "Reabilitação", "Idosos",
  "Gestantes", "Corrida", "Mobilidade",
];

export default function CampoEspecialidades({ inicial, erro }: { inicial: string[]; erro?: string }) {
  const [itens, setItens] = useState<string[]>(inicial);
  const [outra, setOutra] = useState("");

  const alternar = (e: string) =>
    setItens((l) => (l.includes(e) ? l.filter((x) => x !== e) : [...l, e]));

  function adicionarOutra() {
    const nome = outra.trim();
    if (nome && !itens.some((i) => i.toLowerCase() === nome.toLowerCase())) setItens((l) => [...l, nome]);
    setOutra("");
  }

  const todas = [...SUGESTOES, ...itens.filter((i) => !SUGESTOES.includes(i))];

  return (
    <fieldset className="space-y-2">
      <legend className="font-medium">Especialidades</legend>
      <Dica>Toque para escolher. Adicione outra se não estiver na lista.</Dica>
      <div className="flex flex-wrap gap-2">
        {todas.map((e) => {
          const ligado = itens.includes(e);
          return (
            <button
              key={e} type="button" aria-pressed={ligado} onClick={() => alternar(e)}
              className={`min-h-11 rounded-full border px-4 text-sm font-medium ${
                ligado ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-400 bg-white hover:bg-zinc-100"
              }`}
            >
              {e}
            </button>
          );
        })}
      </div>
      <div className="flex gap-2">
        <input
          aria-label="Outra especialidade" value={outra} placeholder="Outra especialidade"
          onChange={(e) => setOutra(e.target.value)} maxLength={40}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); adicionarOutra(); } }}
          className={classeCampo}
        />
        <button type="button" onClick={adicionarOutra} className={classeBotaoSecundario}>Adicionar</button>
      </div>
      {itens.map((e) => <input key={e} type="hidden" name="especialidades" value={e} />)}
      <Erro texto={erro} />
    </fieldset>
  );
}
