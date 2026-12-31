import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BUCKETS_DO_PERSONAL, type BucketDoPersonal } from "./encerrar";

/** Lista todos os arquivos em `{pasta}/` do bucket, descendo nas subpastas (o Storage devolve id nulo para pastas). */
export async function listarTudo(admin: SupabaseClient, bucket: BucketDoPersonal, pasta: string): Promise<string[]> {
  const caminhos: string[] = [];
  const POR_PAGINA = 1000;
  for (let offset = 0; ; offset += POR_PAGINA) {
    const { data, error } = await admin.storage.from(bucket).list(pasta, { limit: POR_PAGINA, offset });
    if (error) throw new Error("FALHA_LISTAR");
    for (const item of data ?? []) {
      const caminho = `${pasta}/${item.name}`;
      if (item.id === null) caminhos.push(...(await listarTudo(admin, bucket, caminho)));
      else caminhos.push(caminho);
    }
    if ((data ?? []).length < POR_PAGINA) break;
  }
  return caminhos;
}

/** Apaga todos os arquivos da conta (`{uid}/...`) nos buckets do personal (avatares, portfolio, cref). */
export async function apagarArquivosDaConta(admin: SupabaseClient, uid: string): Promise<void> {
  for (const bucket of BUCKETS_DO_PERSONAL) {
    const caminhos = await listarTudo(admin, bucket, uid);
    // A API remove até 1000 caminhos por chamada.
    for (let i = 0; i < caminhos.length; i += 1000) {
      const { error } = await admin.storage.from(bucket).remove(caminhos.slice(i, i + 1000));
      if (error) throw new Error("FALHA_REMOVER");
    }
  }
}
