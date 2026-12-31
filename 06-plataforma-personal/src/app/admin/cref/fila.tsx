"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { classeBotao, classeBotaoSecundario, classeCampo, Erro } from "@/components/ui";
import { useHidratado } from "@/lib/hidratado";
import { rotuloCref } from "@/lib/validacao/cref";
import { decidirCref } from "./actions";

export type ItemFila = {
  personalId: string; nome: string; cpf: string; numero: string; uf: string | null;
  fotoUrl: string | null; enviadoEm: string; enviadoEmIso: string;
};

const CONFEF = "https://www.confef.org.br/confef/registrados/";

function Item({ item }: { item: ItemFila }) {
  const router = useRouter();
  const [recusando, setRecusando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState("");
  const [pendente, comecar] = useTransition();

  function decidir(aprovado: boolean) {
    setErro("");
    comecar(async () => {
      const r = await decidirCref(item.personalId, aprovado, item.enviadoEmIso, motivo);
      if (r.erro) return setErro(r.erro);
      router.refresh();
    });
  }

  return (
    <li data-testid="item-cref" className="space-y-3 rounded-xl border border-zinc-300 p-4">
      <div>
        <h2 className="text-xl font-semibold">{item.nome}</h2>
        <p className="text-sm text-zinc-600">CPF {item.cpf} · enviado em {item.enviadoEm}</p>
        <p className="mt-1 font-medium">CREF {rotuloCref(item.numero, item.uf)}</p>
      </div>
      {item.fotoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.fotoUrl} alt={`Carteira do CREF de ${item.nome}`} className="max-h-96 w-full rounded-lg border border-zinc-300 object-contain" />
      ) : (
        <p className="text-sm text-red-700">Não foi possível abrir a foto.</p>
      )}
      <div className="flex flex-wrap gap-2">
        <a href={CONFEF} target="_blank" rel="noreferrer" className={`${classeBotaoSecundario} inline-block`}>
          Consultar no CONFEF
        </a>
        <button type="button" onClick={() => decidir(true)} disabled={pendente || !item.fotoUrl} className={classeBotao}>Verificar</button>
        <button type="button" onClick={() => setRecusando((v) => !v)} disabled={pendente} className={classeBotaoSecundario}>
          Recusar
        </button>
      </div>
      {recusando && (
        <div className="space-y-2">
          <label htmlFor={`motivo-${item.personalId}`} className="block font-medium">Motivo da recusa</label>
          <textarea
            id={`motivo-${item.personalId}`} value={motivo} onChange={(e) => setMotivo(e.target.value)}
            rows={3} maxLength={500} className={classeCampo}
          />
          <button type="button" onClick={() => decidir(false)} disabled={pendente} className={classeBotao}>
            Confirmar recusa
          </button>
        </div>
      )}
      <Erro texto={erro} />
    </li>
  );
}

export default function FilaCref({ itens }: { itens: ItemFila[] }) {
  const hidratado = useHidratado();
  return (
    <div data-hidratado={String(hidratado)}>
      {itens.length === 0 ? (
        <p>Nenhum CREF esperando conferência.</p>
      ) : (
        <ul className="space-y-4">{itens.map((i) => <Item key={i.personalId} item={i} />)}</ul>
      )}
    </div>
  );
}
