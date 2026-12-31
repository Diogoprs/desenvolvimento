import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { carregarTreinoPublico } from "@/lib/publico/carregar";
import { ROTULO_NIVEL } from "@/lib/publico/links";

const FORMATO_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const FORMATO_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function buscar(slugBruto: string, id: string) {
  const slug = slugBruto.toLowerCase();
  if (!FORMATO_SLUG.test(slug) || !FORMATO_ID.test(id)) return null;
  return carregarTreinoPublico(slug, id.toLowerCase());
}

export async function generateMetadata({ params }: PageProps<"/[slug]/treinos/[id]">): Promise<Metadata> {
  const { slug, id } = await params;
  const t = await buscar(slug, id);
  if (!t) return { title: "Treino não encontrado | Treinador e Treinados" };
  return { title: `${t.titulo} | ${t.personal.nome}`, description: t.objetivo ?? `Treino de ${t.personal.nome}.` };
}

// A página espera o banco antes de responder: assim um link inexistente devolve 404 de verdade
// (e maiúsculas, 307), em vez de 200 com o conteúdo chegando depois.
export const instant = false;

// Exemplo para o Next validar a rota na compilação; os demais links são gerados no primeiro acesso.
export function generateStaticParams() {
  return [{ slug: "exemplo", id: "00000000-0000-4000-8000-000000000000" }];
}

export default async function Pagina({ params }: PageProps<"/[slug]/treinos/[id]">) {
  const { slug, id } = await params;
  return <Conteudo slug={slug} id={id} />;
}

async function Conteudo({ slug, id }: { slug: string; id: string }) {
  if (slug !== slug.toLowerCase()) redirect(`/${slug.toLowerCase()}/treinos/${id}`);
  const t = await buscar(slug, id);
  if (!t) notFound();

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-8 px-6 py-10">
      <Link href={`/${t.personal.slug}`} className="inline-block min-h-11 py-2 underline">
        Voltar para o perfil de {t.personal.nome}
      </Link>
      <header className="space-y-1">
        <h1 className="text-3xl font-bold">{t.titulo}</h1>
        <p className="text-zinc-700">
          {[t.objetivo, t.nivel ? ROTULO_NIVEL[t.nivel] ?? t.nivel : null].filter(Boolean).join(" · ")}
        </p>
        {t.descricao && <p className="whitespace-pre-line pt-2">{t.descricao}</p>}
      </header>

      {t.dias.map((d, i) => (
        <section key={i} aria-labelledby={`dia-${i}`} className="space-y-3">
          <h2 id={`dia-${i}`} className="text-xl font-semibold">{d.nome}</h2>
          <ol className="space-y-3">
            {d.exercicios.map((e, j) => (
              <li key={j} className="rounded-xl border border-zinc-300 p-4">
                <p className="font-semibold">{e.nome}</p>
                <p className="text-sm text-zinc-700">
                  {[
                    e.series ? `${e.series} séries` : null,
                    e.repeticoes ? `${e.repeticoes} repetições` : null,
                    e.tempo ? `Tempo: ${e.tempo}` : null,
                    e.descanso ? `Descanso: ${e.descanso}` : null,
                  ].filter(Boolean).join(" · ")}
                </p>
                {e.obs && <p className="text-sm">{e.obs}</p>}
              </li>
            ))}
          </ol>
        </section>
      ))}

      <p className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
        Consulte um profissional antes de começar.
      </p>
    </main>
  );
}
