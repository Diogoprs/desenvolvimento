"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { classeBotao, classeCampo, Erro } from "@/components/ui";
import { useHidratado } from "@/lib/hidratado";
import { salvarPlano } from "../actions";

export type LinhaPlano = { id: string; nome: string; limite: number; preco: number; ativo: boolean };

const paraNumero = (t: string) => (t.trim() === "" ? NaN : Number(t.trim().replace(",", ".")));

function Plano({ p }: { p: LinhaPlano }) {
  const router = useRouter();
  const gratis = p.id === "gratis";
  const [limite, setLimite] = useState(String(p.limite));
  const [preco, setPreco] = useState(p.preco.toFixed(2).replace(".", ","));
  const [ativo, setAtivo] = useState(p.ativo);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState(false);
  const [pendente, comecar] = useTransition();

  function salvar(e: React.FormEvent) {
    e.preventDefault();
    setErro("");
    setOk(false);
    comecar(async () => {
      const r = await salvarPlano(p.id, paraNumero(limite), paraNumero(preco), ativo);
      if (r.erro) return setErro(r.erro);
      setOk(true);
      router.refresh();
    });
  }

  return (
    <form onSubmit={salvar} data-testid={`plano-${p.id}`} noValidate className="space-y-3 rounded-xl border border-zinc-300 p-4">
      <h2 className="text-xl font-semibold">{p.nome}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`limite-${p.id}`} className="block font-medium">Limite de itens ({p.nome})</label>
          <input id={`limite-${p.id}`} inputMode="numeric" value={limite} onChange={(e) => setLimite(e.target.value)} className={classeCampo} />
        </div>
        <div>
          <label htmlFor={`preco-${p.id}`} className="block font-medium">Preço por mês em R$ ({p.nome})</label>
          <input id={`preco-${p.id}`} inputMode="decimal" value={preco} disabled={gratis} onChange={(e) => setPreco(e.target.value)} className={classeCampo} />
        </div>
      </div>
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={ativo} disabled={gratis} onChange={(e) => setAtivo(e.target.checked)} className="size-5" />
        Plano ativo (aparece para assinar)
      </label>
      <button type="submit" disabled={pendente} className={classeBotao}>Salvar {p.nome}</button>
      <Erro texto={erro} />
      {ok && <p role="status" className="text-sm text-green-800">Plano salvo.</p>}
    </form>
  );
}

export default function FormPlanos({ planos }: { planos: LinhaPlano[] }) {
  const hidratado = useHidratado();
  return (
    <div data-hidratado={String(hidratado)} className="space-y-4">
      {planos.map((p) => <Plano key={p.id} p={p} />)}
    </div>
  );
}
