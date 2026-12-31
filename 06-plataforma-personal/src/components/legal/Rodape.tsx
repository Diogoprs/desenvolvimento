import Link from "next/link";
import { DOCUMENTOS } from "@/lib/legal/documentos";
import { anoAtual, carregarEmpresa, formatarCnpj } from "@/lib/legal/empresa";

// Rodapé de todo o site (layout raiz): documentos legais, dona da plataforma e quem desenvolveu.
// Os dados vêm do carregador com cache (etiqueta "empresa"): o rodapé não deixa as páginas dinâmicas,
// e salvar em /admin/empresa atualiza na hora. Endereço e e-mail só aparecem quando preenchidos.
export default async function Rodape() {
  const [empresa, ano] = await Promise.all([carregarEmpresa(), anoAtual()]);
  return (
    <footer data-testid="rodape" className="border-t border-zinc-200 bg-white text-zinc-700">
      <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-2 text-center px-4 py-4 sm:px-6 sm:py-5">
        <nav aria-label="Documentos legais">
          <ul className="flex flex-wrap justify-center text-sm">
            {DOCUMENTOS.map((d) => (
              <li key={d.id}>
                <Link
                  href={d.caminho}
                  className="inline-flex min-h-11 items-center rounded px-2 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                >
                  {d.rotulo}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="space-y-0.5 text-xs leading-relaxed text-zinc-600">
          <p>© {ano} Treinador e Treinados</p>
          <p>
            {empresa.razaoSocial} · CNPJ {formatarCnpj(empresa.cnpj)}
          </p>
          {(empresa.endereco || empresa.emailEncarregado) && (
            <p className="break-words">
              {empresa.endereco}
              {empresa.endereco && empresa.emailEncarregado ? " · " : ""}
              {empresa.emailEncarregado && (
                <>
                  Contato e encarregado de dados:{" "}
                  <a href={`mailto:${empresa.emailEncarregado}`} className="underline underline-offset-2">
                    {empresa.emailEncarregado}
                  </a>
                </>
              )}
            </p>
          )}
          <p>Desenvolvido por {empresa.desenvolvidoPor}</p>
        </div>
      </div>
    </footer>
  );
}
