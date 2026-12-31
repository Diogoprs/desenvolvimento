"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { classeBotao, classeBotaoSecundario, classeCampo, Dica, Erro } from "@/components/ui";
import { nomeDia, nomeDiaCurto } from "@/lib/agenda/tempo";
import { useHidratado } from "@/lib/hidratado";
import { apagarBloqueio, apagarHorario, criarBloqueio, criarHorarios } from "../actions";

type Horario = { id: string; dia: number; inicio: string; fim: string };
type Bloqueio = { id: string; de: string; ate: string; motivo: string };
const ORDEM = [1, 2, 3, 4, 5, 6, 0];

export default function Horarios({ horarios, bloqueios }: { horarios: Horario[]; bloqueios: Bloqueio[] }) {
  const hidratado = useHidratado();
  const router = useRouter();
  const [dias, setDias] = useState<number[]>([]);
  const [inicio, setInicio] = useState("06:00");
  const [fim, setFim] = useState("12:00");
  const [bl, setBl] = useState({ dataInicio: "", horaInicio: "08:00", dataFim: "", horaFim: "18:00", motivo: "" });
  const [erroH, setErroH] = useState("");
  const [erroB, setErroB] = useState("");
  const [pendente, comecar] = useTransition();

  function adicionarHorarios(ev: React.FormEvent) {
    ev.preventDefault();
    setErroH("");
    comecar(async () => {
      const r = await criarHorarios({ dias, inicio, fim });
      if (r.erro) setErroH(r.erro);
      else { setDias([]); router.refresh(); }
    });
  }
  function remover(acao: () => Promise<{ erro?: string }>, setErro: (s: string) => void) {
    setErro("");
    comecar(async () => {
      const r = await acao();
      if (r.erro) setErro(r.erro); else router.refresh();
    });
  }
  function adicionarBloqueio(ev: React.FormEvent) {
    ev.preventDefault();
    setErroB("");
    comecar(async () => {
      const r = await criarBloqueio(bl);
      if (r.erro) setErroB(r.erro);
      else { setBl({ ...bl, motivo: "" }); router.refresh(); }
    });
  }

  return (
    <div data-hidratado={hidratado} className="space-y-10">
      <section className="space-y-4" aria-labelledby="t-atendimento">
        <h2 id="t-atendimento" className="text-xl font-semibold">Quando você atende</h2>
        {horarios.length === 0 ? (
          <Dica>Você ainda não cadastrou horários. Sem eles, a agenda não mostra horários livres.</Dica>
        ) : (
          <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-300">
            {[...horarios].sort((a, b) => ORDEM.indexOf(a.dia) - ORDEM.indexOf(b.dia) || a.inicio.localeCompare(b.inicio)).map((h) => (
              <li key={h.id} data-testid="horario" className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="capitalize">{nomeDia(h.dia)}, {h.inicio} às {h.fim}</span>
                <button type="button" className={classeBotaoSecundario} disabled={pendente}
                  aria-label={`Remover ${nomeDia(h.dia)} ${h.inicio} às ${h.fim}`}
                  onClick={() => remover(() => apagarHorario(h.id), setErroH)}>Remover</button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={adicionarHorarios} className="space-y-3 rounded-lg border border-zinc-300 p-3" noValidate>
          <fieldset className="space-y-2">
            <legend className="font-medium">Dias da semana</legend>
            <div className="flex flex-wrap gap-2">
              {ORDEM.map((d) => (
                <label key={d} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-zinc-400 px-3 capitalize has-[:checked]:bg-zinc-900 has-[:checked]:text-white">
                  <input type="checkbox" className="size-4" checked={dias.includes(d)}
                    onChange={(e) => setDias(e.target.checked ? [...dias, d] : dias.filter((x) => x !== d))} />
                  {nomeDiaCurto(d)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="atend-inicio" className="font-medium">Das</label>
              <input id="atend-inicio" type="time" className={classeCampo} value={inicio} onChange={(e) => setInicio(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label htmlFor="atend-fim" className="font-medium">Até as</label>
              <input id="atend-fim" type="time" className={classeCampo} value={fim} onChange={(e) => setFim(e.target.value)} />
            </div>
          </div>
          <Erro texto={erroH} />
          <button type="submit" className={classeBotao} disabled={pendente}>Adicionar horário</button>
        </form>
      </section>

      <section className="space-y-4" aria-labelledby="t-bloqueios">
        <h2 id="t-bloqueios" className="text-xl font-semibold">Quando você não atende</h2>
        <Dica>Férias, consulta, feriado. Esses períodos não aparecem como horários livres.</Dica>
        {bloqueios.length > 0 && (
          <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-300">
            {bloqueios.map((b) => (
              <li key={b.id} data-testid="bloqueio" className="flex items-center justify-between gap-3 px-3 py-2">
                <span>{b.de} até {b.ate}{b.motivo ? ` (${b.motivo})` : ""}</span>
                <button type="button" className={classeBotaoSecundario} disabled={pendente}
                  aria-label={`Remover bloqueio de ${b.de}`}
                  onClick={() => remover(() => apagarBloqueio(b.id), setErroB)}>Remover</button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={adicionarBloqueio} className="space-y-3 rounded-lg border border-zinc-300 p-3" noValidate>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="bl-di" className="font-medium">Começa no dia</label>
              <input id="bl-di" type="date" className={classeCampo} value={bl.dataInicio} onChange={(e) => setBl({ ...bl, dataInicio: e.target.value })} />
            </div>
            <div className="space-y-1">
              <label htmlFor="bl-hi" className="font-medium">Hora de início</label>
              <input id="bl-hi" type="time" className={classeCampo} value={bl.horaInicio} onChange={(e) => setBl({ ...bl, horaInicio: e.target.value })} />
            </div>
            <div className="space-y-1">
              <label htmlFor="bl-df" className="font-medium">Termina no dia</label>
              <input id="bl-df" type="date" className={classeCampo} value={bl.dataFim} onChange={(e) => setBl({ ...bl, dataFim: e.target.value })} />
            </div>
            <div className="space-y-1">
              <label htmlFor="bl-hf" className="font-medium">Hora de fim</label>
              <input id="bl-hf" type="time" className={classeCampo} value={bl.horaFim} onChange={(e) => setBl({ ...bl, horaFim: e.target.value })} />
            </div>
          </div>
          <div className="space-y-1">
            <label htmlFor="bl-motivo" className="font-medium">Motivo (opcional)</label>
            <input id="bl-motivo" className={classeCampo} maxLength={160} value={bl.motivo} onChange={(e) => setBl({ ...bl, motivo: e.target.value })} />
          </div>
          <Erro texto={erroB} />
          <button type="submit" className={classeBotao} disabled={pendente}>Adicionar bloqueio</button>
        </form>
      </section>
    </div>
  );
}
