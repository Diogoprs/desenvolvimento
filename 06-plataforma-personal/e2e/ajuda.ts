// Ajuda dos testes ponta a ponta: carrega o .env.local (sem imprimir) e cria usuários de teste.
import { expect, type Page } from "@playwright/test";
import { loadEnvConfig } from "@next/env";
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { aceitesAtuais } from "../src/lib/legal/documentos";

loadEnvConfig(process.cwd());

export function clienteServico() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

export function emailTeste() {
  return `teste+${Date.now()}-${randomBytes(4).toString("hex")}@exemplo.test`;
}

export function senhaTeste() {
  return `Senha-${randomBytes(8).toString("hex")}`;
}

export function gerarCpf(): string {
  const dig = (b: string) => {
    let s = 0;
    for (let i = 0; i < b.length; i++) s += Number(b[i]) * (b.length + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  let base = "";
  do {
    base = Array.from({ length: 9 }, () => String(Math.floor(Math.random() * 10))).join("");
  } while (/^(\d)\1{8}$/.test(base));
  const d1 = dig(base);
  return `${base}${d1}${dig(base + d1)}`;
}

export function mascararCpf(c: string) {
  return `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}`;
}

export async function criarUsuarioConfirmado(nome?: string) {
  const email = emailTeste();
  const senha = senhaTeste();
  const { data, error } = await clienteServico().auth.admin.createUser({
    email,
    password: senha,
    email_confirm: true,
    user_metadata: nome ? { nome } : undefined,
  });
  if (error || !data.user) throw new Error(`Falha ao criar usuário de teste: ${error?.message}`);
  return { id: data.user.id, email, senha };
}

export async function registrarPersonal(cpf: string) {
  // Cria um personal já cadastrado (para testar CPF repetido), logando com senha.
  const u = await criarUsuarioConfirmado();
  const cliente = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const e = await cliente.auth.signInWithPassword({ email: u.email, password: u.senha });
  if (e.error) throw new Error(`Falha ao entrar: ${e.error.message}`);
  const { error } = await cliente.rpc("registrar_conta", {
    p_nome: "Personal Existente", p_cpf: cpf, p_aceite: true, p_personal: true, p_docs: aceitesAtuais(),
  });
  if (error) throw new Error(`registrar_conta falhou: ${error.message}`);
  return u;
}

/** Apaga os usuários de teste com estes e-mails (só teste+...@exemplo.test); o cascade limpa o resto (e os registros de acesso saem à parte). */
export async function apagarUsuariosPorEmail(emails: string[]) {
  const admin = clienteServico().auth.admin;
  const alvos = new Set(emails.map((e) => e.toLowerCase()));
  if (alvos.size === 0) return;
  for (let p = 1; ; p++) {
    const { data, error } = await admin.listUsers({ page: p, perPage: 1000 });
    if (error) throw new Error(`Falha ao listar usuários: ${error.message}`);
    for (const u of data.users) {
      const e = u.email?.toLowerCase();
      if (e && alvos.has(e) && /^teste\+[^@]*@exemplo\.test$/.test(e)) {
        // registros_acesso não tem FK (fica 6 meses mesmo sem a conta); nos testes, sai junto.
        await clienteServico().from("registros_acesso").delete().eq("conta_id", u.id);
        await admin.deleteUser(u.id);
      }
    }
    if (data.users.length < 1000) break;
  }
}

/**
 * Espera o React ligar os eventos dos componentes interativos da página (data-hidratado).
 * Sem isso, preencher ou clicar logo depois de a página aparecer pode cair antes dos handlers.
 * `quantos` é o número de componentes marcados que a página tem (a página chega em partes:
 * sem o número, daria para sair antes de o segundo componente aparecer). Conta só os visíveis:
 * o Next mantém ocultas, no DOM, as páginas anteriores da navegação.
 */
export async function esperarHidratar(page: Page, quantos = 1) {
  await expect(page.locator('[data-hidratado="true"]:visible')).toHaveCount(quantos);
  await expect(page.locator('[data-hidratado="false"]:visible')).toHaveCount(0);
}

/** Recua `contas.criado_em` 40 dias (service role): sai do primeiro mês livre e volta ao limite grátis (10). */
export async function forcarPlanoGratis(userId: string) {
  const { error } = await clienteServico()
    .from("contas")
    .update({ criado_em: new Date(Date.now() - 40 * 86_400_000).toISOString() })
    .eq("id", userId);
  if (error) throw new Error(`forcarPlanoGratis falhou: ${error.message}`);
}
