"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { classeBotao, classeBotaoSecundario, classeCampo, Erro } from "@/components/ui";
import { apagarTipo, criarTipo, salvarTipo, type EntradaTipo } from "./actions";
import { useHidratado } from "@/lib/hidratado";

export type TipoDaLista = {
  id: string; nome: string; descricao: string; duracao_min: string; preco: string; liberado: boolean;
};

const VAZIO: EntradaTipo = { nome: "", descricao: "", duracao_min: "", preco: "" };

function FormTipo({
  inicial, rotulo, aoEnviar, aoCancelar,
}: {
  inicial: EntradaTipo; rotulo: string;
  aoEnviar: (v: EntradaTipo) => Promise<{ erro?: string }>; aoCancelar?: () => void;
}) {
  const [v, setV] = useState(inicial);
  const [erro, setErro] = useState("");
  const [pendente, comecar] = useTransition();
  const mudar = (campo: keyof EntradaTipo, valor: string) => setV((a) => ({ ...a, [campo]: valor }));
  const sufixo = rotulo === "Adicionar" ? "novo" : "edicao";

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro("");
    comecar(async () => {
      const r = await aoEnviar(v);
      if (r.erro) setErro(r.erro);
      else if (rotulo === "Adicionar") setV(VAZIO);
    });
  }

  return (
    <form onSubmit={enviar} className="space-y-3" noValidate>
      <div className="space-y-1">
        <label htmlFor={`tipo-nome-${sufixo}`} className="font-medium">Nome do tipo de treino</label>
        <input id={`tipo-nome-${sufixo}`} className={classeCampo} value={v.nome} maxLength={120}
          onChange={(e) => mudar("nome", e.target.value)} placeholder="Ex.: Funcional" />
      </div>
      <div className="space-y-1">
        <label htmlFor={`tipo-desc-${sufixo}`} className="font-medium">Descrição (opcional)</label>
        <textarea id={`tipo-desc-${sufixo}`} className={`${classeCampo} min-h-24`} value={v.descricao} maxLength={500}
          onChange={(e) => mudar("descricao", e.target.value)} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label htmlFor={`tipo-dur-${sufixo}`} className="font-medium">Duração (min)</label>
          <input id={`tipo-dur-${sufixo}`} className={classeCampo} inputMode="numeric" value={v.duracao_min}
            onChange={(e) => mudar("duracao_min", e.target.value)} placeholder="50" />
        </div>
        <div className="space-y-1">
          <label htmlFor={`tipo-preco-${sufixo}`} className="font-medium">Preço (R$)</label>
          <input id={`tipo-preco-${sufixo}`} className={classeCampo} inputMode="decimal" value={v.preco}
            onChange={(e) => mudar("preco", e.target.value)} placeholder="89,90" />
        </div>
      </div>
      <Erro texto={erro} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={classeBotao} disabled={pendente}>{pendente ? "Salvando..." : rotulo}</button>
        {aoCancelar && <button type="button" className={classeBotaoSecundario} onClick={aoCancelar}>Cancelar</button>}
      </div>
    </form>
  );
}

export default function TiposTreino({ tipos, noLimite }: { tipos: TipoDaLista[]; noLimite: boolean }) {
  const hidratado = useHidratado();
  const router = useRouter();
  const [editando, setEditando] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [erro, setErro] = useState("");
  const [, comecar] = useTransition();

  async function enviar(acao: () => Promise<{ erro?: string }>) {
    const r = await acao();
    if (!r.erro) router.refresh();
    return r;
  }

  function apagar(id: string) {
    setErro("");
    comecar(async () => {
      const r = await apagarTipo(id);
      if (r.erro) setErro(r.erro);
      setConfirmando(null);
      router.refresh();
    });
  }

  return (
    <div data-hidratado={String(hidratado)} className="space-y-6">
      {!noLimite && (
        <div className="space-y-3 rounded-xl border border-zinc-300 p-4">
          <h3 className="text-lg font-semibold">Novo tipo de treino</h3>
          <FormTipo inicial={VAZIO} rotulo="Adicionar" aoEnviar={(v) => enviar(() => criarTipo(v))} />
        </div>
      )}
      <Erro texto={erro} />
      {tipos.length === 0 ? (
        <p className="text-zinc-600">Você ainda não cadastrou tipos de treino.</p>
      ) : (
        <ul className="space-y-3">
          {tipos.map((t) => (
            <li key={`${t.id}-${t.nome}-${t.descricao}-${t.duracao_min}-${t.preco}`} data-testid="tipo-treino"
              className="space-y-2 rounded-xl border border-zinc-300 p-4">
              {editando === t.id ? (
                <FormTipo inicial={{ nome: t.nome, descricao: t.descricao, duracao_min: t.duracao_min, preco: t.preco }}
                  rotulo="Salvar"
                  aoEnviar={async (v) => { const r = await enviar(() => salvarTipo(t.id, v)); if (!r.erro) setEditando(null); return r; }}
                  aoCancelar={() => setEditando(null)} />
              ) : (
                <>
                  {!t.liberado && (
                    <p className="inline-block rounded bg-red-100 px-2 py-1 text-sm font-medium text-red-800">
                      Bloqueado: acima do limite do plano
                    </p>
                  )}
                  <p className="text-lg font-semibold">{t.nome}</p>
                  {t.descricao && <p className="text-zinc-700">{t.descricao}</p>}
                  <p className="text-sm text-zinc-600">
                    {[t.duracao_min && `${t.duracao_min} min`, t.preco && `R$ ${Number(t.preco).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`].filter(Boolean).join(" · ")}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={classeBotaoSecundario} onClick={() => setEditando(t.id)} aria-label={`Editar ${t.nome}`}>Editar</button>
                    {confirmando === t.id ? (
                      <>
                        <button type="button" className={classeBotao} onClick={() => apagar(t.id)}>Confirmar</button>
                        <button type="button" className={classeBotaoSecundario} onClick={() => setConfirmando(null)}>Cancelar</button>
                      </>
                    ) : (
                      <button type="button" className={classeBotaoSecundario} onClick={() => setConfirmando(t.id)} aria-label={`Apagar ${t.nome}`}>Apagar</button>
                    )}
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
