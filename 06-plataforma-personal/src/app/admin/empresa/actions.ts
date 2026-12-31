"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { exigirAdmin } from "@/lib/auth";
import { mensagemDeErro } from "@/lib/erros";
import { TAG_EMPRESA } from "@/lib/legal/empresa";
import { criarClienteServidor } from "@/lib/supabase/server";
import { cnpjValido, normalizarCnpj } from "@/lib/validacao/cnpj";

// `valores` volta para o formulário: o React limpa o formulário depois da action, e os campos
// voltam com o que foi digitado (não com o valor antigo).
export type EstadoEmpresa = { ok?: string; erro?: string; campos?: Record<string, string>; valores?: Record<string, string> };

const esquema = z.object({
  razaoSocial: z.string().trim().min(1, "Informe a razão social.").max(200, "Use no máximo 200 letras."),
  cnpj: z.string().refine(cnpjValido, "CNPJ inválido. Confira os números."),
  endereco: z.string().trim().max(300, "Use no máximo 300 letras."),
  emailEncarregado: z.union([z.literal(""), z.string().trim().toLowerCase().max(200, "E-mail longo demais.").pipe(z.email("Informe um e-mail válido."))]),
  desenvolvidoPor: z.string().trim().min(1, "Informe quem desenvolveu.").max(200, "Use no máximo 200 letras."),
});

/** Salva os dados da empresa (RPC do admin; o banco confere eh_admin de novo) e atualiza páginas legais e rodapé. */
export async function salvarEmpresa(_anterior: EstadoEmpresa, dados: FormData): Promise<EstadoEmpresa> {
  await exigirAdmin();
  const valores = {
    razaoSocial: String(dados.get("razaoSocial") ?? ""),
    cnpj: String(dados.get("cnpj") ?? ""),
    endereco: String(dados.get("endereco") ?? ""),
    emailEncarregado: String(dados.get("emailEncarregado") ?? "").trim(),
    desenvolvidoPor: String(dados.get("desenvolvidoPor") ?? ""),
  };
  const r = esquema.safeParse(valores);
  if (!r.success) {
    const campos: Record<string, string> = {};
    for (const i of r.error.issues) campos[String(i.path[0])] ??= i.message;
    return { campos, valores };
  }
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("admin_salvar_empresa", {
    p_razao_social: r.data.razaoSocial,
    p_cnpj: normalizarCnpj(r.data.cnpj),
    p_endereco: r.data.endereco,
    p_email_encarregado: r.data.emailEncarregado,
    p_desenvolvido_por: r.data.desenvolvidoPor,
  });
  if (error) return { erro: mensagemDeErro(error), valores };
  revalidateTag(TAG_EMPRESA, { expire: 0 });
  revalidatePath("/admin");
  return {
    ok: "Dados da empresa salvos.",
    valores: { ...r.data, cnpj: normalizarCnpj(r.data.cnpj) },
  };
}
