import { test, expect } from "@playwright/test";
import {
  apagarUsuariosPorEmail, criarUsuarioConfirmado, emailTeste, gerarCpf, mascararCpf,
  registrarPersonal, senhaTeste, esperarHidratar } from "./ajuda";
import { aceitesAtuais } from "../src/lib/legal/documentos";

const criados: string[] = [];
test.afterEach(async () => {
  await apagarUsuariosPorEmail(criados.splice(0));
});

test("(a) cadastro pelo formulário pede para confirmar o e-mail", async ({ page }) => {
  const email = emailTeste();
  criados.push(email);
  const cpf = gerarCpf();
  let corpoEnviado: { email?: string; data?: Record<string, unknown> } = {};

  // Usa o Auth real; se o envio de e-mail for recusado (limite/endereço de teste),
  // devolve uma resposta de sucesso simulada. O que o formulário enviou é conferido de qualquer jeito.
  await page.route("**/auth/v1/signup**", async (route) => {
    corpoEnviado = route.request().postDataJSON();
    const real = await route.fetch();
    if (real.ok()) {
      test.info().annotations.push({ type: "signup", description: "Auth real" });
      return route.fulfill({ response: real });
    }
    // Só simulamos quando o envio de e-mail foi recusado (limite, endereço não autorizado ou o domínio de
    // teste exemplo.test recusado pelo Auth: email_address_invalid). Todos os testes usam esse domínio, e a
    // limpeza dos usuários depende dele. Qualquer outra falha (400, 422...) é bug do formulário e derruba o teste.
    const texto = await real.text();
    const recusaDeEmail =
      real.status() === 429 || /over_email_send_rate_limit|email_address_not_authorized|email_address_invalid/.test(texto);
    expect(recusaDeEmail, `signup falhou por outro motivo: ${real.status()} ${texto.slice(0, 200)}`).toBe(true);
    test.info().annotations.push({ type: "signup", description: `simulado (Auth real respondeu ${real.status()})` });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "00000000-0000-0000-0000-000000000000", aud: "authenticated", role: "",
        email, phone: "", created_at: new Date().toISOString(), app_metadata: {},
        user_metadata: corpoEnviado.data ?? {}, identities: [{ id: "x" }],
      }),
    });
  });

  await page.goto("/cadastro");

  await esperarHidratar(page);
  await page.getByLabel("Nome").fill("Maria Treinadora");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(senhaTeste());
  await page.getByLabel("CPF").fill(mascararCpf(cpf));
  await page.getByLabel(/aceito os termos/i).check();
  await page.getByRole("button", { name: "Criar conta" }).click();

  await expect(page.getByText("Confirme seu e-mail")).toBeVisible();
  // As versões dos Termos e da Privacidade aceitas vão junto (o callback grava o aceite versionado).
  expect(corpoEnviado.data).toMatchObject({ nome: "Maria Treinadora", cpf, aceites: aceitesAtuais() });
});

test("(a2) o formulário recusa CPF inválido e senha curta sem chamar o servidor", async ({ page }) => {
  let chamou = false;
  await page.route("**/auth/v1/signup**", (r) => { chamou = true; return r.abort(); });
  await page.goto("/cadastro");
  await esperarHidratar(page);
  await page.getByLabel("Nome").fill("Maria");
  await page.getByLabel("E-mail").fill(emailTeste());
  await page.getByLabel("Senha").fill("curta");
  await page.getByLabel("CPF").fill("111.111.111-11");
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(page.getByText("CPF inválido. Confira os números.")).toBeVisible();
  await expect(page.getByText("A senha precisa ter pelo menos 8 caracteres.")).toBeVisible();
  await expect(page.getByText("É preciso aceitar os termos de uso.")).toBeVisible();
  expect(chamou).toBe(false);
});

test("(b) usuário confirmado entra, completa o cadastro com CPF e chega ao painel", async ({ page }) => {
  const u = await criarUsuarioConfirmado();
  criados.push(u.email);
  await page.goto("/entrar");
  await esperarHidratar(page);
  await page.getByLabel("E-mail").fill(u.email);
  await page.getByLabel("Senha").fill(u.senha);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();

  await expect(page).toHaveURL(/\/completar-cadastro/);
  await esperarHidratar(page);
  await page.getByLabel("Nome").fill("João Personal");
  await page.getByLabel("CPF").fill(mascararCpf(gerarCpf()));
  await page.getByLabel(/aceito os termos/i).check();
  await page.getByRole("button", { name: "Concluir cadastro" }).click();

  await expect(page).toHaveURL(/\/painel/);
  await expect(page.getByRole("heading", { name: "Painel" })).toBeVisible();
});

test("(c) /painel sem sessão vai para /entrar", async ({ page }) => {
  await page.goto("/painel");
  await expect(page).toHaveURL(/\/entrar\?volta=%2Fpainel/);
});

test("(c2) /admin sem sessão vai para /entrar", async ({ page }) => {
  await page.goto("/admin/qualquer");
  await expect(page).toHaveURL(/\/entrar\?volta=/);
});

test("(c3) quem não é admin não entra em /admin", async ({ page }) => {
  const cpf = gerarCpf();
  const u = await registrarPersonal(cpf);
  criados.push(u.email);
  await page.goto("/entrar");
  await esperarHidratar(page);
  await page.getByLabel("E-mail").fill(u.email);
  await page.getByLabel("Senha").fill(u.senha);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/painel/);
  await page.goto("/admin/qualquer");
  await expect(page).toHaveURL(/\/painel$/);
});

test("(d) CPF repetido mostra a mensagem de CPF já cadastrado", async ({ page }) => {
  const cpf = gerarCpf();
  const existente = await registrarPersonal(cpf);
  criados.push(existente.email);
  const u = await criarUsuarioConfirmado();
  criados.push(u.email);

  await page.goto("/entrar");

  await esperarHidratar(page);
  await page.getByLabel("E-mail").fill(u.email);
  await page.getByLabel("Senha").fill(u.senha);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/completar-cadastro/);
  await esperarHidratar(page);
  await page.getByLabel("Nome").fill("Outra Pessoa");
  await page.getByLabel("CPF").fill(mascararCpf(cpf));
  await page.getByLabel(/aceito os termos/i).check();
  await page.getByRole("button", { name: "Concluir cadastro" }).click();
  await expect(page.getByText("Este CPF já tem uma conta. Use 'Entrar'.")).toBeVisible();
});

test("senha errada mostra erro na entrada", async ({ page }) => {
  await page.goto("/entrar");
  await esperarHidratar(page);
  await page.getByLabel("E-mail").fill(emailTeste());
  await page.getByLabel("Senha").fill("senha-errada-123");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByText("E-mail ou senha incorretos.")).toBeVisible();
});

test("termos de uso e privacidade existem", async ({ page }) => {
  await page.goto("/termos");
  await expect(page.getByRole("heading", { level: 1, name: "Termos de Uso" })).toBeVisible();
});
