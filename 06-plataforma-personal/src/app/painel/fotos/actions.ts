"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { mensagemDeErro } from "@/lib/erros";
import { usuarioVerificado } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";

const BUCKET = "portfolio";
const ERRO_SESSAO = "Sua sessão expirou. Entre de novo.";

async function contexto() {
  const supabase = await criarClienteServidor();
  const data = { user: await usuarioVerificado(supabase) };
  return { supabase, uid: data.user?.id ?? null };
}

/**
 * Passo 1 do envio: reserva a vaga (o gatilho do banco confere o limite do plano).
 * O navegador só envia o arquivo depois; se o envio falhar, chama desfazerFoto.
 */
export async function reservarFoto(extensao: string): Promise<{ id?: string; caminho?: string; erro?: string }> {
  if (extensao !== "webp" && extensao !== "jpg") return { erro: "Escolha um arquivo de imagem." };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { data: ultima } = await supabase.from("fotos").select("ordem").eq("personal_id", uid).order("ordem", { ascending: false }).limit(1);
  const caminho = `${uid}/${randomUUID()}.${extensao}`;
  const { data, error } = await supabase
    .from("fotos")
    .insert({ personal_id: uid, storage_path: caminho, ordem: (ultima?.[0]?.ordem ?? -1) + 1 })
    .select("id")
    .single();
  if (error || !data) return { erro: mensagemDeErro(error) };
  revalidatePath("/painel/fotos");
  return { id: data.id, caminho };
}

/** Desfaz a reserva quando o envio do arquivo falhou: apaga a linha e sobra nada solto. */
export async function desfazerFoto(id: string): Promise<void> {
  await apagarFoto(id);
}

export async function apagarFoto(id: string): Promise<{ erro?: string }> {
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { data: foto } = await supabase.from("fotos").select("storage_path").eq("id", id).maybeSingle();
  if (!foto) return {};
  const { error } = await supabase.from("fotos").delete().eq("id", id);
  if (error) return { erro: mensagemDeErro(error) };
  await supabase.storage.from(BUCKET).remove([foto.storage_path]);
  revalidatePath("/painel/fotos");
  return {};
}

export async function salvarLegenda(id: string, legenda: string): Promise<{ erro?: string }> {
  const texto = String(legenda ?? "").trim();
  if (texto.length > 200) return { erro: "A legenda pode ter até 200 letras." };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { error } = await supabase.from("fotos").update({ legenda: texto || null }).eq("id", id);
  if (error) return { erro: mensagemDeErro(error) };
  revalidatePath("/painel/fotos");
  return {};
}

/** Troca a foto de lugar com a vizinha e renumera a ordem (0, 1, 2...). */
export async function moverFoto(id: string, sentido: "subir" | "descer"): Promise<{ erro?: string }> {
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  const { data } = await supabase.from("fotos").select("id, ordem").eq("personal_id", uid).order("ordem").order("criado_em").order("id");
  const lista = data ?? [];
  const i = lista.findIndex((f) => f.id === id);
  const j = sentido === "subir" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= lista.length) return {};
  [lista[i], lista[j]] = [lista[j], lista[i]];
  for (const [pos, f] of lista.entries()) {
    if (f.ordem === pos && (pos !== i && pos !== j)) continue;
    const { error } = await supabase.from("fotos").update({ ordem: pos }).eq("id", f.id);
    if (error) return { erro: mensagemDeErro(error) };
  }
  revalidatePath("/painel/fotos");
  return {};
}
