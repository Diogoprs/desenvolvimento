import Link from "next/link";
import type { PerfilPublico } from "@/lib/publico/carregar";
import {
  brl, fotoPerfilSegura, linkInstagram, linkWhatsappPublico, ROTULO_ATENDIMENTO, ROTULO_NIVEL, urlFotoPortfolio,
} from "@/lib/publico/links";

/**
 * A página pública do personal. A prévia do administrador (tela Aprovações) usa o mesmo componente:
 * `previa` troca o `main`/`h1` por `div`/`h2` (a tela já tem o seu título) e desliga os links para os
 * treinos, que ainda não estão no ar.
 */
export default function PerfilView({ p, previa = false }: { p: PerfilPublico; previa?: boolean }) {
  const Raiz = previa ? "div" : "main";
  const Titulo = previa ? "h2" : "h1";
  const foto = fotoPerfilSegura(p.foto_url);
  const whatsapp = linkWhatsappPublico(p.whatsapp);
  const instagram = linkInstagram(p.instagram);
  const local = [p.bairro, p.cidade, p.uf].filter(Boolean).join(", ");

  return (
    <Raiz className="mx-auto w-full max-w-3xl flex-1 space-y-10 px-6 py-10">
      <header className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
        {foto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={foto} alt={`Foto de ${p.nome}`} width={128} height={128} className="size-32 rounded-full object-cover" />
        ) : (
          <div aria-hidden="true" className="flex size-32 items-center justify-center rounded-full bg-zinc-200 text-4xl font-bold text-zinc-600">
            {p.nome.charAt(0).toUpperCase()}
          </div>
        )}
        <div className="space-y-1">
          <Titulo className="text-3xl font-bold">{p.nome}</Titulo>
          {local && <p className="text-zinc-700">{local}</p>}
          {p.cref_verificado && <p className="text-sm font-medium text-green-800">CREF verificado</p>}
          {p.especialidades.length > 0 && (
            <ul className="flex flex-wrap justify-center gap-2 pt-1 sm:justify-start" aria-label="Especialidades">
              {p.especialidades.map((e) => (
                <li key={e} className="rounded-full bg-zinc-100 px-3 py-1 text-sm">{e}</li>
              ))}
            </ul>
          )}
        </div>
      </header>

      {(whatsapp || instagram) && (
        <div className="flex flex-wrap gap-3">
          {whatsapp && (
            <a href={whatsapp} target="_blank" rel="noopener noreferrer"
              className="min-h-11 rounded-lg bg-green-700 px-6 py-3 font-medium text-white hover:bg-green-800">
              Chamar no WhatsApp
            </a>
          )}
          {instagram && (
            <a href={instagram} target="_blank" rel="noopener noreferrer"
              className="min-h-11 rounded-lg border border-zinc-400 px-6 py-3 font-medium hover:bg-zinc-100">
              Instagram
            </a>
          )}
        </div>
      )}

      {p.sobre && (
        <section aria-labelledby="t-sobre" className="space-y-2">
          <h2 id="t-sobre" className="text-xl font-semibold">Sobre</h2>
          <p className="whitespace-pre-line">{p.sobre}</p>
        </section>
      )}

      {p.como_treino && (
        <section aria-labelledby="t-como" className="space-y-2">
          <h2 id="t-como" className="text-xl font-semibold">Como eu treino</h2>
          <p className="whitespace-pre-line">{p.como_treino}</p>
        </section>
      )}

      {(p.atendimento.length > 0 || p.regiao || p.preco_aula != null) && (
      <section aria-labelledby="t-atend" className="space-y-2">
        <h2 id="t-atend" className="text-xl font-semibold">Atendimento</h2>
        <ul className="list-inside list-disc">
          {p.atendimento.map((a) => (
            <li key={a}>{ROTULO_ATENDIMENTO[a] ?? a}</li>
          ))}
          {p.regiao && <li>Região: {p.regiao}</li>}
          {p.preco_aula != null && <li>{p.preco_a_partir ? "A partir de " : ""}{brl(p.preco_aula)} por aula</li>}
        </ul>
      </section>
      )}

      {p.fotos.length > 0 && (
        <section aria-labelledby="t-fotos" className="space-y-3">
          <h2 id="t-fotos" className="text-xl font-semibold">Galeria</h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {p.fotos.map((f) => (
              <li key={f.caminho}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={urlFotoPortfolio(f.caminho)} alt={f.legenda || `Foto do trabalho de ${p.nome}`} loading="lazy"
                  className="aspect-square w-full rounded-lg object-cover" />
                {f.legenda && <p className="pt-1 text-sm text-zinc-700">{f.legenda}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {p.tipos_treino.length > 0 && (
        <section aria-labelledby="t-tipos" className="space-y-3">
          <h2 id="t-tipos" className="text-xl font-semibold">Tipos de treino</h2>
          <ul className="space-y-3">
            {p.tipos_treino.map((t) => (
              <li key={t.id} className="rounded-xl border border-zinc-300 p-4">
                <h3 className="font-semibold">{t.nome}</h3>
                {t.descricao && <p>{t.descricao}</p>}
                <p className="text-sm text-zinc-700">
                  {[t.duracao_min ? `${t.duracao_min} min` : null, t.preco != null ? brl(t.preco) : null].filter(Boolean).join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {p.treinos.length > 0 && (
        <section aria-labelledby="t-treinos" className="space-y-3">
          <h2 id="t-treinos" className="text-xl font-semibold">Treinos prontos</h2>
          <ul className="space-y-3">
            {p.treinos.map((t) => (
              <li key={t.id}>
                {(() => {
                  const classe = "block min-h-11 rounded-xl border border-zinc-300 p-4";
                  const conteudo = (
                    <>
                      <span className="font-semibold">{t.titulo}</span>
                      <span className="block text-sm text-zinc-700">
                        {[t.objetivo, t.nivel ? ROTULO_NIVEL[t.nivel] ?? t.nivel : null].filter(Boolean).join(" · ")}
                      </span>
                    </>
                  );
                  return previa
                    ? <div className={classe}>{conteudo}</div>
                    : <Link href={`/${p.slug}/treinos/${t.id}`} className={`${classe} hover:bg-zinc-50`}>{conteudo}</Link>;
                })()}
              </li>
            ))}
          </ul>
        </section>
      )}

      {p.academias.length > 0 && (
        <section aria-labelledby="t-acad" className="space-y-3">
          <h2 id="t-acad" className="text-xl font-semibold">Academias onde atendo</h2>
          <ul className="space-y-2">
            {p.academias.map((a, i) => (
              <li key={`${a.nome}-${i}`}>
                <span className="font-medium">{a.nome}</span>
                {a.endereco && <span className="block text-sm text-zinc-700">{a.endereco}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Raiz>
  );
}
