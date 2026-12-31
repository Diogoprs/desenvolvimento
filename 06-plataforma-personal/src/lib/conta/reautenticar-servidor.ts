import "server-only";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import {
  contaTemSenha,
  LIMITE_REAUTENTICACAO_POR_HORA,
  reautenticarNucleo,
  ultimaEntrada,
  type ResultadoReautenticar,
} from "./reautenticar";

/**
 * Confere a identidade antes de trocar a senha ou encerrar a conta (regras em reautenticar.ts).
 * `supabase` é o cliente da sessão atual (só para ler o claim amr); a senha é conferida num cliente à parte,
 * sem cookies, cuja sessão é encerrada logo em seguida: a sessão atual nunca é trocada.
 */
export async function reautenticar(supabase: SupabaseClient, usuario: User, senha: string): Promise<ResultadoReautenticar> {
  const temSenha = contaTemSenha(usuario);
  let entradaEm: number | null = null;
  if (!temSenha) {
    const { data } = await supabase.auth.getClaims();
    entradaEm = ultimaEntrada((data?.claims as { amr?: unknown } | undefined)?.amr);
  }
  const admin = criarClienteAdmin();
  const chave = `reautenticar:${usuario.id}`;

  return reautenticarNucleo(senha, {
    temSenha,
    entradaEm,
    agoraMs: Date.now(),
    async consumirTentativa() {
      const { data, error } = await admin.rpc("consumir_consulta_cadastro", {
        p_chaves: [chave],
        p_limites: [LIMITE_REAUTENTICACAO_POR_HORA],
      });
      if (error) throw new Error("FALHA_LIMITE");
      return data === true;
    },
    async devolverTentativa() {
      const { data, error } = await admin
        .from("consultas_cadastro")
        .select("id")
        .eq("chave", chave)
        .order("em", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw new Error("FALHA_LIMITE");
      if (data) await admin.from("consultas_cadastro").delete().eq("id", data.id as number);
    },
    async conferirSenha(s) {
      if (!usuario.email) throw new Error("SEM_EMAIL");
      const avulso = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const { data, error } = await avulso.auth.signInWithPassword({ email: usuario.email, password: s });
      if (error) {
        if (error.code === "invalid_credentials") return "errada";
        throw new Error("FALHA_AUTH");
      }
      // A sessão criada só para conferir não fica viva.
      await avulso.auth.signOut({ scope: "local" }).catch(() => undefined);
      if (data.user?.id !== usuario.id) throw new Error("OUTRA_CONTA");
      return "certa";
    },
  });
}
