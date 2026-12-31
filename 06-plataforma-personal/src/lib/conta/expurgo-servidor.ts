import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { depsPendenciasReais } from "@/lib/asaas/pendencias-servidor";
import { apagarArquivosDaConta } from "./arquivos";
import type { ContaCandidata, DepsExpurgo } from "./expurgo";

/** Dependências reais do expurgo: tudo com a service_role (só no servidor). */
export function depsExpurgoReais(admin: SupabaseClient = criarClienteAdmin()): DepsExpurgo {
  return {
    agora: new Date(),
    async listarContasVencidas() {
      const { data, error } = await admin.rpc("expurgo_contas_vencidas");
      if (error) throw new Error("FALHA_LISTAR_CONTAS");
      return (data ?? []) as ContaCandidata[];
    },
    pendencias: depsPendenciasReais(admin),
    async assinaturaDaConta(id) {
      const { data, error } = await admin.from("assinaturas").select("asaas_subscription_id").eq("personal_id", id).maybeSingle();
      if (error) throw new Error("FALHA_ASSINATURA");
      return (data?.asaas_subscription_id as string | null | undefined) ?? null;
    },
    apagarArquivos: (id) => apagarArquivosDaConta(admin, id),
    async apagarUsuario(id) {
      const { error } = await admin.auth.admin.deleteUser(id);
      // Já apagado numa execução anterior: idempotente.
      if (error && error.status !== 404) throw new Error("FALHA_APAGAR_USUARIO");
    },
    async expurgarAlunos(corte) {
      const { data, error } = await admin.rpc("expurgar_alunos_arquivados", { p_corte: corte.toISOString() });
      if (error) throw new Error("FALHA_ALUNOS");
      return Number(data ?? 0);
    },
    async expurgarRegistrosAcesso() {
      const { data, error } = await admin.rpc("expurgar_registros_acesso");
      if (error) throw new Error("FALHA_ACESSOS");
      return Number(data ?? 0);
    },
    async gravarResumo(r) {
      const { error } = await admin.from("expurgos").insert(r);
      if (error) throw new Error("FALHA_RESUMO");
    },
    registrar: (m) => console.info(m),
  };
}
