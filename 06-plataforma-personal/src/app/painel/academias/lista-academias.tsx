"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { classeBotao, classeBotaoSecundario, classeCampo, Dica, Erro } from "@/components/ui";
import { buscarCep, fetchComPrazo } from "@/lib/cep";
import { apagarAcademia, criarAcademia, salvarAcademia, type EntradaAcademia } from "./actions";
import { useHidratado } from "@/lib/hidratado";

export type AcademiaDaLista = { id: string; nome: string; endereco: string; cep: string; liberado: boolean };

const VAZIO: EntradaAcademia = { nome: "", endereco: "", cep: "" };

function mascararCep(s: string): string {
  const d = s.replace(/\D/g, "").slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

function FormAcademia({
  inicial, rotulo, aoEnviar, aoCancelar,
}: {
  inicial: EntradaAcademia; rotulo: string;
  aoEnviar: (v: EntradaAcademia) => Promise<{ erro?: string }>; aoCancelar?: () => void;
}) {
  const [v, setV] = useState(inicial);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [buscando, setBuscando] = useState(false);
  const [pendente, comecar] = useTransition();
  const ultimo = useRef(inicial.cep.replace(/\D/g, ""));
  const sufixo = rotulo === "Adicionar" ? "novo" : "edicao";

  async function mudarCep(texto: string) {
    const cep = mascararCep(texto);
    setV((a) => ({ ...a, cep }));
    const digitos = cep.replace(/\D/g, "");
    if (digitos.length !== 8 || digitos === ultimo.current) return;
    ultimo.current = digitos;
    setAviso("");
    setBuscando(true);
    const e = await buscarCep(digitos, fetchComPrazo);
    setBuscando(false);
    if (ultimo.current !== digitos) return;
    if (!e) { setAviso("Não achamos esse CEP. Preencha o endereço à mão."); return; }
    const rua = [e.logradouro, e.bairro].filter(Boolean).join(", ");
    const endereco = [rua, [e.cidade, e.uf].filter(Boolean).join(" - ")].filter(Boolean).join(", ");
    setV((a) => ({ ...a, cep, endereco }));
  }

  function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    setErro("");
    comecar(async () => {
      const r = await aoEnviar(v);
      if (r.erro) setErro(r.erro);
      else if (rotulo === "Adicionar") { setV(VAZIO); ultimo.current = ""; }
    });
  }

  return (
    <form onSubmit={enviar} className="space-y-3" noValidate>
      <div className="space-y-1">
        <label htmlFor={`aca-nome-${sufixo}`} className="font-medium">Nome da academia</label>
        <input id={`aca-nome-${sufixo}`} className={classeCampo} value={v.nome} maxLength={160}
          onChange={(e) => setV({ ...v, nome: e.target.value })} />
      </div>
      <div className="space-y-1">
        <label htmlFor={`aca-cep-${sufixo}`} className="font-medium">CEP</label>
        <input id={`aca-cep-${sufixo}`} className={classeCampo} inputMode="numeric" autoComplete="postal-code"
          value={v.cep} onChange={(e) => mudarCep(e.target.value)} />
        <div aria-live="polite">
          {buscando ? <Dica>Procurando o endereço...</Dica> : <Dica>Digite o CEP e o endereço aparece sozinho.</Dica>}
        </div>
        {aviso && <p className="text-sm text-amber-800">{aviso}</p>}
      </div>
      <div className="space-y-1">
        <label htmlFor={`aca-end-${sufixo}`} className="font-medium">Endereço</label>
        <input id={`aca-end-${sufixo}`} className={classeCampo} value={v.endereco} maxLength={300}
          onChange={(e) => setV({ ...v, endereco: e.target.value })} />
      </div>
      <Erro texto={erro} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={classeBotao} disabled={pendente}>{pendente ? "Salvando..." : rotulo}</button>
        {aoCancelar && <button type="button" className={classeBotaoSecundario} onClick={aoCancelar}>Cancelar</button>}
      </div>
    </form>
  );
}

export default function ListaAcademias({ academias, noLimite }: { academias: AcademiaDaLista[]; noLimite: boolean }) {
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
      const r = await apagarAcademia(id);
      if (r.erro) setErro(r.erro);
      setConfirmando(null);
      router.refresh();
    });
  }

  return (
    <div data-hidratado={String(hidratado)} className="space-y-6">
      {!noLimite && (
        <div className="space-y-3 rounded-xl border border-zinc-300 p-4">
          <h2 className="text-lg font-semibold">Nova academia</h2>
          <FormAcademia inicial={VAZIO} rotulo="Adicionar" aoEnviar={(v) => enviar(() => criarAcademia(v))} />
        </div>
      )}
      <Erro texto={erro} />
      {academias.length === 0 ? (
        <p className="text-zinc-600">Você ainda não cadastrou academias.</p>
      ) : (
        <ul className="space-y-3">
          {academias.map((a) => (
            <li key={`${a.id}-${a.nome}-${a.endereco}-${a.cep}`} data-testid="academia"
              className="space-y-2 rounded-xl border border-zinc-300 p-4">
              {editando === a.id ? (
                <FormAcademia inicial={{ nome: a.nome, endereco: a.endereco, cep: a.cep }} rotulo="Salvar"
                  aoEnviar={async (v) => { const r = await enviar(() => salvarAcademia(a.id, v)); if (!r.erro) setEditando(null); return r; }}
                  aoCancelar={() => setEditando(null)} />
              ) : (
                <>
                  {!a.liberado && (
                    <p className="inline-block rounded bg-red-100 px-2 py-1 text-sm font-medium text-red-800">
                      Bloqueada: acima do limite do plano
                    </p>
                  )}
                  <p className="text-lg font-semibold">{a.nome}</p>
                  {a.endereco && <p className="text-zinc-700">{a.endereco}</p>}
                  {a.cep && <p className="text-sm text-zinc-600">CEP {mascararCep(a.cep)}</p>}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={classeBotaoSecundario} onClick={() => setEditando(a.id)} aria-label={`Editar ${a.nome}`}>Editar</button>
                    {confirmando === a.id ? (
                      <>
                        <button type="button" className={classeBotao} onClick={() => apagar(a.id)}>Confirmar</button>
                        <button type="button" className={classeBotaoSecundario} onClick={() => setConfirmando(null)}>Cancelar</button>
                      </>
                    ) : (
                      <button type="button" className={classeBotaoSecundario} onClick={() => setConfirmando(a.id)} aria-label={`Apagar ${a.nome}`}>Apagar</button>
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
