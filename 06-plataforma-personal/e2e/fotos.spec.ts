import { test, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { apagarUsuariosPorEmail, clienteServico, registrarPersonal, gerarCpf, esperarHidratar, forcarPlanoGratis } from "./ajuda";

test.setTimeout(90000);
const FIXTURES = "e2e/fixtures";
const criados: { id: string; email: string }[] = [];

test.afterEach(async () => {
  const lote = criados.splice(0);
  if (lote.length === 0) return;
  const servico = clienteServico();
  for (const u of lote) {
    const { data } = await servico.storage.from("portfolio").list(u.id);
    if (data?.length) await servico.storage.from("portfolio").remove(data.map((o) => `${u.id}/${o.name}`));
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

test("portfólio: limite do plano, recusa, legenda, ordem e exclusão", async ({ page }) => {
  const u = await registrarPersonal(gerarCpf());
  await forcarPlanoGratis(u.id);
  criados.push(u);
  await entrar(page, u);
  await page.goto("/painel/fotos");
  await esperarHidratar(page);
  await expect(page.getByTestId("contador-fotos")).toBeVisible();
  await expect(page.getByTestId("contador-fotos")).toHaveText("0 de 10 fotos");

  // Não é imagem: recusa antes de gastar vaga
  await page.getByLabel("Enviar fotos").setInputFiles(`${FIXTURES}/nao-imagem.txt`);
  await expect(page.getByText("Escolha um arquivo de imagem")).toBeVisible();
  await expect(page.getByTestId("contador-fotos")).toHaveText("0 de 10 fotos");
  const { count } = await clienteServico().from("fotos").select("id", { count: "exact", head: true }).eq("personal_id", u.id);
  expect(count).toBe(0);

  // Dez imagens (as cinco de teste, duas vezes) enchem o plano gratuito
  await page.getByLabel("Enviar fotos").setInputFiles([1, 2, 3, 4, 5, 1, 2, 3, 4, 5].map((n) => `${FIXTURES}/foto-${n}.png`));
  await expect(page.getByTestId("contador-fotos")).toHaveText("10 de 10 fotos", { timeout: 20000 });
  await expect(page.getByTestId("foto")).toHaveCount(10);
  await expect(page.getByText("Você chegou ao limite do seu plano.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Ver planos" })).toHaveAttribute("href", "/painel/plano");
  await expect(page.getByLabel("Enviar fotos")).toBeDisabled();

  // Cada foto tem arquivo no storage
  const servico = clienteServico();
  // O contador conta a vaga reservada; o último arquivo pode ainda estar subindo.
  await expect.poll(async () => (await servico.storage.from("portfolio").list(u.id)).data?.length).toBe(10);

  // Legenda
  const primeira = page.getByTestId("foto").first();
  await primeira.getByLabel("Legenda").fill("Aula ao ar livre");
  await primeira.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByTestId("foto").first().getByLabel("Legenda")).toHaveValue("Aula ao ar livre");
  // O campo já mostra o texto antes de o servidor gravar. O "Salvar" só desliga quando a legenda salva
  // volta do servidor (o cartão é recriado): esperar isso antes de recarregar evita a corrida.
  await expect(page.getByTestId("foto").first().getByRole("button", { name: "Salvar" })).toBeDisabled();
  await page.reload();
  await expect(page.getByTestId("foto").first().getByLabel("Legenda")).toHaveValue("Aula ao ar livre");

  // Ordem: descer a primeira
  await page.getByTestId("foto").first().getByRole("button", { name: "Descer foto" }).click();
  await expect(page.getByTestId("foto").nth(1).getByLabel("Legenda")).toHaveValue("Aula ao ar livre");
  await expect(page.getByTestId("foto").first().getByLabel("Legenda")).toHaveValue("");
  await page.reload();
  await expect(page.getByTestId("foto").nth(1).getByLabel("Legenda")).toHaveValue("Aula ao ar livre");
  await page.getByTestId("foto").nth(1).getByRole("button", { name: "Subir foto" }).click();
  await expect(page.getByTestId("foto").first().getByLabel("Legenda")).toHaveValue("Aula ao ar livre");

  // Apagar: libera vaga e remove o arquivo
  await page.getByTestId("foto").first().getByRole("button", { name: "Apagar foto" }).click();
  await page.getByRole("button", { name: "Confirmar" }).click();
  await expect(page.getByTestId("contador-fotos")).toHaveText("9 de 10 fotos");
  await expect(page.getByLabel("Enviar fotos")).toBeEnabled();
  const { data: restantes } = await servico.storage.from("portfolio").list(u.id);
  expect(restantes).toHaveLength(9);
});

async function abrirFotos(page: Page) {
  const u = await registrarPersonal(gerarCpf());
  await forcarPlanoGratis(u.id);
  criados.push(u);
  await entrar(page, u);
  await page.goto("/painel/fotos");
  await esperarHidratar(page);
  await expect(page.getByTestId("contador-fotos")).toBeVisible();
  return u;
}

test("fotos acima do limite aparecem como bloqueadas, as mais novas", async ({ page }) => {
  const u = await abrirFotos(page);
  // Admin/servidor insere além do limite, pedindo ao banco para ignorá-lo.
  const semLimite = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { "x-ignorar-limite": "on" } },
  });
  const base = Date.parse("2026-01-01T00:00:00Z");
  const lote = Array.from({ length: 12 }, (_, i) => ({
    personal_id: u.id, storage_path: `${u.id}/v${i}.webp`, ordem: i, criado_em: new Date(base + i * 60000).toISOString(),
  }));
  expect((await semLimite.from("fotos").insert(lote)).error).toBeNull();
  await page.reload();
  await expect(page.getByTestId("foto")).toHaveCount(12);
  await expect(page.getByTestId("contador-fotos")).toHaveText("12 de 10 fotos");
  await expect(page.getByText("Bloqueada: acima do limite do plano")).toHaveCount(2);
  for (const i of [10, 11]) await expect(page.getByTestId("foto").nth(i)).toContainText("Bloqueada: acima do limite do plano");
  for (const i of [0, 9]) await expect(page.getByTestId("foto").nth(i)).not.toContainText("Bloqueada");
  await expect(page.getByLabel("Enviar fotos")).toBeDisabled();
});

test("falha no envio do arquivo desfaz a reserva da vaga", async ({ page }) => {
  const u = await abrirFotos(page);
  await page.route("**/storage/v1/object/portfolio/**", (r) =>
    r.request().method() === "POST" ? r.fulfill({ status: 500, json: { message: "falha" } }) : r.continue(),
  );
  await page.getByLabel("Enviar fotos").setInputFiles(`${FIXTURES}/foto-1.png`);
  await expect(page.getByText("Não deu para enviar a foto")).toBeVisible();
  await expect(page.getByTestId("contador-fotos")).toHaveText("0 de 10 fotos");
  await expect(page.getByTestId("foto")).toHaveCount(0);
  const servico = clienteServico();
  const { count } = await servico.from("fotos").select("id", { count: "exact", head: true }).eq("personal_id", u.id);
  expect(count).toBe(0);
  expect((await servico.storage.from("portfolio").list(u.id)).data).toHaveLength(0);
});

test("imagem grande é reduzida a no máximo 1600 px antes do envio", async ({ page }) => {
  const u = await abrirFotos(page);
  const base64 = await page.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 3000; c.height = 2000;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#c33"; ctx.fillRect(0, 0, 3000, 2000);
    const blob: Blob = await new Promise((res) => c.toBlob((b) => res(b!), "image/png"));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = ""; for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin);
  });
  await page.getByLabel("Enviar fotos").setInputFiles({ name: "grande.png", mimeType: "image/png", buffer: Buffer.from(base64, "base64") });
  await expect(page.getByTestId("contador-fotos")).toHaveText("1 de 10 fotos", { timeout: 20000 });
  const { data } = await clienteServico().from("fotos").select("storage_path").eq("personal_id", u.id).single();
  const url = clienteServico().storage.from("portfolio").getPublicUrl(data!.storage_path).data.publicUrl;
  const tamanho = await page.evaluate(async (endereco) => {
    const bmp = await createImageBitmap(await (await fetch(endereco)).blob());
    return { w: bmp.width, h: bmp.height };
  }, url);
  expect(Math.max(tamanho.w, tamanho.h)).toBeLessThanOrEqual(1600);
  expect(tamanho).toEqual({ w: 1600, h: 1067 });
});
