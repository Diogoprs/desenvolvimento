// Datas e horas no fuso de São Paulo, independentes do fuso do processo (servidor ou navegador).
export const FUSO = "America/Sao_Paulo";

const formato = new Intl.DateTimeFormat("en-CA", {
  timeZone: FUSO, hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

function partes(d: Date) {
  const o: Record<string, number> = {};
  for (const p of formato.formatToParts(d)) if (p.type !== "literal") o[p.type] = Number(p.value);
  return o;
}

/** Quanto a hora de parede de SP está à frente do UTC, em ms, naquele instante (negativo: atrás). */
function deslocamento(d: Date): number {
  const p = partes(d);
  const t = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return t - Math.floor(d.getTime() / 1000) * 1000;
}

/** Instante em que o relógio de SP marca `dataISO` ('YYYY-MM-DD') às `hhmm` ('HH:mm', padrão 00:00). */
export function instanteLocal(dataISO: string, hhmm = "00:00"): Date {
  const [y, m, d] = dataISO.split("-").map(Number);
  const [h, min] = hhmm.split(":").map(Number);
  const parede = Date.UTC(y, m - 1, d, h, min);
  let t = parede - deslocamento(new Date(parede));
  t = parede - deslocamento(new Date(t));
  return new Date(t);
}

export function inicioDoDia(dataISO: string): Date {
  return instanteLocal(dataISO, "00:00");
}

export function paraHoraLocal(d: Date): string {
  const p = partes(d);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

/** 'YYYY-MM-DD' do dia em SP. */
export function dataLocal(d: Date): string {
  const p = partes(d);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** 0 = domingo ... 6 = sábado, em SP. */
export function diaSemanaLocal(d: Date): number {
  return diaSemanaDeData(dataLocal(d));
}

export function diaSemanaDeData(dataISO: string): number {
  const [y, m, d] = dataISO.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function somarDias(dataISO: string, n: number): string {
  const [y, m, d] = dataISO.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function hojeISO(agora = new Date()): string {
  return dataLocal(agora);
}

/** Domingo da semana que contém a data (a semana vai de domingo a sábado). */
export function inicioDaSemana(dataISO: string): string {
  return somarDias(dataISO, -diaSemanaDeData(dataISO));
}

export function dataValida(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** Interpreta o `periodo` que o PostgREST devolve: '["2026-12-07 10:00:00+00","2026-12-07 11:00:00+00")'. */
export function lerPeriodo(periodo: string): { inicio: Date; fim: Date } {
  const m = /^[\[(]"?([^",]+)"?,"?([^",)\]]+)"?[\])]$/.exec(periodo);
  if (!m) throw new Error(`periodo inválido: ${periodo}`);
  const lerData = (s: string) => {
    let t = s.trim().replace(" ", "T");
    if (/[+-]\d{2}$/.test(t)) t += ":00"; // o Postgres escreve +00 ou -03; o JS precisa de +00:00
    if (!/[zZ]|[+-]\d{2}:\d{2}$/.test(t)) t += "Z";
    return new Date(t);
  };
  return { inicio: lerData(m[1]), fim: lerData(m[2]) };
}

const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
export const nomeDia = (n: number) => DIAS[n];
export const nomeDiaCurto = (n: number) => DIAS[n].slice(0, 3);

export function rotuloData(dataISO: string): string {
  const [, m, d] = dataISO.split("-");
  return `${nomeDia(diaSemanaDeData(dataISO))}, ${d}/${m}`;
}

/** Instante atual (função à parte para as telas do servidor não chamarem Date.now direto). */
export const agoraMs = () => Date.now();
