import { test, expect, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { apagarUsuariosPorEmail, clienteServico, esperarHidratar, forcarPlanoGratis, gerarCpf, registrarPersonal } from "./ajuda";

const criados: { id: string; email: string }[] = [];

test.afterEach(async () => {
  const lote = criados.splice(0);
  await apagarUsuariosPorEmail(lote.map((u) => u.email));
  // O banco de desenvolvimento é compartilhado: devolve o plano1 ao valor original.
  await clienteServico().from("planos").update({ limite: 20, preco: 30, ativo: true }).eq("id", "plano1");
});

async function entrar(page: Page, u: { email: string; senha: string }) {
  await page.goto("/entrar");
  await esperarHidratar(page);
  await page.getByLabel("E-mail").fill(u.email);
  await page.getByLabel("Senha").fill(u.senha);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/painel/);
}

async function criarAdmin() {
  const admin = await registrarPersonal(gerarCpf());
  criados.push(admin);
  expect((await clienteServico().from("papeis").insert({ conta_id: admin.id, papel: "admin" })).error).toBeNull();
  return admin;
}

test("o admin busca um personal, desativa (a página dá 404) e reativa", async ({ page, context }) => {
  const admin = await criarAdmin();
  const personal = await registrarPersonal(gerarCpf());
  criados.push(personal);
  const sufixo = randomBytes(3).toString("hex");
  const slug = `adm-${sufixo}`;
  const nome = `Zuleica Admin ${sufixo}`;
  const s = clienteServico();
  expect((await s.from("contas").update({ nome }).eq("id", personal.id)).error).toBeNull();
  expect((await s.from("personais").update({ slug, publicado: true, cidade: "Curitiba", uf: "PR" }).eq("id", personal.id)).error).toBeNull();
  await forcarPlanoGratis(personal.id);

  // A página pública entra no cache.
  await page.goto(`/${slug}`);
  await expect(page.getByRole("heading", { name: nome })).toBeVisible();

  // Quem não é admin não entra.
  await entrar(page, personal);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/painel$/);

  await context.clearCookies();
  await entrar(page, admin);
  await page.goto("/admin/personais");
  await esperarHidratar(page, 1);
  await expect(page.getByRole("navigation", { name: "Administração" })).toBeVisible();
  await page.getByLabel("Buscar por nome ou link").fill(`admin ${sufixo}`);
  await page.getByRole("button", { name: "Buscar" }).click();
  await esperarHidratar(page, 1);
  const item = page.getByTestId("item-personal").filter({ hasText: nome });
  await expect(item).toHaveCount(1);
  await expect(item).toContainText("Grátis");
  await expect(item.getByTestId("situacao-cadastro")).toHaveText("Ativo");
  await expect(item.getByTestId("situacao-publicacao")).toHaveText("No ar");

  // Desativar exige motivo (substitui o antigo "Despublicar").
  await item.getByRole("button", { name: "Desativar" }).click();
  await item.getByRole("button", { name: "Confirmar desativação" }).click();
  await expect(item.getByText("Escreva o motivo.")).toBeVisible();
  await item.getByLabel("Motivo (o personal vai ver)").fill("Denúncia de teste");
  await item.getByRole("button", { name: "Confirmar desativação" }).click();
  await expect(item.getByTestId("situacao-cadastro")).toHaveText("Desativado");
  await expect(item.getByTestId("situacao-publicacao")).toHaveText("Fora do ar");

  const resp = await page.goto(`/${slug}`);
  expect(resp?.status()).toBe(404);

  await page.goto(`/admin/personais?q=${slug}`);
  await esperarHidratar(page, 1);
  await page.getByTestId("item-personal").filter({ hasText: nome }).getByRole("button", { name: "Reativar" }).click();
  await expect(page.getByTestId("situacao-cadastro")).toHaveText("Ativo");
  await expect(page.getByTestId("situacao-publicacao")).toHaveText("No ar");
  const volta = await page.goto(`/${slug}`);
  expect(volta?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: nome })).toBeVisible();
});

test("o admin edita um plano", async ({ page }) => {
  const admin = await criarAdmin();
  await entrar(page, admin);
  await page.goto("/admin/planos");
  await esperarHidratar(page, 1);
  const form = page.getByTestId("plano-plano1");
  await form.getByLabel("Limite de itens (Plano 1)").fill("0");
  await form.getByRole("button", { name: "Salvar Plano 1" }).click();
  await expect(form.getByText("O limite deve ser de pelo menos 1.")).toBeVisible();
  await form.getByLabel("Limite de itens (Plano 1)").fill("12");
  await form.getByLabel("Preço por mês em R$ (Plano 1)").fill("35,00");
  await form.getByRole("button", { name: "Salvar Plano 1" }).click();
  await expect(form.getByText("Plano salvo.")).toBeVisible();
  // O plano Grátis não deixa mexer em preço nem situação.
  await expect(page.getByTestId("plano-gratis").getByLabel("Preço por mês em R$ (Grátis)")).toBeDisabled();
});

test("assinaturas: destaca o pago fora do ciclo e simula um pagamento (DEV_FERRAMENTAS=1)", async ({ page }) => {
  const admin = await criarAdmin();
  const personal = await registrarPersonal(gerarCpf());
  criados.push(personal);
  const sufixo = randomBytes(3).toString("hex");
  const nome = `Wilma Assina ${sufixo}`;
  const s = clienteServico();
  expect((await s.from("contas").update({ nome }).eq("id", personal.id)).error).toBeNull();
  expect((await s.from("personais").update({ slug: `ass-${sufixo}`, cidade: "Curitiba", uf: "PR" }).eq("id", personal.id)).error).toBeNull();
  await forcarPlanoGratis(personal.id);
  expect((await s.from("assinaturas").insert({
    personal_id: personal.id, plano_id: "plano1", preco_contratado: 30, valido_ate: null,
  })).error).toBeNull();
  expect((await s.from("cobrancas").insert({
    id: `pay_e2e_${sufixo}`, personal_id: personal.id, tipo: "troca", plano_id: "plano2", valor: 12.5,
    vencimento: "2026-12-01", status: "PAGA_FORA_DO_CICLO", pago_em: "2026-12-02",
  })).error).toBeNull();

  await entrar(page, admin);
  await page.goto("/admin/assinaturas");
  await expect(page.getByRole("heading", { name: "Assinaturas", level: 1 })).toBeVisible();
  const fora = page.getByTestId("fora-do-ciclo");
  await expect(fora).toContainText("Pago fora do ciclo — devolver manualmente");
  await expect(fora).toContainText(nome);
  await expect(page.getByTestId("item-assinatura").filter({ hasText: nome })).toContainText("aguardando o primeiro pagamento");

  if (process.env.DEV_FERRAMENTAS !== "1") {
    await expect(page.getByTestId("simular-pagamento")).toHaveCount(0);
    return;
  }
  await esperarHidratar(page, 1);
  const valor = await page.locator("#alvo-simulacao option", { hasText: `${nome}: nova mensalidade` }).getAttribute("value");
  await page.getByLabel("Cobrança a simular").selectOption(valor!);
  await page.getByRole("button", { name: "Simular pagamento" }).click();
  await expect(page.getByText("Pagamento simulado e processado.")).toBeVisible();
  await expect(page.getByTestId("item-assinatura").filter({ hasText: nome })).toContainText("vale até");

  await page.goto(`/admin/personais?q=${nome.split(" ").pop()}`);
  await esperarHidratar(page, 1);
  await expect(page.getByTestId("item-personal").filter({ hasText: nome })).toContainText(/Plano 1 até \d{2}\/\d{2}\/\d{4}/);
});

test("pendências no Asaas: o admin marca como resolvida com uma nota, que fica registrada", async ({ page }) => {
  const admin = await criarAdmin();
  const s = clienteServico();
  const asaasId = `pay_e2e_pend_${randomBytes(4).toString("hex")}`;
  const { data, error } = await s.from("pendencias_asaas")
    .insert({ tipo: "cancelar_cobranca", asaas_id: asaasId, ultimo_erro: "ASAAS_HTTP_500" }).select("id").single();
  expect(error).toBeNull();
  try {
    await entrar(page, admin);
    await page.goto("/admin/assinaturas");
    await esperarHidratar(page, 1);
    const item = page.getByTestId("pendencias-asaas").getByRole("listitem").filter({ hasText: asaasId });
    await expect(item).toBeVisible();
    await item.getByRole("button", { name: "Marcar como resolvida" }).click();
    await item.getByLabel("O que foi feito? (fica registrado)").fill("ok");
    await item.getByRole("button", { name: "Confirmar" }).click();
    await expect(item.getByRole("alert")).toBeVisible(); // nota curta demais
    await item.getByLabel("O que foi feito? (fica registrado)").fill("Cobrança cancelada pelo painel do Asaas");
    await item.getByRole("button", { name: "Confirmar" }).click();
    await expect(page.getByTestId("pendencias-asaas").getByRole("listitem").filter({ hasText: asaasId })).toHaveCount(0);
    const p = (await s.from("pendencias_asaas").select("resolvido_em, resolucao, resolvido_por, resolucao_nota").eq("id", data!.id).single()).data!;
    expect(p).toMatchObject({ resolucao: "manual", resolvido_por: admin.id, resolucao_nota: "Cobrança cancelada pelo painel do Asaas" });
    expect(p.resolvido_em).not.toBeNull();
  } finally {
    await s.from("pendencias_asaas").delete().eq("id", data!.id);
  }
});
