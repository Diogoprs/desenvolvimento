"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigirAdmin } from "@/lib/auth";
import { mensagemDeErro } from "@/lib/erros";
import { criarClienteServidor } from "@/lib/supabase/server";

export type EstadoResposta = { ok?: string; erro?: string };

const esquema = z.object({
  id: z.string().uuid("Pedido inválido."),
  resposta: z.string().trim().min(1, "Escreva a resposta.").max(4000, "A resposta pode ter até 4.000 letras."),
});

/** Responde um pedido ao encarregado e marca como respondido (o banco confere eh_admin de novo). */
export async function responderPedido(_anterior: EstadoResposta, dados: FormData): Promise<EstadoResposta> {
  await exigirAdmin();
  const r = esquema.safeParse({ id: String(dados.get("id") ?? ""), resposta: String(dados.get("resposta") ?? "") });
  if (!r.success) return { erro: r.error.issues[0].message };
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("admin_responder_pedido_lgpd", { p_id: r.data.id, p_resposta: r.data.resposta });
  if (error) return { erro: mensagemDeErro(error) };
  revalidatePath("/admin", "layout");
  return { ok: "Resposta registrada. O personal vê a resposta em Minha conta." };
}
