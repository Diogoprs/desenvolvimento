import { test, expect } from "@playwright/test";
import { apagarUsuariosPorEmail, clienteServico, esperarHidratar, gerarCpf, registrarPersonal, senhaTeste } from "./ajuda";

test.setTimeout(90000);
const criados: string[] = [];
test.afterEach(async () => {
  await apagarUsuariosPorEmail(criados.splice(0));
});

const MENSAGEM = "Se houver uma conta com esse e-mail, enviamos o link.";

async function semRolagemHorizontal(page: import("@playwright/test").Page) {
  const [rolagem, janela] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(rolagem).toBeLessThanOrEqual(janela);
}

test("Esqueci minha senha: o link da tela de entrar leva ao formulário", async ({ page }) => {
  await page.goto("/entrar");
  await esperarHidratar(page);
  await page.getByRole("link", { name: "Esqueci minha senha" }).click();
  await expect(page).toHaveURL(/\/esqueci-senha$/);
  await expect(page.getByRole("heading", { name: "Esqueci minha senha" })).toBeVisible();
  await semRolagemHorizontal(page);
});

test("Esqueci minha senha: e-mail desconhecido mostra a mesma mensagem", async ({ page }) => {
  await page.goto("/esqueci-senha");
  await esperarHidratar(page);
  await page.getByLabel("E-mail da sua conta").fill(`ninguem+${Date.now()}@exemplo.test`);
  await page.getByRole("button", { name: "Enviar o link" }).click();
  await expect(page.getByText(MENSAGEM)).toBeVisible();
  await expect(page.getByTestId("resposta-esqueci")).toHaveText(MENSAGEM);
  await semRolagemHorizontal(page);
});

test("Esqueci minha senha: e-mail inválido pede para conferir", async ({ page }) => {
  await page.goto("/esqueci-senha");
  await esperarHidratar(page);
  // sem a validação do navegador, para exercitar a do servidor
  await page.evaluate(() => document.querySelector("form")?.setAttribute("novalidate", ""));
  await page.getByLabel("E-mail da sua conta").fill("isso-nao-e-email");
  await page.getByRole("button", { name: "Enviar o link" }).click();
  await expect(page.getByText("Informe um e-mail válido.")).toBeVisible();
  await expect(page.getByText(MENSAGEM)).toHaveCount(0);
});

test("redefinir senha: sem sessão volta para entrar", async ({ page }) => {
  await page.goto("/redefinir-senha");
  await expect(page).toHaveURL(/\/entrar\?volta=%2Fredefinir-senha/);
});

test("redefinir senha: link de recuperação, nova senha, painel e entrada com ela", async ({ page }) => {
  const u = await registrarPersonal(gerarCpf());
  criados.push(u.email);

  // Link de recuperação real do Auth pela Admin API (sem depender de e-mail).
  const { data, error } = await clienteServico().auth.admin.generateLink({ type: "recovery", email: u.email });
  if (error) throw new Error(`generateLink falhou: ${error.message}`);
  await page.goto(`/auth/callback?token_hash=${data.properties.hashed_token}&type=recovery&next=/redefinir-senha`);
  await expect(page).toHaveURL(/\/redefinir-senha$/);
  await expect(page.getByRole("heading", { name: "Criar nova senha" })).toBeVisible();
  await esperarHidratar(page);
  await semRolagemHorizontal(page);

  // regras do cadastro: mínimo de 8 caracteres e as duas iguais
  await page.getByLabel("Nova senha", { exact: true }).fill("curta");
  await page.getByLabel("Repita a nova senha").fill("curta");
  await page.getByRole("button", { name: "Criar nova senha" }).click();
  await expect(page.getByText("A senha precisa ter pelo menos 8 caracteres.")).toBeVisible();
  const nova = senhaTeste();
  await page.getByLabel("Nova senha", { exact: true }).fill(nova);
  await page.getByLabel("Repita a nova senha").fill(`${nova}x`);
  await page.getByRole("button", { name: "Criar nova senha" }).click();
  await expect(page.getByText("As duas senhas precisam ser iguais.")).toBeVisible();

  await page.getByLabel("Nova senha", { exact: true }).fill(nova);
  await page.getByLabel("Repita a nova senha").fill(nova);
  await page.getByRole("button", { name: "Criar nova senha" }).click();
  await expect(page).toHaveURL(/\/painel$/);
  await expect(page.getByRole("heading", { name: "Painel" })).toBeVisible();

  // A senha antiga deixou de valer e a nova entra.
  await page.context().clearCookies();
  await page.goto("/entrar");
  await esperarHidratar(page);
  await page.getByLabel("E-mail").fill(u.email);
  await page.getByLabel("Senha").fill(u.senha);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByText("E-mail ou senha incorretos.")).toBeVisible();
  await page.getByLabel("E-mail").fill(u.email); // o formulário limpa os campos depois da tentativa
  await page.getByLabel("Senha").fill(nova);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/painel/);
});

test("redefinir senha: trocar a senha encerra as outras sessões e mantém esta", async ({ page, browser }) => {
  const u = await registrarPersonal(gerarCpf());
  criados.push(u.email);

  // Outra sessão já aberta (ex.: o aparelho de quem invadiu), com a senha antiga.
  const outro = await browser.newContext();
  try {
    const p2 = await outro.newPage();
    await p2.goto("/entrar");
    await esperarHidratar(p2);
    await p2.getByLabel("E-mail").fill(u.email);
    await p2.getByLabel("Senha").fill(u.senha);
    await p2.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(p2).toHaveURL(/\/painel/);

    const { data, error } = await clienteServico().auth.admin.generateLink({ type: "recovery", email: u.email });
    if (error) throw new Error(`generateLink falhou: ${error.message}`);
    await page.goto(`/auth/callback?token_hash=${data.properties.hashed_token}&type=recovery&next=/redefinir-senha`);
    await expect(page.getByRole("heading", { name: "Criar nova senha" })).toBeVisible();
    // Abrir o link de recuperação ainda não derruba a outra sessão: quem derruba é a troca da senha.
    await p2.goto("/painel");
    await expect(p2).toHaveURL(/\/painel$/);
    await esperarHidratar(page);
    const nova = senhaTeste();
    await page.getByLabel("Nova senha", { exact: true }).fill(nova);
    await page.getByLabel("Repita a nova senha").fill(nova);
    await page.getByRole("button", { name: "Criar nova senha" }).click();
    await expect(page).toHaveURL(/\/painel$/);

    // A outra sessão caiu; esta continua.
    await p2.goto("/painel");
    await expect(p2).toHaveURL(/\/entrar/);
    await page.reload();
    await expect(page).toHaveURL(/\/painel$/);
    await expect(page.getByRole("heading", { name: "Painel" })).toBeVisible();
  } finally {
    await outro.close();
  }
});

test("callback: token de recuperação inválido volta para entrar com aviso", async ({ page }) => {
  await page.goto("/auth/callback?token_hash=inexistente&type=recovery&next=/redefinir-senha");
  await expect(page).toHaveURL(/\/entrar\?erro=link_invalido/);
});

test("callback: tipos que o produto não usa são recusados", async ({ page }) => {
  await page.goto("/auth/callback?token_hash=qualquer&type=invite");
  await expect(page).toHaveURL(/\/entrar\?erro=link_invalido/);
});
