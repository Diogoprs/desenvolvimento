import { createClient } from "@supabase/supabase-js";
import { cacheLife, cacheTag } from "next/cache";

export type FotoPublica = { caminho: string; legenda: string | null };
export type TipoPublico = { id: string; nome: string; descricao: string | null; duracao_min: number | null; preco: number | null };
export type TreinoResumo = { id: string; titulo: string; objetivo: string | null; nivel: string | null };
export type PerfilPublico = {
  nome: string;
  slug: string;
  foto_url: string | null;
  cidade: string | null;
  bairro: string | null;
  uf: string | null;
  especialidades: string[];
  sobre: string | null;
  como_treino: string | null;
  atendimento: string[];
  regiao: string | null;
  preco_aula: number | null;
  preco_a_partir: boolean;
  instagram: string | null;
  whatsapp: string | null;
  cref_verificado: boolean;
  fotos: FotoPublica[];
  tipos_treino: TipoPublico[];
  treinos: TreinoResumo[];
  academias: { nome: string; endereco: string | null }[];
};
export type Exercicio = {
  nome: string;
  series?: number;
  repeticoes?: string | null;
  tempo?: string | null;
  descanso?: string | null;
  obs?: string | null;
};
export type TreinoPublico = {
  id: string;
  titulo: string;
  objetivo: string | null;
  nivel: string | null;
  descricao: string | null;
  dias: { nome: string; exercicios: Exercicio[] }[];
  personal: { nome: string; slug: string; cidade: string | null };
};

/** Etiqueta do cache da página pública; as actions chamam revalidateTag com ela. */
export const tagPerfil = (slug: string) => `perfil:${slug}`;

// Cliente anônimo, sem cookies: o que sai daqui é o mesmo para todo visitante e pode ser guardado.
function clienteAnonimo() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

// Com cacheComponents o `export const revalidate` não vale: a atualização a cada 60 s vem do
// "use cache" + cacheLife. Aqui dentro nunca se lê cookie nem cabeçalho.
export async function carregarPerfilPublico(slug: string): Promise<PerfilPublico | null> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: 3600 });
  cacheTag(tagPerfil(slug));
  const { data, error } = await clienteAnonimo().rpc("perfil_publico", { p_slug: slug });
  if (error) throw new Error(`perfil_publico falhou: ${error.message}`);
  return (data as PerfilPublico | null) ?? null;
}

export async function carregarTreinoPublico(slug: string, id: string): Promise<TreinoPublico | null> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: 3600 });
  // Mesma etiqueta do perfil: desativar/tirar do ar também derruba na hora as páginas de treino.
  cacheTag(tagPerfil(slug));
  const { data, error } = await clienteAnonimo().rpc("treino_publico", { p_slug: slug, p_id: id });
  if (error) throw new Error(`treino_publico falhou: ${error.message}`);
  return (data as TreinoPublico | null) ?? null;
}
