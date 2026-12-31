import { dataLocal, diaSemanaLocal, inicioDoDia, instanteLocal, paraHoraLocal } from "./tempo";

export type Regra = { dia_semana: number; inicio: string; fim: string };
export type Intervalo = { inicio: Date; fim: Date };

const hhmm = (s: string) => s.slice(0, 5);
const sobrepoe = (a: Intervalo, b: Intervalo) => a.inicio < b.fim && b.inicio < a.fim;

/**
 * Horários em que dá para marcar uma aula de `duracaoMin` no dia `dataISO` (dia de São Paulo):
 * dentro do atendimento, fora de bloqueios e de aulas marcadas, e não antes de `agora`.
 * A Parte 2 usa esta mesma função para mostrar os horários ao aluno.
 */
export function horariosLivres(entrada: {
  dataISO: string; regras: Regra[]; bloqueios: Intervalo[];
  aulas: { inicio: Date; fim: Date; status: string }[];
  duracaoMin: number; passoMin?: number; agora?: Date;
}): Intervalo[] {
  const { dataISO, regras, bloqueios, duracaoMin, passoMin = 30, agora = new Date() } = entrada;
  if (duracaoMin <= 0 || passoMin <= 0) return [];
  const dia = diaSemanaLocal(inicioDoDia(dataISO));
  const ocupados: Intervalo[] = [...bloqueios, ...entrada.aulas.filter((a) => a.status === "marcada")];
  const achados = new Map<number, Intervalo>();
  for (const r of regras) {
    if (r.dia_semana !== dia) continue;
    const abre = instanteLocal(dataISO, hhmm(r.inicio)).getTime();
    const fecha = instanteLocal(dataISO, hhmm(r.fim)).getTime();
    for (let t = abre; t + duracaoMin * 60000 <= fecha; t += passoMin * 60000) {
      const slot = { inicio: new Date(t), fim: new Date(t + duracaoMin * 60000) };
      if (slot.inicio < agora) continue;
      if (ocupados.some((o) => sobrepoe(slot, o))) continue;
      achados.set(t, slot);
    }
  }
  return [...achados.values()].sort((a, b) => a.inicio.getTime() - b.inicio.getTime());
}

/** Verdadeiro se o intervalo não cabe inteiro em algum horário de atendimento do dia. */
export function foraDoAtendimento(inicio: Date, fim: Date, regras: Regra[]): boolean {
  const dia = dataLocal(inicio);
  return !regras.some((r) => {
    if (r.dia_semana !== diaSemanaLocal(inicio)) return false;
    return inicio >= instanteLocal(dia, hhmm(r.inicio)) && fim <= instanteLocal(dia, hhmm(r.fim));
  });
}

export { paraHoraLocal };
