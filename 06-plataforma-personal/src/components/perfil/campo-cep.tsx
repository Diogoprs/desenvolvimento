"use client";

import { useEffect, useRef, useState } from "react";
import { classeCampo, Dica, Erro } from "@/components/ui";
import { buscarCep, fetchComPrazo } from "@/lib/cep";

export type EnderecoCampo = {
  cep: string; cidade: string; uf: string; bairro: string; lat: string; lng: string;
};

function mascararCep(s: string): string {
  const d = s.replace(/\D/g, "").slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

export default function CampoCep({
  valor, aoMudar, erros = {},
}: {
  valor: EnderecoCampo;
  aoMudar: (v: EnderecoCampo) => void;
  erros?: Record<string, string>;
}) {
  const [buscando, setBuscando] = useState(false);
  const [aviso, setAviso] = useState("");
  const ultimo = useRef(valor.cep.replace(/\D/g, ""));
  const atual = useRef(valor);
  useEffect(() => { atual.current = valor; });

  async function mudarCep(texto: string) {
    const cep = mascararCep(texto);
    aoMudar({ ...atual.current, cep });
    const digitos = cep.replace(/\D/g, "");
    if (digitos.length !== 8 || digitos === ultimo.current) return;
    ultimo.current = digitos;
    setAviso("");
    setBuscando(true);
    const endereco = await buscarCep(digitos, fetchComPrazo);
    setBuscando(false);
    if (ultimo.current !== digitos) return;
    if (!endereco) {
      setAviso("Não achamos esse CEP. Confira os números ou preencha a cidade e o estado.");
      return;
    }
    aoMudar({
      cep,
      cidade: endereco.cidade,
      uf: endereco.uf,
      bairro: endereco.bairro,
      lat: endereco.lat === null ? "" : String(endereco.lat),
      lng: endereco.lng === null ? "" : String(endereco.lng),
    });
  }

  function mudar(campo: "cidade" | "uf" | "bairro", v: string) {
    aoMudar({ ...atual.current, [campo]: campo === "uf" ? v.toUpperCase().slice(0, 2) : v });
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <label htmlFor="cep" className="font-medium">CEP</label>
        <input
          id="cep" name="cep" inputMode="numeric" autoComplete="postal-code" value={valor.cep}
          onChange={(e) => mudarCep(e.target.value)} className={classeCampo} aria-describedby="cep-dica"
        />
        <div id="cep-dica" aria-live="polite">
          {buscando ? <Dica>Procurando o endereço...</Dica> : <Dica>Digite o CEP de onde você atende. A cidade aparece sozinha.</Dica>}
        </div>
        <Erro texto={erros.cep} />
        {aviso && <p className="text-sm text-amber-800">{aviso}</p>}
      </div>
      <div className="grid grid-cols-[1fr_5rem] gap-3">
        <div className="space-y-1">
          <label htmlFor="cidade" className="font-medium">Cidade</label>
          <input id="cidade" name="cidade" value={valor.cidade} onChange={(e) => mudar("cidade", e.target.value)} className={classeCampo} />
          <Erro texto={erros.cidade} />
        </div>
        <div className="space-y-1">
          <label htmlFor="uf" className="font-medium">UF</label>
          <input id="uf" name="uf" value={valor.uf} onChange={(e) => mudar("uf", e.target.value)} maxLength={2} className={classeCampo} />
        </div>
      </div>
      <div className="space-y-1">
        <label htmlFor="bairro" className="font-medium">Bairro</label>
        <input id="bairro" name="bairro" value={valor.bairro} onChange={(e) => mudar("bairro", e.target.value)} className={classeCampo} />
      </div>
      <input type="hidden" name="lat" value={valor.lat} />
      <input type="hidden" name="lng" value={valor.lng} />
    </div>
  );
}
