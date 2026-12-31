import { test, expect, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { apagarUsuariosPorEmail, clienteServico, emailTeste, esperarHidratar, gerarCpf, mascararCpf, registrarPersonal, senhaTeste } from "./ajuda";

// "Excluir minha conta" virou "Encerrar minha conta". Nada é apagado; o login é
// banido; a página sai do ar; o admin vê em "Encerrados" e pode reativar.
test.setTimeout(120000);
const criados: string[] = [];

test.afterEach(async () => {
  await apagarUsuariosPorEmail(criados.splice(0));
});

async function preencherEntrar(page: Page, u: { email: string; senha: string }) {
  await page.goto("/entrar");
  await esperarHidratar(page);
  await page.getByLabel("E-mail").fill(u.email);
  await page.getByLabel("Senha").fill(u.senha);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}

async function entrar(page: Page, u: { email: string; senha: string }) {
  await preencherEntrar(page, u);
  await expect(page).toHaveURL(/\/painel/, { timeout: 15000 });
}

test("celular: Minha conta explica a guarda de 5 anos e só encerra com ENCERRAR", async ({ page }, info) => {
  test.skip(info.project.name !== "celular-390", "só no celular");
  const u = await registrarPersonal(gerarCpf());
  criados.push(u.email);
  await entrar(page, u);
  await page.goto("/painel/conta");
  await esperarHidratar(page);
  await expect(page.getByRole("heading", { name: "Encerrar minha conta" })).toBeVisible();
  await expect(page.getByTestId("aviso-guarda")).toContainText("ficam guardados por 5 anos");
  await expect(page.getByRole("button", { name: /excluir/i })).toHaveCount(0);
  const botao = page.getByRole("button", { name: "Encerrar minha conta" });
  await expect(botao).toBeDisabled();
  await page.getByLabel("Para confirmar, digite ENCERRAR").fill("encerrar");
  await expect(botao).toBeDisabled();
  await page.getByLabel("Para confirmar, digite ENCERRAR").fill("ENCERRAR");
  await expect(botao).toBeEnabled();
  // Conta com senha: pede a senha atual; errada, nada muda.
  await page.getByLabel("Sua senha atual", { exact: true }).fill("senha-errada-123");
  await botao.click();
  await expect(page.getByText("Senha atual incorreta.")).toBeVisible();
  await expect(page).toHaveURL(/\/painel\/conta$/);
  const [conteudo, janela] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(conteudo).toBeLessThanOrEqual(janela);
});

test("encerrar: guarda tudo, não entra mais, recadastro avisa, admin vê em Encerrados e reativa", async ({ page, context }, info) => {
  test.skip(info.project.name !== "desktop-1280", "só no computador");
  const s = clienteServico();
  const cpf = gerarCpf();
  const u = await registrarPersonal(cpf);
  criados.push(u.email);
  const sufixo = randomBytes(3).toString("hex");
  const slug = `encerra-${sufixo}`;
  const nome = `Quitéria Encerra ${sufixo}`;
  expect((await s.from("contas").update({ nome }).eq("id", u.id)).error).toBeNull();
  expect((await s.from("personais").update({ slug, publicado: true }).eq("id", u.id)).error).toBeNull();
  expect((await s.from("alunos").insert({ personal_id: u.id, nome: "Aluno Guardado" })).error).toBeNull();
  const bytes = new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]);
  expect((await s.storage.from("cref").upload(`${u.id}/carteira.webp`, bytes, { contentType: "image/webp", upsert: true })).error).toBeNull();

  // Cobranças da renovação: a VENCIDA é cancelada ao encerrar; a PAGA nunca muda.
  const vencida = `sim_pay_venc_${sufixo}`;
  const paga = `sim_pay_paga_${sufixo}`;
  const hoje = new Date().toISOString().slice(0, 10);
  expect((await s.from("cobrancas").insert([
    { id: vencida, personal_id: u.id, tipo: "renovacao", plano_id: "plano1", valor: 30, vencimento: hoje, status: "VENCIDA" },
    { id: paga, personal_id: u.id, tipo: "renovacao", plano_id: "plano1", valor: 30, vencimento: hoje, status: "PAGA", pago_em: hoje },
  ])).error).toBeNull();

  // Página no ar (e no cache) antes de encerrar.
  await page.goto(`/${slug}`);
  await expect(page.getByRole("heading", { name: nome })).toBeVisible();

  await entrar(page, u);
  await page.goto("/painel/conta");
  await esperarHidratar(page);
  await page.getByLabel("Para confirmar, digite ENCERRAR").fill("ENCERRAR");
  await page.getByLabel("Sua senha atual", { exact: true }).fill(u.senha);
  await page.getByRole("button", { name: "Encerrar minha conta" }).click();
  await expect(page).toHaveURL(/\/entrar\?conta=encerrada/, { timeout: 30000 });
  await expect(page.getByTestId("aviso-conta-encerrada")).toContainText("Esta conta foi encerrada");

  // Nada foi apagado; o usuário existe e está banido.
  const { data: conta } = await s.from("contas").select("encerrada_em, guardar_ate").eq("id", u.id).single();
  expect(conta?.encerrada_em).toBeTruthy();
  expect(new Date(conta!.guardar_ate as string).getUTCFullYear()).toBe(new Date().getUTCFullYear() + 5);
  expect((await s.from("alunos").select("id").eq("personal_id", u.id)).data).toHaveLength(1);
  expect((await s.storage.from("cref").list(u.id)).data ?? []).toHaveLength(1);
  const { data: cobs } = await s.from("cobrancas").select("id, status").in("id", [vencida, paga]);
  expect(Object.fromEntries((cobs ?? []).map((c) => [c.id, c.status]))).toEqual({ [vencida]: "CANCELADA", [paga]: "PAGA" });
  const { data: usuario } = await s.auth.admin.getUserById(u.id);
  expect(usuario?.user?.banned_until).toBeTruthy();

  // A página saiu do ar (cache limpo) e o painel pede para entrar.
  await page.goto(`/${slug}`);
  await expect(page.getByRole("heading", { name: nome })).toHaveCount(0);
  await page.goto("/painel");
  await expect(page).toHaveURL(/\/entrar/, { timeout: 15000 });

  // Entrar de novo: recusado com a mensagem da conta encerrada.
  await preencherEntrar(page, u);
  await expect(page.getByText("Esta conta foi encerrada. Fale com o suporte para reativar.")).toBeVisible();
  await expect(page).toHaveURL(/\/entrar/);

  // Recadastro com o mesmo CPF (e-mail novo): o cadastro avisa antes de criar outro login.
  await page.goto("/cadastro");
  await esperarHidratar(page);
  await page.getByLabel("Nome").fill("Outra Tentativa");
  await page.getByLabel("E-mail").fill(emailTeste());
  await page.getByLabel("Senha").fill(senhaTeste());
  await page.getByLabel("CPF").fill(mascararCpf(cpf));
  await page.getByLabel("Li e aceito os termos de uso e a política de privacidade").check();
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(page.getByText("Não foi possível concluir o cadastro com estes dados. Se você já teve uma conta aqui, fale com o suporte.")).toBeVisible();

  // Admin: filtro "Encerrados", ficha com a guarda e "Reativar conta".
  const admin = await registrarPersonal(gerarCpf());
  criados.push(admin.email);
  expect((await s.from("papeis").insert({ conta_id: admin.id, papel: "admin" })).error).toBeNull();
  await context.clearCookies();
  await entrar(page, admin);
  await page.goto("/admin/personais");
  await esperarHidratar(page, 1);
  await page.getByLabel("Situação do cadastro").selectOption("encerrado");
  await page.getByLabel("Buscar por nome ou link").fill(sufixo);
  await page.getByRole("button", { name: "Buscar" }).click();
  await esperarHidratar(page, 1);
  const item = page.getByTestId("item-personal").filter({ hasText: nome });
  await expect(item).toHaveCount(1);
  await expect(item.getByTestId("situacao-cadastro")).toHaveText("Encerrado");
  await item.getByRole("link", { name: nome, exact: true }).click();
  await expect(page.getByRole("heading", { name: nome, level: 1 })).toBeVisible();
  await esperarHidratar(page, 1);
  await expect(page.getByTestId("conta-encerrada-em")).toBeVisible();
  await expect(page.getByTestId("guardar-ate")).toContainText(String(new Date().getFullYear() + 5));
  await expect(page.getByTestId("item-aluno-ficha")).toHaveCount(1);
  await expect(page.getByTestId("ficha-plano")).toBeVisible();
  await page.getByRole("button", { name: "Reativar conta" }).click();
  await page.getByRole("button", { name: "Confirmar reativação" }).click();
  await expect(page.getByTestId("ficha-cabecalho").getByTestId("situacao-cadastro")).toHaveText("Ativo", { timeout: 15000 });
  await expect(page.getByTestId("guardar-ate")).toHaveCount(0);

  // Reativada: o personal entra de novo e a página volta ao ar.
  await context.clearCookies();
  await entrar(page, u);
  await expect(page.getByRole("heading", { name: "Painel", level: 1 })).toBeVisible();
  await page.goto(`/${slug}`);
  await expect(page.getByRole("heading", { name: nome })).toBeVisible();
});

test("rota do expurgo: sem o segredo certo não roda", async ({ request }, info) => {
  test.skip(info.project.name !== "desktop-1280", "só no computador");
  const sem = await request.post("/api/expurgo");
  expect([401, 503]).toContain(sem.status());
  const errado = await request.get("/api/expurgo", { headers: { authorization: "Bearer errado" } });
  expect([401, 503]).toContain(errado.status());
});
