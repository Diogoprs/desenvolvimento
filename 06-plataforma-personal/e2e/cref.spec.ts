import { test, expect, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { apagarUsuariosPorEmail, clienteServico, esperarHidratar, gerarCpf, mascararCpf, registrarPersonal } from "./ajuda";

const FOTO = path.join(__dirname, "fixtures", "foto-1.png");
const criados: { id: string; email: string }[] = [];

test.afterEach(async () => {
  const lote = criados.splice(0);
  if (lote.length === 0) return;
  const s = clienteServico();
  for (const u of lote) {
    const { data } = await s.storage.from("cref").list(u.id);
    if (data?.length) await s.storage.from("cref").remove(data.map((f) => `${u.id}/${f.name}`));
  }
  await apagarUsuariosPorEmail(lote.map((u) => u.email));
});

async function entrar(page: Page, u: { email: string; senha: string }) {
  await page.goto("/entrar");
  await esperarHidratar(page);
  await page.getByLabel("E-mail").fill(u.email);
  await page.getByLabel("Senha").fill(u.senha);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/painel/);
}

test("o personal envia o CREF, o admin verifica e o selo aparece na página pública", async ({ page, context }) => {
  const cpf = gerarCpf();
  const personal = await registrarPersonal(cpf);
  criados.push(personal);
  const admin = await registrarPersonal(gerarCpf());
  criados.push(admin);
  const sufixo = randomBytes(3).toString("hex");
  const slug = `cref-${sufixo}`;
  const nome = `Rafael CREF ${sufixo}`;
  const s = clienteServico();
  expect((await s.from("contas").update({ nome }).eq("id", personal.id)).error).toBeNull();
  expect((await s.from("personais").update({ slug, publicado: true, cidade: "Curitiba", uf: "PR" }).eq("id", personal.id)).error).toBeNull();
  expect((await s.from("papeis").insert({ conta_id: admin.id, papel: "admin" })).error).toBeNull();

  // A página pública entra no cache sem o selo.
  await page.goto(`/${slug}`);
  await expect(page.getByRole("heading", { name: nome })).toBeVisible();
  await expect(page.getByText("CREF verificado")).toHaveCount(0);

  // O personal envia o CREF.
  await entrar(page, personal);
  await page.goto("/painel/cref");
  await esperarHidratar(page, 1);
  await expect(page.getByTestId("situacao-cref")).toContainText("ainda não enviou");
  await page.getByRole("button", { name: "Enviar para conferência" }).click();
  await expect(page.getByText("Informe o número do CREF.")).toBeVisible();
  await page.getByLabel("Número do CREF").fill("123456-G");
  await page.getByLabel("Estado do CREF").selectOption("SP");
  await page.getByLabel("Foto da carteira do CREF (frente)").setInputFiles(FOTO);
  await page.getByRole("button", { name: "Enviar para conferência" }).click();
  await expect(page.getByTestId("situacao-cref")).toContainText("Em análise");
  await expect(page.getByText("CREF 123456-G/SP")).toBeVisible();

  // Quem não é admin não entra no /admin.
  await page.goto("/admin/cref");
  await expect(page).toHaveURL(/\/painel$/);

  // O admin vê a fila e verifica.
  await context.clearCookies();
  await entrar(page, admin);
  await page.goto("/admin/cref");
  await esperarHidratar(page, 1);
  const item = page.getByTestId("item-cref").filter({ hasText: nome });
  await expect(item).toBeVisible();
  await expect(item).toContainText(mascararCpf(cpf));
  await expect(item).toContainText("CREF 123456-G/SP");
  const foto = item.getByRole("img", { name: /Carteira do CREF/ });
  await expect(foto).toBeVisible();
  await expect.poll(() => foto.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  const consulta = item.getByRole("link", { name: "Consultar no CONFEF" });
  await expect(consulta).toHaveAttribute("href", "https://www.confef.org.br/confef/registrados/");
  await expect(consulta).toHaveAttribute("target", "_blank");

  // Recusar sem motivo mostra erro e não decide nada.
  await item.getByRole("button", { name: "Recusar" }).click();
  await item.getByRole("button", { name: "Confirmar recusa" }).click();
  await expect(item.getByText("Explique o motivo da recusa.")).toBeVisible();

  await item.getByRole("button", { name: "Verificar" }).click();
  await expect(page.getByTestId("item-cref").filter({ hasText: nome })).toHaveCount(0);

  // O selo aparece na hora na página pública (cache revalidado pela etiqueta).
  await page.goto(`/${slug}`);
  await expect(page.getByText("CREF verificado")).toBeVisible();
});

test("anônimo em /admin vai para a entrada", async ({ page }) => {
  await page.goto("/admin/cref");
  await expect(page).toHaveURL(/\/entrar\?volta=%2Fadmin%2Fcref/);
});
