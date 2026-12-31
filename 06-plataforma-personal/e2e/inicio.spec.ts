import { test, expect } from "@playwright/test";

test("página inicial apresenta a plataforma e leva ao cadastro do personal", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Treinador e Treinados" })).toBeVisible();
  const link = page.getByRole("link", { name: "Sou personal" });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", "/cadastro");
});
