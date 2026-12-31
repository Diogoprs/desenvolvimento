"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { classeBotao, classeBotaoSecundario, classeCampo, Dica } from "@/components/ui";
import { salvarTreino } from "../actions";
import { useHidratado } from "@/lib/hidratado";

export type ExercicioEd = { nome: string; series: string; repeticoes: string; tempo: string; descanso: string; obs: string };
export type DiaEd = { nome: string; exercicios: ExercicioEd[] };
export type TreinoEd = { titulo: string; objetivo: string; nivel: string; descricao: string; dias: DiaEd[]; rascunho: boolean };

const novoExercicio = (): ExercicioEd => ({ nome: "", series: "3", repeticoes: "", tempo: "", descanso: "", obs: "" });

function mover<T>(lista: T[], i: number, j: number): T[] {
  if (j < 0 || j >= lista.length) return lista;
  const c = [...lista];
  [c[i], c[j]] = [c[j], c[i]];
  return c;
}

export default function EditorTreino({ id, inicial }: { id: string; inicial: TreinoEd }) {
  const hidratado = useHidratado();
  const router = useRouter();
  const [t, setT] = useState(inicial);
  const [erros, setErros] = useState<string[]>([]);
  const [ok, setOk] = useState("");
  const [pendente, comecar] = useTransition();

  const mudarDia = (i: number, f: (d: DiaEd) => DiaEd) =>
    setT((a) => ({ ...a, dias: a.dias.map((d, k) => (k === i ? f(d) : d)) }));
  const mudarEx = (i: number, j: number, campo: keyof ExercicioEd, v: string) =>
    mudarDia(i, (d) => ({ ...d, exercicios: d.exercicios.map((e, k) => (k === j ? { ...e, [campo]: v } : e)) }));

  function salvar(publicar: boolean) {
    setErros([]);
    setOk("");
    const { rascunho, ...dados } = t;
    void rascunho;
    comecar(async () => {
      const r = await salvarTreino(id, dados, publicar);
      if (r.erro) {
        setErros(r.erros ?? [r.erro]);
        return;
      }
      setT((a) => ({ ...a, rascunho: !publicar }));
      setOk(publicar ? "Treino publicado." : "Rascunho salvo.");
      router.refresh();
    });
  }

  return (
    <div data-hidratado={String(hidratado)} className="space-y-8">
      <p className="text-sm font-medium" data-testid="situacao">{t.rascunho ? "Rascunho" : "Publicado"}</p>

      <div className="space-y-4">
        <div className="space-y-1">
          <label htmlFor="titulo" className="font-medium">Título</label>
          <input id="titulo" className={classeCampo} value={t.titulo} maxLength={160}
            onChange={(e) => setT({ ...t, titulo: e.target.value })} />
        </div>
        <div className="space-y-1">
          <label htmlFor="objetivo" className="font-medium">Objetivo (opcional)</label>
          <input id="objetivo" className={classeCampo} value={t.objetivo} maxLength={200}
            onChange={(e) => setT({ ...t, objetivo: e.target.value })} placeholder="Ex.: Ganhar condicionamento" />
        </div>
        <div className="space-y-1">
          <label htmlFor="nivel" className="font-medium">Nível</label>
          <select id="nivel" className={classeCampo} value={t.nivel} onChange={(e) => setT({ ...t, nivel: e.target.value })}>
            <option value="">Não informar</option>
            <option value="iniciante">Iniciante</option>
            <option value="intermediario">Intermediário</option>
            <option value="avancado">Avançado</option>
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="descricao" className="font-medium">Descrição (opcional)</label>
          <textarea id="descricao" className={`${classeCampo} min-h-24`} value={t.descricao} maxLength={2000}
            onChange={(e) => setT({ ...t, descricao: e.target.value })} />
        </div>
      </div>

      <section className="space-y-4" aria-labelledby="dias">
        <h2 id="dias" className="text-2xl font-semibold">Dias de treino</h2>
        {t.dias.length === 0 && <p className="text-zinc-600">Nenhum dia ainda. Adicione o Treino A.</p>}
        {t.dias.map((d, i) => (
          <div key={i} data-testid={`dia-${i}`} className="space-y-4 rounded-xl border border-zinc-300 p-4">
            <div className="space-y-1">
              <label htmlFor={`dia-nome-${i}`} className="font-medium">Nome do dia</label>
              <input id={`dia-nome-${i}`} className={classeCampo} value={d.nome} maxLength={80}
                onChange={(e) => mudarDia(i, (x) => ({ ...x, nome: e.target.value }))} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={classeBotaoSecundario} disabled={i === 0}
                onClick={() => setT({ ...t, dias: mover(t.dias, i, i - 1) })} aria-label={`Subir ${d.nome || "dia"}`}>Subir dia</button>
              <button type="button" className={classeBotaoSecundario} disabled={i === t.dias.length - 1}
                onClick={() => setT({ ...t, dias: mover(t.dias, i, i + 1) })} aria-label={`Descer ${d.nome || "dia"}`}>Descer dia</button>
              <button type="button" className={classeBotaoSecundario}
                onClick={() => setT({ ...t, dias: t.dias.filter((_, k) => k !== i) })} aria-label={`Remover ${d.nome || "dia"}`}>Remover dia</button>
            </div>

            <ul className="space-y-4">
              {d.exercicios.map((e, j) => (
                <li key={j} data-testid={`exercicio-${i}-${j}`} className="space-y-3 rounded-lg bg-zinc-50 p-3">
                  <div className="space-y-1">
                    <label htmlFor={`ex-nome-${i}-${j}`} className="font-medium">Exercício</label>
                    <input id={`ex-nome-${i}-${j}`} className={classeCampo} value={e.nome} maxLength={120}
                      onChange={(ev) => mudarEx(i, j, "nome", ev.target.value)} placeholder="Ex.: Agachamento" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label htmlFor={`ex-series-${i}-${j}`} className="font-medium">Séries</label>
                      <input id={`ex-series-${i}-${j}`} className={classeCampo} inputMode="numeric" value={e.series}
                        onChange={(ev) => mudarEx(i, j, "series", ev.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor={`ex-rep-${i}-${j}`} className="font-medium">Repetições</label>
                      <input id={`ex-rep-${i}-${j}`} className={classeCampo} value={e.repeticoes} maxLength={40}
                        onChange={(ev) => mudarEx(i, j, "repeticoes", ev.target.value)} placeholder="12" />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor={`ex-tempo-${i}-${j}`} className="font-medium">Tempo</label>
                      <input id={`ex-tempo-${i}-${j}`} className={classeCampo} value={e.tempo} maxLength={40}
                        onChange={(ev) => mudarEx(i, j, "tempo", ev.target.value)} placeholder="30s" />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor={`ex-desc-${i}-${j}`} className="font-medium">Descanso</label>
                      <input id={`ex-desc-${i}-${j}`} className={classeCampo} value={e.descanso} maxLength={40}
                        onChange={(ev) => mudarEx(i, j, "descanso", ev.target.value)} placeholder="60s" />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor={`ex-obs-${i}-${j}`} className="font-medium">Observações</label>
                    <input id={`ex-obs-${i}-${j}`} className={classeCampo} value={e.obs} maxLength={300}
                      onChange={(ev) => mudarEx(i, j, "obs", ev.target.value)} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={classeBotaoSecundario} disabled={j === 0}
                      onClick={() => mudarDia(i, (x) => ({ ...x, exercicios: mover(x.exercicios, j, j - 1) }))}
                      aria-label={`Subir exercício ${j + 1} de ${d.nome || "dia"}`}>Subir</button>
                    <button type="button" className={classeBotaoSecundario} disabled={j === d.exercicios.length - 1}
                      onClick={() => mudarDia(i, (x) => ({ ...x, exercicios: mover(x.exercicios, j, j + 1) }))}
                      aria-label={`Descer exercício ${j + 1} de ${d.nome || "dia"}`}>Descer</button>
                    <button type="button" className={classeBotaoSecundario}
                      onClick={() => mudarDia(i, (x) => ({ ...x, exercicios: x.exercicios.filter((_, k) => k !== j) }))}
                      aria-label={`Remover exercício ${j + 1} de ${d.nome || "dia"}`}>Remover</button>
                  </div>
                </li>
              ))}
            </ul>
            <button type="button" className={classeBotaoSecundario}
              onClick={() => mudarDia(i, (x) => ({ ...x, exercicios: [...x.exercicios, novoExercicio()] }))}
              aria-label={`Adicionar exercício em ${d.nome || "dia"}`}>Adicionar exercício</button>
          </div>
        ))}
        <button type="button" className={classeBotaoSecundario}
          onClick={() => setT({ ...t, dias: [...t.dias, { nome: `Treino ${String.fromCharCode(65 + (t.dias.length % 26))}`, exercicios: [] }] })}>
          Adicionar dia
        </button>
      </section>

      <div className="space-y-3">
        {erros.length > 0 && (
          <ul role="alert" className="list-disc space-y-1 pl-5 text-sm text-red-700">
            {erros.map((m) => <li key={m}>{m}</li>)}
          </ul>
        )}
        {ok && <p role="status" className="font-medium text-green-800">{ok}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={classeBotaoSecundario} disabled={pendente} onClick={() => salvar(false)}>
            {t.rascunho ? "Salvar rascunho" : "Voltar para rascunho"}
          </button>
          <button type="button" className={classeBotao} disabled={pendente} onClick={() => salvar(true)}>
            {t.rascunho ? "Publicar" : "Salvar alterações"}
          </button>
        </div>
        <Dica>Para publicar, cada dia precisa de pelo menos um exercício.</Dica>
      </div>
    </div>
  );
}
