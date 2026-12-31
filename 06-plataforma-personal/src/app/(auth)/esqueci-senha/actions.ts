"use server";

import { headers } from "next/headers";
import { criarClienteServidor } from "@/lib/supabase/server";
import { esquemaEmail, MSG } from "@/lib/validacao/cadastro";

export type EstadoEsqueci = { erro?: string; enviado?: boolean };

/**
 * Pede o link de nova senha. A resposta é sempre a mesma (e-mail com conta, sem conta ou falha do envio,
 * inclusive limite de pedidos), para ninguém descobrir quais e-mails têm conta. Falhas vão só para o log,
 * sem o e-mail.
 */
export async function pedirLinkDeSenha(_anterior: EstadoEsqueci, dados: FormData): Promise<EstadoEsqueci> {
  const r = esquemaEmail.safeParse({ email: String(dados.get("email") ?? "") });
  if (!r.success) return { erro: MSG.email };

  try {
    const base = process.env.NEXT_PUBLIC_SITE_URL ?? (await headers()).get("origin") ?? "http://localhost:3000";
    const supabase = await criarClienteServidor();
    const { error } = await supabase.auth.resetPasswordForEmail(r.data.email, {
      redirectTo: `${base}/auth/callback?next=/redefinir-senha`,
    });
    if (error) console.error("esqueci-senha: o Auth recusou o pedido", error.status ?? "", error.code ?? "");
  } catch {
    console.error("esqueci-senha: falha inesperada ao pedir o link");
  }
  return { enviado: true };
}
