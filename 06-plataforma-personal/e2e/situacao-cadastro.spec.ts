import { test, expect, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { apagarUsuariosPorEmail, clienteServico, esperarHidratar, gerarCpf, registrarPersonal } from "./ajuda";

// Situação do cadastro: o personal com perfil
// incompleto envia para análise; a página continua fora do ar (404) até o admin aprovar; no painel só a
// Agenda fica bloqueada (Fotos funciona). O admin aprova: página no ar e Agenda liberada. Depois o admin
// desativa com motivo: página fora do ar, etiqueta e motivo, Agenda bloqueada; ao reenviar, continua
// fora do ar até nova aprovação.

const criados: { id: string; email: string }[] = [];

test.afterEach(async () => {
  const lote = criados.splice(0);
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

test("em análise fica fora do ar e só a Agenda trava; o admin aprova, depois desativa com motivo", async ({ page, browser, baseURL }) => {
  test.setTimeout(180_000);
  const admin = await registrarPersonal(gerarCpf());
  criados.push(admin);
  const personal = await registrarPersonal(gerarCpf());
  criados.push(personal);
  const s = clienteServico();
  expect((await s.from("papeis").insert({ conta_id: admin.id, papel: "admin" })).error).toBeNull();

  const sufixo = randomBytes(3).toString("hex");
  const slug = `analise-${sufixo}`;
  const nome = `Helena Analise ${sufixo}`;
  // Perfil quase completo: sem foto de perfil e com o CREF só com número (falta a foto da carteira).
  expect((await s.from("contas").update({ nome }).eq("id", personal.id)).error).toBeNull();
  expect((await s.from("personais").update({
    slug, whatsapp: "11987654321", cep: "01310100", cidade: "São Paulo", uf: "SP",
    especialidades: ["Corrida"], sobre: "Treinos de corrida para iniciantes.", atendimento: ["online"],
    preco_aula: 90, cref_numero: "123456-G",
  }).eq("id", personal.id)).error).toBeNull();
  expect((await s.from("tipos_treino").insert({ personal_id: personal.id, nome: "Corrida" })).error).toBeNull();

  const visitanteCtx = await browser.newContext({ baseURL });
  const visitante = await visitanteCtx.newPage();
  const adminCtx = await browser.newContext({ baseURL });
  const adm = await adminCtx.newPage();

  // Ninguém vê a página ainda.
  expect((await visitante.goto(`/${slug}`))?.status()).toBe(404);

  // 1) O personal vê o que falta e envia para análise.
  await entrar(page, personal);
  await page.goto("/painel/perfil");
  await esperarHidratar(page, 2);
  await expect(page.getByTestId("situacao-cadastro")).toHaveText("Página ainda não publicada");
  const lista = page.getByTestId("lista-faltando");
  await expect(lista).toContainText("Foto de perfil");
  await expect(lista).toContainText("CREF");
  await expect(page.getByRole("button", { name: "Publicar", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Enviar para análise" }).click();
  await expect(page.getByTestId("situacao-cadastro")).toHaveText("Cadastro em análise");
  await expect(page.getByText("Sua página aparece depois da aprovação do administrador.", { exact: false })).toBeVisible();
  await expect(page.getByText("Pedido enviado. Sua página aparece depois que o administrador aprovar.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Enviar para análise" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Publicar", exact: true })).toHaveCount(0);
  await page.goto("/painel");
  await expect(page.getByTestId("situacao-cadastro")).toHaveText("Cadastro em análise");

  // 2) A página pública continua fora do ar.
  expect((await visitante.goto(`/${slug}`))?.status()).toBe(404);

  // 3) A Agenda fica bloqueada (também marcar aula e horários), com o que falta e os links.
  await page.goto("/painel/agenda");
  const bloqueio = page.getByTestId("bloqueio-agenda");
  await expect(bloqueio).toContainText("Disponível depois que o administrador aprovar seu cadastro");
  await expect(bloqueio.getByRole("link", { name: "Foto de perfil" })).toHaveAttribute("href", "/painel/perfil");
  await expect(bloqueio.getByRole("link", { name: "CREF" })).toHaveAttribute("href", "/painel/cref");
  await expect(page.getByRole("heading", { name: "Horários livres" })).toHaveCount(0);
  await page.goto("/painel/agenda/marcar");
  await expect(page.getByTestId("bloqueio-agenda")).toBeVisible();
  await page.goto("/painel/agenda/horarios");
  await expect(page.getByTestId("bloqueio-agenda")).toBeVisible();

  // 4) Fotos (e o resto do painel) funciona em análise.
  await page.goto("/painel/fotos");
  await expect(page.getByLabel("Enviar fotos")).toBeEnabled();
  await page.goto("/painel/treinos");
  await expect(page.getByRole("heading", { name: "Tipos de treino" })).toBeVisible();
  await expect(page.getByTestId("bloqueio-agenda")).toHaveCount(0);

  // 5) O admin filtra "Em análise", vê o que falta e aprova.
  await entrar(adm, admin);
  await adm.goto(`/admin/personais?situacao=em_analise&q=${sufixo}`);
  await esperarHidratar(adm, 1);
  await expect(adm.getByLabel("Situação do cadastro")).toHaveValue("em_analise");
  const item = adm.getByTestId("item-personal").filter({ hasText: nome });
  await expect(item).toHaveCount(1);
  await expect(item.getByTestId("situacao-cadastro")).toHaveText("Em análise");
  await expect(item.getByTestId("situacao-publicacao")).toHaveText("Fora do ar");
  await expect(item.getByTestId("faltando-admin")).toContainText("Foto de perfil, CREF");
  await expect(item).toContainText("CREF não enviado · 123456-G");
  await item.getByRole("button", { name: "Aprovar", exact: true }).click();
  // Com o filtro "em análise", o cadastro aprovado sai da lista.
  await expect(item).toHaveCount(0);

  // 6) A página vai ao ar e a Agenda libera.
  expect((await visitante.goto(`/${slug}`))?.status()).toBe(200);
  await expect(visitante.getByRole("heading", { level: 1, name: nome })).toBeVisible();
  await page.goto("/painel");
  await expect(page.getByTestId("situacao-cadastro")).toHaveText("Cadastro ativo");
  await page.goto("/painel/agenda");
  await expect(page.getByRole("heading", { name: "Horários livres" })).toBeVisible();
  await expect(page.getByTestId("bloqueio-agenda")).toHaveCount(0);

  // 7) O admin desativa: motivo obrigatório; a página sai do ar na hora.
  await adm.goto(`/admin/personais?q=${sufixo}`);
  await esperarHidratar(adm, 1);
  const ativo = adm.getByTestId("item-personal").filter({ hasText: nome });
  await expect(ativo.getByTestId("situacao-cadastro")).toHaveText("Ativo");
  await expect(ativo.getByTestId("situacao-publicacao")).toHaveText("No ar");
  await ativo.getByRole("button", { name: "Desativar" }).click();
  await ativo.getByRole("button", { name: "Confirmar desativação" }).click();
  await expect(ativo.getByText("Escreva o motivo.")).toBeVisible();
  await ativo.getByLabel("Motivo (o personal vai ver)").fill("Envie uma foto de perfil sua");
  await ativo.getByRole("button", { name: "Confirmar desativação" }).click();
  await expect(ativo.getByTestId("situacao-cadastro")).toHaveText("Desativado");
  await expect(ativo.getByTestId("situacao-publicacao")).toHaveText("Fora do ar");
  await expect(ativo).toContainText("Envie uma foto de perfil sua");
  expect((await visitante.goto(`/${slug}`))?.status()).toBe(404);

  // 8) O personal vê a etiqueta e o motivo no Início e no Perfil; a Agenda trava de novo.
  await page.goto("/painel");
  await expect(page.getByTestId("situacao-cadastro")).toHaveText("Cadastro desativado");
  await expect(page.getByTestId("situacao-motivo")).toHaveText("Envie uma foto de perfil sua");
  await page.goto("/painel/agenda");
  await expect(page.getByTestId("bloqueio-agenda")).toContainText("Envie uma foto de perfil sua");
  await page.goto("/painel/perfil");
  await esperarHidratar(page, 2);
  await expect(page.getByTestId("situacao-cadastro")).toHaveText("Cadastro desativado");
  await expect(page.getByTestId("situacao-motivo")).toHaveText("Envie uma foto de perfil sua");
  await expect(page.getByRole("button", { name: "Publicar", exact: true })).toHaveCount(0);

  // 9) Reenvia: fica em análise e continua fora do ar até o admin aprovar de novo.
  await page.getByRole("button", { name: "Enviar para análise" }).click();
  await expect(page.getByTestId("situacao-cadastro")).toHaveText("Cadastro em análise");
  await expect(page.getByTestId("situacao-motivo")).toHaveCount(0);
  expect((await visitante.goto(`/${slug}`))?.status()).toBe(404);
  await adm.goto(`/admin/personais?situacao=em_analise&q=${sufixo}`);
  await esperarHidratar(adm, 1);
  const deNovo = adm.getByTestId("item-personal").filter({ hasText: nome });
  await deNovo.getByRole("button", { name: "Aprovar", exact: true }).click();
  await expect(deNovo).toHaveCount(0);
  expect((await visitante.goto(`/${slug}`))?.status()).toBe(200);

  await visitanteCtx.close();
  await adminCtx.close();
});
