import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Usa a chave service_role: só no servidor, nunca em código de cliente.
export function criarClienteAdmin(): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}
