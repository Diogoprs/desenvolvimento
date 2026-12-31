import { z } from "zod";
import { normalizarSlug, validarSlug, type ResultadoSlug } from "@/lib/validacao/slug";
import { normalizarTelefone, telefoneValido } from "@/lib/validacao/telefone";

export const MSG_PERFIL = {
  nome: "Informe seu nome.",
  foto: "Envie uma foto de perfil.",
  whatsapp: "WhatsApp inválido. Use o DDD e o número, por exemplo (11) 98765-4321.",
  cep: "Informe um CEP com 8 números.",
  cidade: "Informe a cidade.",
  slugCurto: "O link precisa ter pelo menos 3 letras ou números.",
  slugLongo: "O link pode ter no máximo 40 caracteres.",
  slugReservado: "Esse link não pode ser usado. Escolha outro.",
  slugFormato: "Use só letras, números e hífen no link.",
  slugEmUso: "Esse link já está em uso. Escolha outro.",
  preco: "Informe um preço válido, por exemplo 120 ou 120,50.",
} as const;

export function mensagemDeSlug(r: ResultadoSlug): string | null {
  if (r.ok) return null;
  return {
    curto: MSG_PERFIL.slugCurto,
    longo: MSG_PERFIL.slugLongo,
    reservado: MSG_PERFIL.slugReservado,
    formato: MSG_PERFIL.slugFormato,
  }[r.motivo];
}

/** "120", "120,50" ou "1.200,50" viram número; vazio vira null; lixo vira NaN. */
export function lerPreco(s: string): number | null {
  const t = s.trim().replace(/^R\$\s*/, "");
  if (t === "") return null;
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) && n >= 0 && n < 100000 ? Math.round(n * 100) / 100 : NaN;
}

const textoOpcional = (max: number) =>
  z.string().trim().max(max).transform((v) => (v === "" ? null : v));

const numeroOuNulo = z.string().transform((v) => {
  const n = Number(v);
  return v.trim() !== "" && Number.isFinite(n) ? n : null;
});

/** Campos do assistente inicial (e a base do perfil). */
export const esquemaBasico = z.object({
  nome: z.string().trim().min(1, MSG_PERFIL.nome).max(120, MSG_PERFIL.nome),
  foto_url: z.string().trim().min(1, MSG_PERFIL.foto),
  whatsapp: z
    .string()
    .refine(telefoneValido, MSG_PERFIL.whatsapp)
    .transform(normalizarTelefone),
  cep: z.string().transform((v) => v.replace(/\D/g, "")).pipe(z.string().regex(/^\d{8}$/, MSG_PERFIL.cep)),
  cidade: z.string().trim().min(1, MSG_PERFIL.cidade).max(120),
  uf: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, MSG_PERFIL.cidade),
  bairro: textoOpcional(120),
  lat: numeroOuNulo,
  lng: numeroOuNulo,
  slug: z.string().transform(normalizarSlug).superRefine((s, ctx) => {
    const msg = mensagemDeSlug(validarSlug(s));
    if (msg) ctx.addIssue({ code: "custom", message: msg });
  }),
});

export const ATENDIMENTOS = ["presencial", "online", "academia"] as const;

export const esquemaPerfil = esquemaBasico.extend({
  instagram: z
    .string()
    .trim()
    .max(60)
    .transform((v) => v.replace(/^@/, "").replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/+$/, ""))
    .transform((v) => (v === "" ? null : v)),
  especialidades: z.array(z.string().trim().min(1).max(40)).max(12, "Escolha no máximo 12 especialidades."),
  sobre: textoOpcional(1200),
  como_treino: textoOpcional(1200),
  atendimento: z.array(z.enum(ATENDIMENTOS)),
  regiao: textoOpcional(160),
  preco_aula: z.string().transform(lerPreco).refine((n) => n === null || !Number.isNaN(n), MSG_PERFIL.preco),
  preco_a_partir: z.boolean(),
  duracao_padrao_min: z.string().transform(Number).pipe(z.number().int().min(15, "A aula precisa ter pelo menos 15 minutos.").max(480)),
  cancelamento_horas: z.string().transform(Number).pipe(z.number().int().min(0, "Informe as horas de antecedência.").max(240)),
});

export type DadosBasicos = z.infer<typeof esquemaBasico>;
export type DadosPerfil = z.infer<typeof esquemaPerfil>;

export function errosPorCampo(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): Record<string, string> {
  const campos: Record<string, string> = {};
  for (const i of issues) campos[String(i.path[0])] ??= i.message;
  return campos;
}

/** A foto precisa estar na pasta do próprio personal no bucket público (nada de URL de fora). */
export function fotoValida(
  url: string,
  personalId: string,
  urlSupabase: string | undefined = process.env.NEXT_PUBLIC_SUPABASE_URL,
): boolean {
  if (!urlSupabase) return false;
  const base = `${urlSupabase.replace(/\/+$/, "")}/storage/v1/object/public/avatares/${personalId}/`;
  return url.startsWith(base) && !url.slice(base.length).includes("/");
}
