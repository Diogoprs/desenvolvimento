import { carregarEmpresa, formatarCnpj, mostrar } from "@/lib/legal/empresa";

// Bloco com a identificação da empresa (controladora) e do encarregado, lido de empresa_config.
export default async function DadosControlador() {
  const e = await carregarEmpresa();
  return (
    <dl data-testid="dados-controlador" className="grid gap-x-6 gap-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-4 sm:grid-cols-[auto_1fr]">
      <dt className="font-medium">Razão social</dt>
      <dd>{mostrar(e.razaoSocial)}</dd>
      <dt className="font-medium">CNPJ</dt>
      <dd>{mostrar(formatarCnpj(e.cnpj))}</dd>
      <dt className="font-medium">Endereço</dt>
      <dd>{mostrar(e.endereco)}</dd>
      <dt className="font-medium">E-mail do encarregado (DPO)</dt>
      <dd className="break-all">{mostrar(e.emailEncarregado)}</dd>
    </dl>
  );
}

/** Só o e-mail do encarregado, para usar dentro de um parágrafo. */
export async function EmailEncarregado() {
  const e = await carregarEmpresa();
  return <strong className="break-all">{mostrar(e.emailEncarregado)}</strong>;
}

export async function RazaoSocial() {
  const e = await carregarEmpresa();
  return <>{mostrar(e.razaoSocial)}</>;
}
