"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { classeBotao, classeBotaoSecundario, classeCampo, Erro } from "@/components/ui";
import { linkWhatsapp, mascararWhatsapp, type EntradaAluno } from "@/lib/alunos/esquema";
import { useHidratado } from "@/lib/hidratado";
import { arquivarAluno, criarAluno, salvarAluno } from "./actions";

export type AlunoDaLista = {
  id: string; nome: string; whatsapp: string; obs: string; arquivado: boolean; liberado: boolean;
};

const VAZIO: EntradaAluno = { nome: "", whatsapp: "", obs: "" };

function FormAluno({
  inicial, rotulo, aoEnviar, aoCancelar,
}: {
  inicial: EntradaAluno; rotulo: string;
  aoEnviar: (v: EntradaAluno) => Promise<{ erro?: string }>; aoCancelar?: () => void;
}) {
  const [v, setV] = useState(inicial);
  const [erro, setErro] = useState("");
  const [pendente, comecar] = useTransition();
  const sufixo = rotulo === "Adicionar" ? "novo" : "edicao";

  function enviar(ev: React.FormEvent) {
    ev.preventDefault();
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
        <label htmlFor={`aluno-nome-${sufixo}`} className="font-medium">Nome do aluno</label>
        <input id={`aluno-nome-${sufixo}`} className={classeCampo} value={v.nome} maxLength={120}
          autoComplete="off" onChange={(e) => setV({ ...v, nome: e.target.value })} />
      </div>
      <div className="space-y-1">
        <label htmlFor={`aluno-zap-${sufixo}`} className="font-medium">WhatsApp (opcional)</label>
        <input id={`aluno-zap-${sufixo}`} className={classeCampo} inputMode="tel" autoComplete="off"
          placeholder="(11) 91234-5678" value={v.whatsapp}
          onChange={(e) => setV({ ...v, whatsapp: mascararWhatsapp(e.target.value, v.whatsapp) })} />
      </div>
      <div className="space-y-1">
        <label htmlFor={`aluno-obs-${sufixo}`} className="font-medium">Observações (opcional)</label>
        <textarea id={`aluno-obs-${sufixo}`} className={classeCampo} rows={2} maxLength={500} value={v.obs}
          onChange={(e) => setV({ ...v, obs: e.target.value })} />
      </div>
      <Erro texto={erro} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={classeBotao} disabled={pendente}>{pendente ? "Salvando..." : rotulo}</button>
        {aoCancelar && <button type="button" className={classeBotaoSecundario} onClick={aoCancelar}>Cancelar</button>}
      </div>
    </form>
  );
}

export default function ListaAlunos({ alunos, noLimite }: { alunos: AlunoDaLista[]; noLimite: boolean }) {
  const hidratado = useHidratado();
  const router = useRouter();
  const [aba, setAba] = useState<"ativos" | "arquivados">("ativos");
  const [busca, setBusca] = useState("");
  const [editando, setEditando] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [, comecar] = useTransition();

  async function enviar(acao: () => Promise<{ erro?: string }>) {
    const r = await acao();
    if (!r.erro) router.refresh();
    return r;
  }

  function arquivar(a: AlunoDaLista) {
    setErros((e) => ({ ...e, [a.id]: "" }));
    comecar(async () => {
      const r = await arquivarAluno(a.id, !a.arquivado);
      if (r.erro) setErros((e) => ({ ...e, [a.id]: r.erro! }));
      else router.refresh();
    });
  }

  const ativos = alunos.filter((a) => !a.arquivado).length;
  const arquivados = alunos.length - ativos;
  const termo = busca.trim().toLowerCase();
  const visiveis = alunos.filter((a) => a.arquivado === (aba === "arquivados") && a.nome.toLowerCase().includes(termo));
  const abaClasse = (ativa: boolean) =>
    `min-h-11 flex-1 rounded-lg border px-4 py-2 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 ${
      ativa ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-400 hover:bg-zinc-100"
    }`;

  return (
    <div data-hidratado={String(hidratado)} className="space-y-6">
      {!noLimite && (
        <div className="space-y-3 rounded-xl border border-zinc-300 p-4">
          <h2 className="text-lg font-semibold">Novo aluno</h2>
          <FormAluno inicial={VAZIO} rotulo="Adicionar" aoEnviar={(v) => enviar(() => criarAluno(v))} />
        </div>
      )}

      <div className="space-y-3">
        <div role="group" aria-label="Situação dos alunos" className="flex gap-2">
          <button type="button" aria-pressed={aba === "ativos"} className={abaClasse(aba === "ativos")} onClick={() => setAba("ativos")}>
            Ativos ({ativos})
          </button>
          <button type="button" aria-pressed={aba === "arquivados"} className={abaClasse(aba === "arquivados")} onClick={() => setAba("arquivados")}>
            Arquivados ({arquivados})
          </button>
        </div>
        <div className="space-y-1">
          <label htmlFor="aluno-busca" className="font-medium">Buscar por nome</label>
          <input id="aluno-busca" type="search" className={classeCampo} value={busca} autoComplete="off"
            onChange={(e) => setBusca(e.target.value)} />
        </div>
      </div>

      {visiveis.length === 0 ? (
        <p className="text-zinc-600">
          {alunos.length === 0 ? "Você ainda não cadastrou alunos."
            : termo ? "Nenhum aluno com esse nome."
            : aba === "ativos" ? "Nenhum aluno ativo." : "Nenhum aluno arquivado."}
        </p>
      ) : (
        <ul className="space-y-3">
          {visiveis.map((a) => {
            const bloqueado = !a.liberado && !a.arquivado;
            const zap = bloqueado ? null : linkWhatsapp(a.whatsapp);
            return (
              <li key={`${a.id}-${a.nome}-${a.whatsapp}-${a.obs}`} data-testid="aluno"
                className="space-y-2 rounded-xl border border-zinc-300 p-4">
                {editando === a.id ? (
                  <FormAluno inicial={{ nome: a.nome, whatsapp: mascararWhatsapp(a.whatsapp), obs: a.obs }} rotulo="Salvar"
                    aoEnviar={async (v) => { const r = await enviar(() => salvarAluno(a.id, v)); if (!r.erro) setEditando(null); return r; }}
                    aoCancelar={() => setEditando(null)} />
                ) : (
                  <>
                    {bloqueado && (
                      <p className="inline-block rounded bg-red-100 px-2 py-1 text-sm font-medium text-red-800">
                        Bloqueado: acima do limite
                      </p>
                    )}
                    <p className="text-lg font-semibold">{a.nome}</p>
                    {a.whatsapp && <p className="text-zinc-700">{mascararWhatsapp(a.whatsapp)}</p>}
                    {a.obs && <p className="text-sm text-zinc-600">{a.obs}</p>}
                    <div className="flex flex-wrap gap-2">
                      {zap && (
                        <a href={zap} target="_blank" rel="noopener noreferrer" className={`${classeBotaoSecundario} inline-block`}
                          aria-label={`WhatsApp de ${a.nome}`}>WhatsApp</a>
                      )}
                      {!bloqueado && (
                        <button type="button" className={classeBotaoSecundario} onClick={() => setEditando(a.id)} aria-label={`Editar ${a.nome}`}>Editar</button>
                      )}
                      <button type="button" className={classeBotaoSecundario} onClick={() => arquivar(a)}
                        aria-label={`${a.arquivado ? "Desarquivar" : "Arquivar"} ${a.nome}`}>
                        {a.arquivado ? "Desarquivar" : "Arquivar"}
                      </button>
                    </div>
                    <Erro texto={erros[a.id]} />
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
