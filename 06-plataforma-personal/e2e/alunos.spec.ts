import { test, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { apagarUsuariosPorEmail, clienteServico, gerarCpf, registrarPersonal, esperarHidratar, forcarPlanoGratis } from "./ajuda";

test.setTimeout(120000);
const criados: { id: string; email: string }[] = [];

test.afterEach(async () => {
  await apagarUsuariosPorEmail(criados.splice(0).map((u) => u.email));
});

async function entrar(page: Page, u: { email: string; senha: string }) {
  await page.goto("/entrar");
  await esperarHidratar(page);
  await page.getByLabel("E-mail").fill(u.email);
  await page.getByLabel("Senha").fill(u.senha);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/painel/);
}

async function novoPersonal(page: Page) {
  const u = await registrarPersonal(gerarCpf());
  await forcarPlanoGratis(u.id);
  criados.push(u);
  await entrar(page, u);
  return u;
}

async function adicionar(page: Page, nome: string, zap = "") {
  await page.getByLabel("Nome do aluno").fill(nome);
  if (zap) await page.getByLabel("WhatsApp (opcional)").fill(zap);
  await page.getByRole("button", { name: "Adicionar" }).click();
}

test("alunos: cadastrar até o limite, arquivar, desarquivar bloqueado, WhatsApp e busca", async ({ page }) => {
  const u = await novoPersonal(page);
  await page.goto("/painel/alunos");
  await esperarHidratar(page);
  await expect(page.getByTestId("contador-alunos")).toHaveText("0 de 10 alunos");

  // Nome vazio: erro do servidor
  await page.getByRole("button", { name: "Adicionar" }).click();
  await expect(page.getByText("Informe o nome do aluno.")).toBeVisible();
  // WhatsApp inválido
  await adicionar(page, "Sem Zap", "123");
  await expect(page.getByText("WhatsApp: digite o DDD e o número.")).toBeVisible();
  await page.getByLabel("Nome do aluno").fill("");
  await page.getByLabel("WhatsApp (opcional)").fill("");

  // Dez alunos; o primeiro com WhatsApp com máscara
  await adicionar(page, "Aluno 1", "11912345678");
  await expect(page.getByLabel("WhatsApp (opcional)")).toHaveValue("");
  await expect(page.getByTestId("aluno")).toHaveCount(1);
  for (const n of [2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    await adicionar(page, `Aluno ${n}`);
    await expect(page.getByTestId("aluno")).toHaveCount(n);
  }
  await expect(page.getByTestId("contador-alunos")).toHaveText("10 de 10 alunos");
  await expect(page.getByText("Você chegou ao limite do seu plano.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Adicionar" })).toHaveCount(0);

  // WhatsApp gravado só com dígitos e link wa.me
  const { data } = await clienteServico().from("alunos").select("nome, whatsapp").eq("personal_id", u.id).eq("nome", "Aluno 1").single();
  expect(data?.whatsapp).toBe("11912345678");
  const zap = page.getByRole("link", { name: "WhatsApp de Aluno 1" });
  await expect(zap).toHaveAttribute("href", "https://wa.me/5511912345678");
  await expect(page.getByRole("link", { name: /WhatsApp de Aluno 2/ })).toHaveCount(0);

  // Arquivar libera a vaga
  await page.getByRole("button", { name: "Arquivar Aluno 10", exact: true }).click();
  await expect(page.getByTestId("contador-alunos")).toHaveText("9 de 10 alunos");
  await expect(page.getByTestId("aluno")).toHaveCount(9);
  await page.getByRole("button", { name: /^Arquivados/ }).click();
  await expect(page.getByTestId("aluno")).toHaveCount(1);
  await expect(page.getByTestId("aluno")).toContainText("Aluno 10");
  await page.getByRole("button", { name: /^Ativos/ }).click();

  // O 11º cabe (a vaga liberada)
  await adicionar(page, "Aluno 11");
  await expect(page.getByTestId("contador-alunos")).toHaveText("10 de 10 alunos");
  await expect(page.getByTestId("aluno")).toHaveCount(10);

  // Desarquivar acima do limite: mensagem
  await page.getByRole("button", { name: /^Arquivados/ }).click();
  await page.getByRole("button", { name: "Desarquivar Aluno 10", exact: true }).click();
  await expect(page.getByText("Você chegou ao limite de alunos do seu plano.")).toBeVisible();
  await expect(page.getByTestId("contador-alunos")).toHaveText("10 de 10 alunos");
  await expect(page.getByTestId("aluno")).toHaveCount(1);

  // Busca por nome e edição
  await page.getByRole("button", { name: /^Ativos/ }).click();
  await page.getByLabel("Buscar por nome").fill("aluno 11");
  await expect(page.getByTestId("aluno")).toHaveCount(1);
  await page.getByLabel("Buscar por nome").fill("zzz");
  await expect(page.getByText("Nenhum aluno com esse nome.")).toBeVisible();
  await page.getByLabel("Buscar por nome").fill("");
  await page.getByRole("button", { name: "Editar Aluno 2" }).click();
  const form = page.getByTestId("aluno").filter({ has: page.getByRole("button", { name: "Salvar", exact: true }) });
  await form.getByLabel("Nome do aluno").fill("Maria");
  await form.getByLabel("WhatsApp (opcional)").fill("+55 (21) 98888-7777");
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(page.getByRole("link", { name: "WhatsApp de Maria" })).toHaveAttribute("href", "https://wa.me/5521988887777");

  // Mesmo burlando a tela, o banco recusa o 11º ativo
  const { error } = await clienteServico().from("alunos").insert({ personal_id: u.id, nome: "Extra" });
  expect(error?.message).toContain("LIMITE_PLANO");

  // Plano rebaixado/vencido: o aluno que passa do limite aparece como bloqueado
  const semLimite = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { "x-ignorar-limite": "on" } },
  });
  const { error: erroExtra } = await semLimite.from("alunos").insert({ personal_id: u.id, nome: "Aluno Extra" });
  expect(erroExtra).toBeNull();
  await page.goto("/painel/alunos");
  await esperarHidratar(page);
  await expect(page.getByText("Bloqueado: acima do limite")).toHaveCount(1);
  await expect(page.getByTestId("aluno").filter({ hasText: "Aluno Extra" })).toContainText("Bloqueado: acima do limite");
  const extra = page.getByTestId("aluno").filter({ hasText: "Aluno Extra" });
  await expect(extra.getByRole("button", { name: "Editar Aluno Extra" })).toHaveCount(0);
  await expect(extra.getByRole("link", { name: /WhatsApp/ })).toHaveCount(0);
  await expect(extra.getByRole("button", { name: "Arquivar Aluno Extra", exact: true })).toBeVisible();
});
