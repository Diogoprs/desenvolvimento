"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { classeBotao, classeBotaoSecundario, classeCampo, Erro } from "@/components/ui";
import { foraDoAtendimento, type Regra } from "@/lib/agenda/horarios-livres";
import { instanteLocal, nomeDiaCurto } from "@/lib/agenda/tempo";
import { useHidratado } from "@/lib/hidratado";
import { alterarAula, alterarSerie, cancelarAula, cancelarSerie } from "./actions";

export type AulaDaAgenda = {
  id: string; serieId: string | null; diasSerie: number[]; status: string;
  data: string; hora: string; horaFim: string; duracaoMin: number;
  alunos: string[]; tipo: string; local: string; vagas: number; obs: string;
};

const AVISO_FORA = "Este horário está fora do seu atendimento. Marcar mesmo assim?";
const ORDEM_DIAS = [1, 2, 3, 4, 5, 6, 0];
const ROTULO_STATUS: Record<string, string> = { cancelada: "Cancelada", concluida: "Concluída", faltou: "Faltou" };

export default function AulaCartao({ aula, regras = [] }: { aula: AulaDaAgenda; regras?: Regra[] }) {
  const hidratado = useHidratado();
  const router = useRouter();
  const [aberta, setAberta] = useState(false);
  const [modo, setModo] = useState<"nada" | "cancelar" | "alterar">("nada");
  const [d, setD] = useState(aula.data);
  const [h, setH] = useState(aula.hora);
  const [dur, setDur] = useState(String(aula.duracaoMin));
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [motivo, setMotivo] = useState("");
  const [resultado, setResultado] = useState("");
  // Passo de confirmação: "so-esta" (só o aviso de fora do atendimento) ou "serie" (alcance + aviso)
  const [confirma, setConfirma] = useState<null | "so-esta" | "serie">(null);
  const titulo = useRef<HTMLParagraphElement>(null);
  const botaoAcoes = useRef<HTMLButtonElement>(null);
  const modoAnterior = useRef(modo);
  const [pendente, comecar] = useTransition();
  const marcada = aula.status === "marcada";
  const emSerie = aula.serieId !== null;

  // Foco: ao trocar o botão por um painel (ou voltar), o foco vai para o título do painel / o primeiro botão.
  useEffect(() => {
    if (modo !== "nada") titulo.current?.focus();
    else if (modoAnterior.current !== "nada") botaoAcoes.current?.focus();
    modoAnterior.current = modo;
  }, [modo, confirma]);

  function rodar(acao: () => Promise<{ erro?: string; conflitos?: string[]; criadas?: number; canceladas?: number }>) {
    setErro("");
    setAviso("");
    setResultado("");
    comecar(async () => {
      const r = await acao();
      if (r.erro) { setErro(r.erro); setConfirma(null); return; }
      setConfirma(null);
      if (r.canceladas !== undefined) {
        setResultado(r.canceladas === 1 ? "1 aula cancelada." : `${r.canceladas} aulas canceladas.`);
        setModo("nada");
      } else if (r.criadas !== undefined) {
        const n = r.conflitos?.length ?? 0;
        setResultado(`${r.criadas === 1 ? "1 aula criada" : `${r.criadas} aulas criadas`} no novo horário.${n > 0 ? ` ${n} não couberam por choque de horário.` : ""}`);
        setModo("nada");
      } else { setAberta(false); setModo("nada"); }
      router.refresh();
    });
  }

  const duracaoNum = Number(dur);
  const diasTexto = ORDEM_DIAS.filter((x) => aula.diasSerie.includes(x)).map(nomeDiaCurto).join(", ");
  const dataBR = aula.data.split("-").reverse().slice(0, 2).join("/");
  const textoAlcance = `Isso vale para todas as aulas desta série (${diasTexto}) a partir de ${dataBR}.`;
  const foraAlteracao = (() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{2}:\d{2}$/.test(h) || !(duracaoNum > 0)) return false;
    const ini = instanteLocal(d, h);
    return foraDoAtendimento(ini, new Date(ini.getTime() + duracaoNum * 60000), regras);
  })();

  /** Muda o horário: pede confirmação quando cai fora do atendimento ou quando vale para a série. */
  function pedirAlterar(escopo: "so-esta" | "serie") {
    if (escopo === "serie" || foraAlteracao) { setConfirma(escopo); return; }
    rodar(() => alterarAula(aula.id, d, h, duracaoNum));
  }
  function confirmarAlterar() {
    if (confirma === "serie") rodar(() => alterarSerie(aula.serieId!, aula.data, h, duracaoNum));
    else rodar(() => alterarAula(aula.id, d, h, duracaoNum));
  }

  const nomes = aula.alunos.length > 0 ? aula.alunos.join(", ") : "Sem aluno";
  return (
    <div data-hidratado={hidratado} data-testid="aula" data-status={aula.status}
      className={`rounded-lg border p-3 ${marcada ? "border-zinc-400 bg-white" : "border-zinc-300 bg-zinc-100 text-zinc-600"}`}>
      <button type="button" aria-expanded={aberta} onClick={() => setAberta(!aberta)}
        className="min-h-11 w-full text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900">
        <span className="block font-semibold">{aula.hora} às {aula.horaFim}</span>
        <span className={`block ${marcada ? "" : "line-through"}`}>{nomes}</span>
        <span className="block text-sm text-zinc-600">
          {[aula.tipo, aula.local, aula.vagas > 1 ? `${aula.alunos.length}/${aula.vagas} vagas` : "", emSerie ? "Toda semana" : ""].filter(Boolean).join(" · ")}
        </span>
        {!marcada && <span className="mt-1 inline-block rounded bg-zinc-200 px-2 py-0.5 text-sm font-medium">{ROTULO_STATUS[aula.status] ?? aula.status}</span>}
      </button>

      {aberta && (
        <div className="mt-3 space-y-3 border-t border-zinc-200 pt-3">
          {aula.obs && <p className="text-sm">{aula.obs}</p>}
          {!marcada && <p className="text-sm">Esta aula não pode mais ser alterada.</p>}

          {marcada && modo === "nada" && (
            <div className="flex flex-wrap gap-2">
              <button type="button" ref={botaoAcoes} className={classeBotaoSecundario} onClick={() => setModo("alterar")}>Mudar horário</button>
              <button type="button" className={classeBotaoSecundario} onClick={() => setModo("cancelar")}>Cancelar aula</button>
            </div>
          )}

          {marcada && modo === "cancelar" && confirma === null && (
            <div className="space-y-2" role="group" aria-label="Cancelar aula">
              <p ref={titulo} tabIndex={-1} className="font-medium outline-none">{emSerie ? "Esta aula se repete toda semana. O que cancelar?" : "Cancelar esta aula?"}</p>
              <div className="space-y-1">
                <label htmlFor={`mot-${aula.id}`} className="text-sm font-medium">Motivo (opcional)</label>
                <input id={`mot-${aula.id}`} type="text" maxLength={200} className={classeCampo} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
              </div>
              <div className="flex flex-wrap gap-2">
                {emSerie ? (
                  <>
                    <button type="button" className={classeBotao} disabled={pendente} onClick={() => rodar(() => cancelarAula(aula.id, motivo))}>Só esta aula</button>
                    <button type="button" className={classeBotao} disabled={pendente} onClick={() => setConfirma("serie")}>Esta e as próximas</button>
                  </>
                ) : (
                  <button type="button" className={classeBotao} disabled={pendente} onClick={() => rodar(() => cancelarAula(aula.id, motivo))}>Sim, cancelar</button>
                )}
                <button type="button" className={classeBotaoSecundario} onClick={() => setModo("nada")}>Voltar</button>
              </div>
            </div>
          )}

          {marcada && modo === "cancelar" && confirma === "serie" && (
            <div className="space-y-2 rounded-lg border border-amber-600 bg-amber-50 p-3" role="group" aria-label="Confirmar cancelamento da série">
              <p ref={titulo} tabIndex={-1} className="font-medium text-amber-900 outline-none">{textoAlcance} Não dá para desfazer.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={classeBotao} disabled={pendente} onClick={() => rodar(() => cancelarSerie(aula.serieId!, aula.data, motivo))}>Cancelar as próximas</button>
                <button type="button" className={classeBotaoSecundario} onClick={() => setConfirma(null)}>Voltar</button>
              </div>
            </div>
          )}

          {marcada && modo === "alterar" && confirma === null && (
            <div className="space-y-3" role="group" aria-label="Mudar horário">
              <p ref={titulo} tabIndex={-1} className="font-medium outline-none">Mudar horário</p>
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <label htmlFor={`alt-d-${aula.id}`} className="text-sm font-medium">Dia</label>
                  <input id={`alt-d-${aula.id}`} type="date" className={classeCampo} value={d} onChange={(e) => setD(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <label htmlFor={`alt-h-${aula.id}`} className="text-sm font-medium">Hora</label>
                  <input id={`alt-h-${aula.id}`} type="time" className={classeCampo} value={h} onChange={(e) => setH(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <label htmlFor={`alt-m-${aula.id}`} className="text-sm font-medium">Minutos</label>
                  <input id={`alt-m-${aula.id}`} type="number" inputMode="numeric" min={10} className={classeCampo} value={dur} onChange={(e) => setDur(e.target.value)} />
                </div>
              </div>
              {emSerie && <p className="text-sm text-zinc-600">Para &quot;Esta e as próximas&quot;, mudam só a hora e a duração.</p>}
              <div className="flex flex-wrap gap-2">
                {emSerie ? (
                  <>
                    <button type="button" className={classeBotao} disabled={pendente} onClick={() => pedirAlterar("so-esta")}>Só esta aula</button>
                    <button type="button" className={classeBotao} disabled={pendente} onClick={() => pedirAlterar("serie")}>Esta e as próximas</button>
                  </>
                ) : (
                  <button type="button" className={classeBotao} disabled={pendente} onClick={() => pedirAlterar("so-esta")}>Salvar</button>
                )}
                <button type="button" className={classeBotaoSecundario} onClick={() => setModo("nada")}>Voltar</button>
              </div>
            </div>
          )}

          {marcada && modo === "alterar" && confirma !== null && (
            <div className="space-y-2 rounded-lg border border-amber-600 bg-amber-50 p-3" role="group" aria-label="Confirmar mudança de horário">
              <p ref={titulo} tabIndex={-1} className="font-medium text-amber-900 outline-none">
                {confirma === "serie" ? textoAlcance : ""}{confirma === "serie" && foraAlteracao ? " " : ""}{foraAlteracao ? AVISO_FORA : ""}
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={classeBotao} disabled={pendente} onClick={confirmarAlterar}>Confirmar</button>
                <button type="button" className={classeBotaoSecundario} onClick={() => setConfirma(null)}>Voltar</button>
              </div>
            </div>
          )}
          <Erro texto={erro} />
          {aviso && <p role="status" className="text-sm text-amber-800">{aviso}</p>}
          {resultado && <p role="status" data-testid="resultado" className="font-medium">{resultado}</p>}
        </div>
      )}
    </div>
  );
}
