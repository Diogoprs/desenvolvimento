import { test, expect, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { apagarUsuariosPorEmail, clienteServico, esperarHidratar, gerarCpf, registrarPersonal } from "./ajuda";

// Tela Aprovações: o personal envia para análise; o admin vê "Aprovações (N)",
// abre o cadastro (dados, CREF e prévia da página), é barrado ao recusar sem motivo, verifica o CREF e
// aprova (página no ar); outro cadastro é recusado com motivo e o personal o vê.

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

test("o admin confere a fila, a prévia e o CREF, e aprova ou recusa com motivo", async ({ page, browser, baseURL }) => {
  test.setTimeout(180_000);
  const admin = await registrarPersonal(gerarCpf());
  const a = await registrarPersonal(gerarCpf());
  const b = await registrarPersonal(gerarCpf());
  criados.push(admin, a, b);
  const s = clienteServico();
  expect((await s.from("papeis").insert({ conta_id: admin.id, papel: "admin" })).error).toBeNull();

  const sufixo = randomBytes(3).toString("hex");
  const slugA = `aprova-${sufixo}`;
  const nomeA = `Marina Aprova ${sufixo}`;
  const nomeB = `Bruno Recusa ${sufixo}`;
  expect((await s.from("contas").update({ nome: nomeA }).eq("id", a.id)).error).toBeNull();
  expect((await s.from("contas").update({ nome: nomeB }).eq("id", b.id)).error).toBeNull();
  const perfil = {
    whatsapp: "11987654321", cep: "01310100", cidade: "São Paulo", uf: "SP",
    especialidades: ["Corrida"], atendimento: ["online"], preco_aula: 90,
  };
  expect((await s.from("personais").update({
    ...perfil, slug: slugA, sobre: `Sobre da Marina ${sufixo}.`, cref_numero: "123456-G", cref_uf: "SP",
  }).eq("id", a.id)).error).toBeNull();
  expect((await s.from("tipos_treino").insert({ personal_id: a.id, nome: "Corrida leve" })).error).toBeNull();
  expect((await s.from("academias").insert({ personal_id: a.id, nome: "Academia Central" })).error).toBeNull();
  // CREF de A: foto enviada e em análise (como se tivesse passado pela tela do CREF).
  const caminho = `${a.id}/carteira.png`;
  expect((await s.storage.from("cref").upload(caminho, readFileSync(FOTO), { contentType: "image/png" })).error).toBeNull();
  expect((await s.from("personais").update({
    cref_foto_path: caminho, cref_status: "em_analise", cref_enviado_em: new Date().toISOString(),
  }).eq("id", a.id)).error).toBeNull();
  // B já está em análise (pedido mais novo que o de A).
  expect((await s.from("personais").update({
    ...perfil, slug: `recusa-${sufixo}`,
    situacao_cadastro: "em_analise", analise_pedida_em: new Date(Date.now() + 3_600_000).toISOString(),
  }).eq("id", b.id)).error).toBeNull();

  const visitanteCtx = await browser.newContext({ baseURL });
  const visitante = await visitanteCtx.newPage();
  const adminCtx = await browser.newContext({ baseURL });
  const adm = await adminCtx.newPage();

  // 1) O personal A envia para análise pela tela do perfil.
  await entrar(page, a);
  await page.goto("/painel/perfil");
  await esperarHidratar(page, 2);
  await page.getByRole("button", { name: "Enviar para análise" }).click();
  await expect(page.getByTestId("situacao-cadastro")).toHaveText("Cadastro em análise");
  expect((await visitante.goto(`/${slugA}`))?.status()).toBe(404);

  // 2) O admin vê o número no menu e abre a fila.
  await entrar(adm, admin);
  await adm.goto("/admin");
  const menu = adm.getByRole("navigation", { name: "Administração" });
  await expect(menu.getByRole("link", { name: /^Aprovações \(\d+\)$/ })).toBeVisible();
  await menu.getByRole("link", { name: /^Aprovações/ }).click();
  await expect(adm).toHaveURL(/\/admin\/aprovacoes$/);
  const itemA = adm.getByTestId("item-aprovacao").filter({ hasText: nomeA });
  await expect(itemA).toHaveCount(1);
  await expect(adm.getByTestId("item-aprovacao").filter({ hasText: nomeB })).toHaveCount(1);
  await itemA.getByRole("link").click();

  // 3) O cadastro mostra dados, CREF e a prévia (sem links para os treinos nem 404).
  await expect(adm.getByRole("heading", { level: 1, name: nomeA })).toBeVisible();
  await esperarHidratar(adm, 1);
  await expect(adm.getByTestId("situacao-detalhe")).toHaveText("Em análise");
  await expect(adm.getByTestId("faltando-aprovacao")).toContainText("Foto de perfil");
  await expect(adm.getByTestId("cref-status")).toContainText("CREF em análise · 123456-G/SP");
  const foto = adm.getByRole("img", { name: /Carteira do CREF/ });
  await expect.poll(() => foto.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await expect(adm.getByRole("link", { name: "Consultar no CONFEF" })).toHaveAttribute("href", "https://www.confef.org.br/confef/registrados/");
  const previa = adm.getByTestId("previa-pagina");
  await expect(previa.getByRole("heading", { name: nomeA })).toBeVisible();
  await expect(previa).toContainText(`Sobre da Marina ${sufixo}.`);
  await expect(previa).toContainText("Corrida leve");
  await expect(previa).toContainText("Academia Central");
  expect((await visitante.goto(`/${slugA}`))?.status()).toBe(404);

  // 4) Recusar sem motivo é barrado e nada muda.
  await adm.getByRole("button", { name: "Recusar", exact: true }).click();
  await adm.getByRole("button", { name: "Confirmar recusa", exact: true }).click();
  await expect(adm.getByText("Escreva o motivo.")).toBeVisible();
  await expect(adm.getByTestId("situacao-detalhe")).toHaveText("Em análise");

  // 5) O selo do CREF é decidido na mesma tela.
  await adm.getByRole("button", { name: "Verificar CREF" }).click();
  await expect(adm.getByTestId("cref-status")).toContainText("CREF verificado");

  // 6) Aprova: abre o próximo (ou a fila) e a página pública vai ao ar com o selo.
  await adm.getByRole("button", { name: "Aprovar", exact: true }).click();
  await expect.poll(async () => (await s.from("personais").select("situacao_cadastro").eq("id", a.id).single()).data?.situacao_cadastro).toBe("ativo");
  await expect(adm).not.toHaveURL(new RegExp(a.id));
  expect((await visitante.goto(`/${slugA}`))?.status()).toBe(200);
  await expect(visitante.getByRole("heading", { level: 1, name: nomeA })).toBeVisible();
  await expect(visitante.getByText("CREF verificado")).toBeVisible();
  await adm.goto("/admin/aprovacoes");
  await expect(adm.getByTestId("item-aprovacao").filter({ hasText: nomeA })).toHaveCount(0);

  // 7) B é recusado com motivo; sai da fila e o personal vê o motivo.
  await adm.getByTestId("item-aprovacao").filter({ hasText: nomeB }).getByRole("link").click();
  await expect(adm.getByRole("heading", { level: 1, name: nomeB })).toBeVisible();
  await esperarHidratar(adm, 1);
  await adm.getByRole("button", { name: "Recusar", exact: true }).click();
  await adm.getByLabel("Motivo da recusa (o personal vai ver)").fill("Envie uma foto de perfil sua");
  await adm.getByRole("button", { name: "Confirmar recusa", exact: true }).click();
  await expect(adm).not.toHaveURL(new RegExp(b.id));
  await adm.goto("/admin/aprovacoes");
  await expect(adm.getByTestId("item-aprovacao").filter({ hasText: nomeB })).toHaveCount(0);
  const { data: linhaB } = await s.from("personais").select("situacao_cadastro, situacao_motivo").eq("id", b.id).single();
  expect(linhaB).toEqual({ situacao_cadastro: "desativado", situacao_motivo: "Envie uma foto de perfil sua" });

  // 8) Fila vazia: se não há mais ninguém esperando (o banco é compartilhado), a tela diz.
  const { count } = await s.from("personais").select("id", { count: "exact", head: true }).eq("situacao_cadastro", "em_analise");
  if (count === 0) await expect(adm.getByTestId("fila-vazia")).toHaveText("Nenhum cadastro aguardando.");

  // 9) Quem não é admin não entra.
  await page.goto("/admin/aprovacoes");
  await expect(page).toHaveURL(/\/painel$/);

  await visitanteCtx.close();
  await adminCtx.close();
});
