// Dados da empresa controladora: carregador único usado por todas as páginas legais e
// pelo rodapé. Os dados ficam no banco (tabela empresa_config, editável pelo admin em /admin/empresa);
// se a leitura falhar, valem os padrões (razão social e CNPJ; endereço e e-mail "[a preencher]").
import { createClient } from "@supabase/supabase-js";
import { cacheLife, cacheTag } from "next/cache";
import { EMPRESA_PADRAO, type Empresa } from "./empresa-formato";

export { EMPRESA_PADRAO, PENDENTE, empresaIncompleta, formatarCnpj, mostrar, type Empresa } from "./empresa-formato";

/** Etiqueta do cache; a tela do admin chama revalidateTag(TAG_EMPRESA, { expire: 0 }) ao salvar. */
export const TAG_EMPRESA = "empresa";

// Igual para todo visitante: cliente anônimo, sem cookies, guardado no cache.
async function lerEmpresaGuardada(): Promise<Empresa> {
  "use cache";
  cacheLife({ stale: 300, revalidate: 3600, expire: 86400 });
  cacheTag(TAG_EMPRESA);
  const cliente = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await cliente
    .from("empresa_config")
    .select("razao_social, cnpj, endereco, email_encarregado, desenvolvido_por")
    .maybeSingle();
  // Erro sai do cache (não guarda o padrão no lugar do valor real).
  if (error || !data) throw new Error("empresa_config indisponível");
  return {
    razaoSocial: data.razao_social as string,
    cnpj: data.cnpj as string,
    endereco: (data.endereco as string | null) ?? "",
    emailEncarregado: (data.email_encarregado as string | null) ?? "",
    desenvolvidoPor: (data.desenvolvido_por as string | null) || EMPRESA_PADRAO.desenvolvidoPor,
  };
}

export async function carregarEmpresa(): Promise<Empresa> {
  try {
    return await lerEmpresaGuardada();
  } catch {
    return EMPRESA_PADRAO;
  }
}

/** Ano corrente no fuso de São Paulo, guardado por um dia (o rodapé continua estático). */
export async function anoAtual(): Promise<number> {
  "use cache";
  cacheLife("days");
  return Number(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo", year: "numeric" }));
}
