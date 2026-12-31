import { test, expect, type Page } from "@playwright/test";

// Só confere que o clique inicia o fluxo com provider=google: a navegação para o /auth/v1/authorize do
// Supabase é interceptada e não chega ao Google. O login real é testado à mão.
async function iniciarFluxo(page: Page, caminho: string, rotulo: string) {
  let capturada: URL | undefined;
  await page.route("**/auth/v1/authorize**", async (rota) => {
    capturada = new URL(rota.request().url());
    await rota.fulfill({ status: 200, contentType: "text/html", body: "<title>autorizar</title>" });
  });
  await page.goto(caminho);
  const botao = page.getByRole("button", { name: rotulo });
  await expect(botao).toBeVisible();
  await expect(page.locator("form[data-hidratado=true]")).toBeVisible();
  await botao.click();
  await expect.poll(() => capturada?.searchParams.get("provider")).toBe("google");
  expect(capturada!.searchParams.get("redirect_to")).toMatch(/\/auth\/callback$/);
  expect(capturada!.pathname).toBe("/auth/v1/authorize");
}

test("entrar: o botão Entrar com Google inicia o fluxo com provider=google", async ({ page }) => {
  await iniciarFluxo(page, "/entrar", "Entrar com Google");
});

test("cadastro: o botão Cadastrar com Google inicia o fluxo com provider=google", async ({ page }) => {
  await iniciarFluxo(page, "/cadastro", "Cadastrar com Google");
});

test("entrar: login do Google cancelado mostra o aviso", async ({ page }) => {
  await page.goto("/auth/callback?error=access_denied&error_code=access_denied");
  await expect(page).toHaveURL(/\/entrar\?erro=google_cancelado/);
  await expect(page.getByRole("alert").filter({ hasText: "cancelado" })).toBeVisible();
});

test("entrar: o botão do Google cabe na tela sem rolagem horizontal", async ({ page }) => {
  await page.goto("/entrar");
  const botao = page.getByRole("button", { name: "Entrar com Google" });
  await expect(botao).toBeVisible();
  const caixa = await botao.boundingBox();
  const largura = page.viewportSize()!.width;
  expect(caixa!.x).toBeGreaterThanOrEqual(0);
  expect(caixa!.x + caixa!.width).toBeLessThanOrEqual(largura);
  expect(caixa!.height).toBeGreaterThanOrEqual(44);
});
