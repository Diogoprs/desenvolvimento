"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { classeBotao, classeCampo, Dica, Erro } from "@/components/ui";
import { useHidratado } from "@/lib/hidratado";
import { simularPagamento } from "../actions";

export type AlvoSimulacao = { valor: string; rotulo: string };

/** Ferramenta de desenvolvimento (DEV_FERRAMENTAS=1): confirma um pagamento falso sem passar pelo Asaas. */
export default function Simular({ alvos }: { alvos: AlvoSimulacao[] }) {
  const router = useRouter();
  const hidratado = useHidratado();
  const [alvo, setAlvo] = useState(alvos[0]?.valor ?? "");
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [ok, setOk] = useState(false);
  const [pendente, comecar] = useTransition();

  function simular() {
    setErro(""); setAviso(""); setOk(false);
    comecar(async () => {
      const r = await simularPagamento(alvo);
      if (r.erro) return setErro(r.erro);
      setOk(true);
      setAviso(r.aviso ?? "");
      router.refresh();
    });
  }

  return (
    <section aria-labelledby="simular" data-hidratado={String(hidratado)} data-testid="simular-pagamento" className="space-y-3 rounded-xl border border-dashed border-zinc-500 p-4">
      <h2 id="simular" className="text-xl font-semibold">Simular pagamento (só em desenvolvimento)</h2>
      <Dica>Confirma um pagamento falso, como se o Asaas tivesse avisado. Não cobra ninguém.</Dica>
      {alvos.length === 0 ? (
        <p>Nada para simular: ainda não há assinaturas.</p>
      ) : (
        <>
          <label htmlFor="alvo-simulacao" className="block font-medium">Cobrança a simular</label>
          <select id="alvo-simulacao" value={alvo} onChange={(e) => setAlvo(e.target.value)} className={classeCampo}>
            {alvos.map((a) => <option key={a.valor} value={a.valor}>{a.rotulo}</option>)}
          </select>
          <button type="button" onClick={simular} disabled={pendente} className={classeBotao}>Simular pagamento</button>
        </>
      )}
      <Erro texto={erro} />
      {ok && <p role="status" className="text-sm text-green-800">Pagamento simulado e processado.</p>}
      {aviso && <p role="status" className="text-sm text-zinc-700">{aviso}</p>}
    </section>
  );
}
