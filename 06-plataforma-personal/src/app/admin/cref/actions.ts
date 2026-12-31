"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { exigirAdmin } from "@/lib/auth";
import { mensagemDeErro } from "@/lib/erros";
import { tagPerfil } from "@/lib/publico/carregar";
import { criarClienteServidor } from "@/lib/supabase/server";

export type EstadoDecisao = { erro?: string; ok?: boolean };

const esquema = z.object({
  personal: z.string().uuid(),
  aprovado: z.boolean(),
  enviadoEm: z.string().min(1),
  motivo: z.string().trim().max(500, "O motivo pode ter até 500 letras.").optional(),
});

/** O admin verifica ou recusa o CREF do envio que viu (se o personal reenviou, o banco recusa com CREF_MUDOU). Quem decide é o banco (eh_admin); aqui só repassamos. */
export async function decidirCref(personal: string, aprovado: boolean, enviadoEm: string, motivo?: string): Promise<EstadoDecisao> {
  await exigirAdmin();
  const r = esquema.safeParse({ personal, aprovado, enviadoEm, motivo });
  if (!r.success) return { erro: r.error.issues[0].message };
  if (!r.data.aprovado && !r.data.motivo) return { erro: "Explique o motivo da recusa." };

  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("decidir_cref", {
    p_personal: r.data.personal,
    p_aprovado: r.data.aprovado,
    p_motivo: r.data.aprovado ? null : r.data.motivo,
    p_enviado_em: r.data.enviadoEm,
  });
  if (error) return { erro: mensagemDeErro(error) };

  // O selo na página pública (cache de 60 s) tem de aparecer ou sumir já.
  const { data: alvo } = await supabase.from("personais").select("slug").eq("id", r.data.personal).maybeSingle();
  if (alvo?.slug) revalidateTag(tagPerfil(alvo.slug), { expire: 0 });
  revalidatePath("/admin/cref");
  return { ok: true };
}
