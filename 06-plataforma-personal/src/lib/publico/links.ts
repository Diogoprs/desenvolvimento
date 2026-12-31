import { linkWhatsapp } from "@/lib/alunos/esquema";

export const MENSAGEM_WHATSAPP =
  "Olá! Vi seu perfil no Treinador e Treinados e quero saber sobre as aulas.";

const base = () => (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");

/** A foto de perfil só vale se estiver no bucket público `avatares` deste projeto. */
export function fotoPerfilSegura(url: string | null | undefined): string | null {
  if (!url || !base()) return null;
  return url.startsWith(`${base()}/storage/v1/object/public/avatares/`) ? url : null;
}

/** URL pública de uma foto do portfólio, montada a partir do caminho (não de uma URL guardada). */
export function urlFotoPortfolio(caminho: string): string {
  return `${base()}/storage/v1/object/public/portfolio/${caminho.split("/").map(encodeURIComponent).join("/")}`;
}

export function linkWhatsappPublico(whatsapp: string | null | undefined): string | null {
  const link = linkWhatsapp(whatsapp);
  return link ? `${link}?text=${encodeURIComponent(MENSAGEM_WHATSAPP)}` : null;
}

export function linkInstagram(usuario: string | null | undefined): string | null {
  const u = (usuario ?? "").replace(/^@/, "");
  return /^[A-Za-z0-9._]{1,30}$/.test(u) ? `https://instagram.com/${u}` : null;
}

export function brl(valor: number): string {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export const ROTULO_ATENDIMENTO: Record<string, string> = {
  presencial: "Presencial",
  online: "Online",
  academia: "Na academia",
};
export const ROTULO_NIVEL: Record<string, string> = {
  iniciante: "Iniciante",
  intermediario: "Intermediário",
  avancado: "Avançado",
};
