import { documentoPorId, formatarVigencia, type IdDocumento } from "@/lib/legal/documentos";

// Moldura das páginas legais: título, "Versão X, vigente desde DD/MM/AAAA" e o texto.

export function DocumentoLegal({ id, introducao, children }: { id: IdDocumento; introducao?: React.ReactNode; children: React.ReactNode }) {
  const d = documentoPorId(id);
  return (
    <article className="space-y-8">
      <header className="space-y-2 border-b border-zinc-200 pb-6">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{d.titulo}</h1>
        <p className="text-sm text-zinc-600">
          Versão {d.versao}, vigente desde {formatarVigencia(d.vigenteDesde)}
        </p>
        {introducao && <div className="space-y-3 pt-2 text-zinc-800">{introducao}</div>}
      </header>
      <div className="space-y-8">{children}</div>
    </article>
  );
}

export function Secao({ id, titulo, children }: { id: string; titulo: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-3 leading-relaxed text-zinc-800">
      <h2 id={id} className="text-xl font-semibold text-zinc-900">{titulo}</h2>
      {children}
    </section>
  );
}

export function Lista({ children }: { children: React.ReactNode }) {
  return <ul className="list-disc space-y-2 pl-6">{children}</ul>;
}
