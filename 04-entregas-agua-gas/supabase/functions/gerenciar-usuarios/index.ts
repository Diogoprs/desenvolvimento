// Edge Function "gerenciar-usuarios" — o proprietário cria logins e define senhas pelo próprio sistema.
// A chave administrativa (service_role) só existe aqui no servidor do Supabase, nunca no navegador.
//
// Publicar (uma vez por projeto de cliente):
//   supabase functions deploy gerenciar-usuarios --use-api --remote=<ref-do-projeto>
//
// Pedidos aceitos (POST, com o login de quem pede):
//   { acao: "criar", email, nome, senha, tipo: "funcionario" | "proprietario" }
//   { acao: "senha", user_id, senha }
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const resposta = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const erro = (mensagem: string, status = 400) => resposta({ erro: mensagem }, status);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return erro("Método não permitido.", 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const admin = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return erro("Faça login primeiro.", 401);

  // 1) quem está pedindo? (cliente com o login da própria pessoa: as regras do banco valem)
  const comoUsuario = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: quem, error: eQuem } = await comoUsuario.auth.getUser(auth.slice(7));
  if (eQuem || !quem?.user) return erro("Sessão inválida. Entre de novo.", 401);
  const { data: tipo, error: eTipo } = await comoUsuario.rpc("meu_tipo");
  if (eTipo) return erro("Não foi possível conferir o seu perfil.", 500);
  if (tipo !== "proprietario") return erro("Só o proprietário cria acessos e define senhas.", 403);

  // 2) ação, com a chave administrativa
  const adm = createClient(url, admin, { auth: { persistSession: false } });
  let corpo: Record<string, string>;
  try { corpo = await req.json(); } catch { return erro("Pedido inválido."); }
  const senha = (corpo.senha ?? "").toString();
  if (senha.length < 6) return erro("A senha precisa ter pelo menos 6 caracteres.");

  if (corpo.acao === "criar") {
    const email = (corpo.email ?? "").toString().trim().toLowerCase();
    const nome = (corpo.nome ?? "").toString().trim();
    const tipoNovo = corpo.tipo === "proprietario" ? "proprietario" : "funcionario";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return erro("Usuário ou e-mail inválido.");
    if (!nome) return erro("Informe o nome da pessoa.");
    const { data: novo, error: eNovo } = await adm.auth.admin.createUser({
      email, password: senha, email_confirm: true, user_metadata: { nome },
    });
    if (eNovo) {
      const jaExiste = /already|registered|exists/i.test(eNovo.message);
      return erro(jaExiste ? "Esse usuário já existe. Escolha outro nome de usuário." : "Erro ao criar o login: " + eNovo.message);
    }
    const { error: ePerfil } = await adm.from("perfis")
      .upsert({ user_id: novo.user.id, nome, tipo: tipoNovo, ativo: true }, { onConflict: "user_id" });
    if (ePerfil) {
      await adm.auth.admin.deleteUser(novo.user.id); // não deixa login sem perfil
      return erro("Erro ao liberar o acesso: " + ePerfil.message, 500);
    }
    return resposta({ ok: true, user_id: novo.user.id });
  }

  if (corpo.acao === "senha") {
    const alvo = (corpo.user_id ?? "").toString();
    // só para pessoas cadastradas neste sistema
    const { data: perfil } = await adm.from("perfis").select("user_id").eq("user_id", alvo).maybeSingle();
    if (!perfil) return erro("Pessoa não encontrada neste sistema.", 404);
    const { error: eSenha } = await adm.auth.admin.updateUserById(alvo, { password: senha });
    if (eSenha) return erro("Erro ao definir a senha: " + eSenha.message, 500);
    return resposta({ ok: true });
  }

  return erro("Ação desconhecida.");
});
