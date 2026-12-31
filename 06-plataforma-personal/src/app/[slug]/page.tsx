import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { carregarPerfilPublico, type PerfilPublico } from "@/lib/publico/carregar";
import PerfilView from "./perfil-view";

const FORMATO_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

async function buscar(slugBruto: string): Promise<PerfilPublico | null> {
  const slug = slugBruto.toLowerCase();
  if (!FORMATO_SLUG.test(slug)) return null;
  return carregarPerfilPublico(slug);
}

export async function generateMetadata({ params }: PageProps<"/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const p = await buscar(slug);
  if (!p) return { title: "Perfil não encontrado | Treinador e Treinados" };
  const titulo = `${p.nome} | Personal trainer${p.cidade ? ` em ${p.cidade}` : ""}`;
  const descricao = p.especialidades.length
    ? `Especialidades: ${p.especialidades.join(", ")}.`
    : `Conheça o trabalho de ${p.nome}, personal trainer.`;
  return {
    title: titulo,
    description: descricao,
    openGraph: { title: titulo, description: descricao, type: "profile", locale: "pt_BR" },
  };
}

// A página espera o banco antes de responder: assim um link inexistente devolve 404 de verdade
// (e maiúsculas, 307), em vez de 200 com o conteúdo chegando depois.
export const instant = false;

// Exemplo para o Next validar a rota na compilação; os demais links são gerados no primeiro acesso.
export function generateStaticParams() {
  return [{ slug: "exemplo" }];
}

export default async function Pagina({ params }: PageProps<"/[slug]">) {
  const { slug } = await params;
  return <Conteudo slug={slug} />;
}

async function Conteudo({ slug }: { slug: string }) {
  if (slug !== slug.toLowerCase()) redirect(`/${slug.toLowerCase()}`);
  const p = await buscar(slug);
  if (!p) notFound();

  return <PerfilView p={p} />;
}
