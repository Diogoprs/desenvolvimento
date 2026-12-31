import Link from "next/link";
import { paraQuery, totalPaginas } from "@/lib/admin/filtros";

const classeLink =
  "inline-flex min-h-11 items-center rounded-lg border border-zinc-400 px-4 font-medium hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900";

/** "Anterior / Página X de Y / Próxima", mantendo os filtros na URL. */
export default function Paginacao({ base, filtros, pagina, total }: {
  base: string; filtros: Record<string, string | number>; pagina: number; total: number;
}) {
  const ultima = totalPaginas(total);
  if (ultima <= 1) return null;
  return (
    <nav aria-label="Páginas" className="flex flex-wrap items-center justify-between gap-2">
      {pagina > 1 ? (
        <Link href={`${base}${paraQuery(filtros, { pagina: pagina - 1 })}`} className={classeLink}>Anterior</Link>
      ) : <span />}
      <span className="text-sm text-zinc-600">Página {Math.min(pagina, ultima)} de {ultima}</span>
      {pagina < ultima ? (
        <Link href={`${base}${paraQuery(filtros, { pagina: pagina + 1 })}`} className={classeLink}>Próxima</Link>
      ) : <span />}
    </nav>
  );
}

/** Link "Baixar planilha (CSV)" com os filtros atuais (sem a página: a planilha leva tudo). */
export function LinkCsv({ href }: { href: string }) {
  return (
    <a href={href} download data-testid="baixar-csv" className={classeLink}>
      Baixar planilha (CSV)
    </a>
  );
}
