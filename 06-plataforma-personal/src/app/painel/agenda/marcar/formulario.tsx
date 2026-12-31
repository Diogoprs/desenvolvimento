"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { classeBotao, classeBotaoSecundario, classeCampo, Dica, Erro } from "@/components/ui";
import { foraDoAtendimento, type Regra } from "@/lib/agenda/horarios-livres";
import { ajustarDuracaoAvulsa, DURACAO_MAX_AVULSA, DURACAO_MIN_AVULSA } from "@/lib/agenda/aula-avulsa";
import { dataLocal, diaSemanaDeData, instanteLocal, nomeDiaCurto, paraHoraLocal, somarDias } from "@/lib/agenda/tempo";
import { useHidratado } from "@/lib/hidratado";
import { criarSerie, marcarAula } from "../actions";

type Props = {
  inicial: { data: string; hora: string; duracao: number };
  alunos: { id: string; nome: string }[];
  tipos: { id: string; nome: string; duracao: number | null }[];
  academias: string[];
  regras: Regra[];
  /** Último dia para uma aula avulsa (hoje + 366, calculado no servidor). */
  dataMaxima: string;
};
const ORDEM = [1, 2, 3, 4, 5, 6, 0];
const OUTRO = "__outro";
const AVISO_FORA = "Este horário está fora do seu atendimento. Marcar mesmo assim?";

export default function FormularioAula({ inicial, alunos, tipos, academias, regras, dataMaxima }: Props) {
  const hidratado = useHidratado();
  const router = useRouter();
  const [busca, setBusca] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const [data, setData] = useState(inicial.data);
  const [hora, setHora] = useState(inicial.hora);
  const [dur, setDur] = useState(String(inicial.duracao));
  const [tipoId, setTipoId] = useState("");
  const [localSel, setLocalSel] = useState("");
  const [localTexto, setLocalTexto] = useState("");
  const [vagas, setVagas] = useState("1");
  const [obs, setObs] = useState("");
  const [repetir, setRepetir] = useState(false);
  const [dias, setDias] = useState<number[]>([]);
  const [fim, setFim] = useState("");
  const [erro, setErro] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const [resultado, setResultado] = useState<{ criadas: number; conflitos: string[] } | null>(null);
  const [pendente, comecar] = useTransition();
  const avisoRef = useRef<HTMLParagraphElement>(null);
  const resultadoRef = useRef<HTMLParagraphElement>(null);
  // O botão "Marcar aula" some quando o aviso aparece: leva o foco para o aviso (e para o resultado da série).
  useEffect(() => { if (confirmar) avisoRef.current?.focus(); }, [confirmar]);
  useEffect(() => { if (resultado) resultadoRef.current?.focus(); }, [resultado]);

  const visiveis = alunos.filter((a) => a.nome.toLowerCase().includes(busca.trim().toLowerCase()));
  const local = localSel === OUTRO ? localTexto.trim() : localSel;

  function escolherTipo(id: string) {
    setTipoId(id);
    const t = tipos.find((x) => x.id === id);
    if (t?.duracao) setDur(String(repetir ? t.duracao : ajustarDuracaoAvulsa(t.duracao)));
  }
  function alternarRepetir(v: boolean) {
    setRepetir(v);
    if (v && dias.length === 0 && /^\d{4}-\d{2}-\d{2}$/.test(data)) setDias([diaSemanaDeData(data)]);
  }

  /** Verdadeiro se alguma aula que será criada cai fora do atendimento (checagem só da tela). */
  function algumaFora(): boolean {
    const d = Number(dur);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !/^\d{2}:\d{2}$/.test(hora) || !(d > 0)) return false;
    const datas = repetir
      ? dias.map((dia) => { const delta = (dia - diaSemanaDeData(data) + 7) % 7; return somarDias(data, delta); })
      : [data];
    return datas.some((dt) => {
      const ini = instanteLocal(dt, hora);
      return foraDoAtendimento(ini, new Date(ini.getTime() + d * 60000), regras);
    });
  }

  function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    setErro("");
    if (!confirmar && algumaFora()) { setConfirmar(true); return; }
    gravar();
  }

  function gravar() {
    setErro("");
    const base = {
      data, hora, duracao_min: Number(dur), vagas: Number(vagas),
      tipo_treino_id: tipoId || null, local: local || null, obs: obs.trim() || null, alunos: sel,
    };
    comecar(async () => {
      if (repetir) {
        const r = await criarSerie({ ...base, dias_semana: dias, fim: fim || null });
        if (r.erro) { setErro(r.erro); setConfirmar(false); return; }
        setConfirmar(false);
        setResultado({ criadas: r.criadas ?? 0, conflitos: r.conflitos ?? [] });
      } else {
        const r = await marcarAula(base);
        if (r.erro) { setErro(r.erro); setConfirmar(false); return; }
        router.push(`/painel/agenda?data=${data}`);
      }
    });
  }

  if (resultado) {
    return (
      <div data-hidratado={hidratado} className="space-y-4" role="status">
        <p ref={resultadoRef} tabIndex={-1} className="text-lg font-semibold outline-none">
          {resultado.criadas === 1 ? "1 aula criada." : `${resultado.criadas} aulas criadas.`}
        </p>
        {resultado.conflitos.length > 0 && (
          <div>
            <p className="font-medium">Estas aulas não foram criadas porque já havia outra aula no horário:</p>
            <ul className="list-disc pl-6">
              {resultado.conflitos.map((c) => {
                const d = new Date(c);
                return <li key={c} data-testid="conflito">{dataLocal(d).split("-").reverse().join("/")} às {paraHoraLocal(d)}</li>;
              })}
            </ul>
          </div>
        )}
        <Link href={`/painel/agenda?data=${data}&visao=semana`} className={`${classeBotao} inline-block`}>Ver a agenda</Link>
      </div>
    );
  }

  return (
    <form data-hidratado={hidratado} onSubmit={enviar} className="space-y-6" noValidate>
      <fieldset className="space-y-2">
        <legend className="font-medium">Alunos (opcional)</legend>
        {alunos.length === 0 ? (
          <Dica>Você ainda não tem alunos ativos. <Link href="/painel/alunos" className="underline">Cadastrar aluno</Link></Dica>
        ) : (
          <>
            <label htmlFor="busca-aluno" className="sr-only">Buscar aluno</label>
            <input id="busca-aluno" className={classeCampo} placeholder="Buscar aluno" autoComplete="off"
              value={busca} onChange={(e) => setBusca(e.target.value)} />
            <ul className="max-h-56 divide-y divide-zinc-200 overflow-auto rounded-lg border border-zinc-300">
              {visiveis.map((a) => (
                <li key={a.id}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3">
                    <input type="checkbox" className="size-5" checked={sel.includes(a.id)}
                      onChange={(e) => setSel(e.target.checked ? [...sel, a.id] : sel.filter((x) => x !== a.id))} />
                    {a.nome}
                  </label>
                </li>
              ))}
              {visiveis.length === 0 && <li className="px-3 py-2 text-zinc-600">Nenhum aluno com esse nome.</li>}
            </ul>
            <Dica>{sel.length === 0 ? "Nenhum aluno escolhido." : `${sel.length} aluno(s) escolhido(s).`}</Dica>
          </>
        )}
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label htmlFor="aula-data" className="font-medium">{repetir ? "Começa em" : "Dia"}</label>
          <input id="aula-data" type="date" className={classeCampo} max={repetir ? undefined : dataMaxima} value={data} onChange={(e) => { setData(e.target.value); setConfirmar(false); }} />
        </div>
        <div className="space-y-1">
          <label htmlFor="aula-hora" className="font-medium">Hora</label>
          <input id="aula-hora" type="time" className={classeCampo} value={hora} onChange={(e) => { setHora(e.target.value); setConfirmar(false); }} />
        </div>
        <div className="space-y-1">
          <label htmlFor="aula-dur" className="font-medium">Duração (minutos)</label>
          <input id="aula-dur" type="number" inputMode="numeric" min={repetir ? 10 : DURACAO_MIN_AVULSA} max={repetir ? 480 : DURACAO_MAX_AVULSA}
            aria-describedby={repetir ? undefined : "dica-dur"} className={classeCampo} value={dur} onChange={(e) => { setDur(e.target.value); setConfirmar(false); }} />
        </div>
        <div className="space-y-1">
          <label htmlFor="aula-vagas" className="font-medium">Vagas</label>
          <input id="aula-vagas" type="number" inputMode="numeric" min={1} max={50} className={classeCampo} value={vagas} onChange={(e) => setVagas(e.target.value)} />
        </div>
      </div>
      {!repetir && <Dica id="dica-dur">Aula avulsa: de 15 minutos a 5 horas, até 1 ano à frente.</Dica>}
      <Dica>Com mais de 1 vaga, a aula é em grupo.</Dica>

      <div className="space-y-1">
        <label htmlFor="aula-tipo" className="font-medium">Tipo de treino (opcional)</label>
        <select id="aula-tipo" className={classeCampo} value={tipoId} onChange={(e) => escolherTipo(e.target.value)}>
          <option value="">Nenhum</option>
          {tipos.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
        </select>
      </div>

      <div className="space-y-1">
        <label htmlFor="aula-local" className="font-medium">Local (opcional)</label>
        <select id="aula-local" className={classeCampo} value={localSel} onChange={(e) => setLocalSel(e.target.value)}>
          <option value="">Não informar</option>
          <option value="Online">Online</option>
          {academias.map((a) => <option key={a} value={a}>{a}</option>)}
          <option value={OUTRO}>Outro local</option>
        </select>
        {localSel === OUTRO && (
          <div className="space-y-1 pt-2">
            <label htmlFor="aula-local-texto" className="font-medium">Qual local?</label>
            <input id="aula-local-texto" className={classeCampo} maxLength={160} value={localTexto} onChange={(e) => setLocalTexto(e.target.value)} />
          </div>
        )}
      </div>

      <div className="space-y-1">
        <label htmlFor="aula-obs" className="font-medium">Observação (opcional)</label>
        <textarea id="aula-obs" className={classeCampo} rows={2} maxLength={500} value={obs} onChange={(e) => setObs(e.target.value)} />
      </div>

      <fieldset className="space-y-3 rounded-lg border border-zinc-300 p-3">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 font-medium">
          <input type="checkbox" className="size-5" checked={repetir} onChange={(e) => alternarRepetir(e.target.checked)} />
          Repetir toda semana
        </label>
        {repetir && (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Dias da semana">
              {ORDEM.map((d) => (
                <label key={d} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-zinc-400 px-3 capitalize has-[:checked]:bg-zinc-900 has-[:checked]:text-white">
                  <input type="checkbox" className="size-4" checked={dias.includes(d)}
                    onChange={(e) => { setDias(e.target.checked ? [...dias, d] : dias.filter((x) => x !== d)); setConfirmar(false); }} />
                  {nomeDiaCurto(d)}
                </label>
              ))}
            </div>
            <div className="space-y-1">
              <label htmlFor="aula-fim" className="font-medium">Repetir até (opcional)</label>
              <input id="aula-fim" type="date" className={classeCampo} value={fim} onChange={(e) => setFim(e.target.value)} />
              <Dica>Sem data, a série continua até você encerrar.</Dica>
            </div>
          </>
        )}
      </fieldset>

      <Erro texto={erro} />
      {confirmar && (
        <div role="alert" className="space-y-3 rounded-lg border border-amber-600 bg-amber-50 p-3">
          <p ref={avisoRef} tabIndex={-1} className="font-medium text-amber-900 outline-none">{AVISO_FORA}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={classeBotao} disabled={pendente} onClick={gravar}>Marcar mesmo assim</button>
            <button type="button" className={classeBotaoSecundario} onClick={() => setConfirmar(false)}>Voltar</button>
          </div>
        </div>
      )}
      {!confirmar && (
        <button type="submit" className={classeBotao} disabled={pendente}>
          {pendente ? "Salvando..." : repetir ? "Criar série" : "Marcar aula"}
        </button>
      )}
    </form>
  );
}
