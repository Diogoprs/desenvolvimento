import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fotoValida, MSG_PERFIL, type DadosBasicos, type DadosPerfil } from "./validacao";

/** Grava nome e dados do perfil. Nunca toca em cref_*, publicado nem despublicado_admin. */
export async function gravarPerfil(
  supabase: SupabaseClient,
  id: string,
  d: DadosBasicos | DadosPerfil,
): Promise<string | null> {
  if (!fotoValida(d.foto_url, id)) return MSG_PERFIL.foto;

  const base = {
    slug: d.slug, whatsapp: d.whatsapp, cep: d.cep, uf: d.uf, cidade: d.cidade, bairro: d.bairro,
    lat: d.lat, lng: d.lng, foto_url: d.foto_url,
  };
  const extra = "sobre" in d
    ? {
        instagram: d.instagram, especialidades: d.especialidades, sobre: d.sobre, como_treino: d.como_treino,
        atendimento: d.atendimento, regiao: d.regiao, preco_aula: d.preco_aula, preco_a_partir: d.preco_a_partir,
        duracao_padrao_min: d.duracao_padrao_min, cancelamento_horas: d.cancelamento_horas,
      }
    : {};

  const nome = await supabase.from("contas").update({ nome: d.nome }).eq("id", id);
  if (nome.error) return nome.error.message;

  const { error } = await supabase.from("personais").update({ ...base, ...extra }).eq("id", id);
  if (error) {
    if (error.code === "23505") return MSG_PERFIL.slugEmUso;
    return error.message;
  }
  return null;
}
