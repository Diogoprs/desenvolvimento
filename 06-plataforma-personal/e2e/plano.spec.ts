import { test, expect, type Page } from "@playwright/test";
import { apagarUsuariosPorEmail, clienteServico, registrarPersonal, gerarCpf, esperarHidratar, forcarPlanoGratis } from "./ajuda";
import { somarUmMes, ultimoDiaExperiencia } from "../src/lib/planos/ciclo";

test.setTimeout(90000);
const criados: string[] = [];

test.afterEach(async () => {
  await apagarUsuariosPorEmail(criados.splice(0));
});

const hoje = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const somarDias = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

async function novoPersonal(page: Page) {
  const u = await registrarPersonal(gerarCpf());
  criados.push(u.email);
  await page.goto("/entrar");
  await esperarHidratar(page);
  await page.getByLabel("E-mail").fill(u.email);
  await page.getByLabel("Senha").fill(u.senha);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/painel/);
  return u;
}

async function semRolagemHorizontal(page: Page) {
  const largura = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(largura[0]).toBeLessThanOrEqual(largura[1]);
}

test("conta nova: período de experiência, 4 planos e sem rolagem lateral", async ({ page }) => {
  await novoPersonal(page);
  await page.goto("/painel/plano");
  await esperarHidratar(page);
  await expect(page.getByRole("heading", { name: "Seu plano: Plano 3" })).toBeVisible();
  await expect(page.getByText(`Período de experiência até ${dm(ultimoDiaExperiencia(hoje()))}`)).toBeVisible();
  await expect(page.locator("[data-plano]")).toHaveCount(4);
  await expect(page.locator('[data-plano="plano1"]')).toContainText("Até 20 itens");
  await expect(page.locator('[data-plano="plano3"]')).toContainText("R$ 50,00 por mês");
  await expect(page.getByRole("button", { name: "Assinar" })).toHaveCount(3);
  await page.getByRole("button", { name: "Assinar" }).first().click();
  await expect(page.getByLabel("CNPJ para a cobrança (opcional)")).toBeVisible();
  await expect(page.getByText(`Primeira cobrança em ${dm(somarUmMes(hoje()))}, quando seu mês livre acaba.`)).toBeVisible();
  await semRolagemHorizontal(page);
  expect(somarUmMes(hoje()) > hoje()).toBe(true);
});

test("plano vencido há mais de 3 dias mostra o aviso e o plano grátis", async ({ page }) => {
  const u = await novoPersonal(page);
  await forcarPlanoGratis(u.id);
  const { error } = await clienteServico().from("assinaturas").insert({
    personal_id: u.id, plano_id: "plano1", preco_contratado: 30, valido_ate: somarDias(-4),
  });
  expect(error).toBeNull();
  await page.goto("/painel/plano");
  await esperarHidratar(page);
  await expect(page.getByRole("heading", { name: "Seu plano: Grátis" })).toBeVisible();
  await expect(page.getByText("Seu plano venceu. Os itens acima de 10 estão bloqueados até o pagamento.")).toBeVisible();
  await semRolagemHorizontal(page);
});

test("assinatura ativa: subir não tem taxa, descer mostra a taxa de R$ 10,00, e Cancelar pede confirmação", async ({ page }) => {
  const u = await novoPersonal(page);
  await forcarPlanoGratis(u.id);
  const ate = somarDias(10);
  const { error } = await clienteServico().from("assinaturas").insert({
    personal_id: u.id, plano_id: "plano2", preco_contratado: 40, valido_ate: ate, asaas_subscription_id: "sub_teste_sem_asaas",
  });
  expect(error).toBeNull();
  await page.goto("/painel/plano");
  await esperarHidratar(page);
  await expect(page.getByRole("heading", { name: "Seu plano: Plano 2" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Trocar" })).toHaveCount(2);
  await page.locator('[data-plano="plano3"]').getByRole("button", { name: "Trocar" }).click();
  await expect(page.getByText("Sem taxa: o plano novo vale na hora. A partir da próxima cobrança, você paga R$ 50,00 por mês.")).toBeVisible();
  await page.locator('[data-plano="plano1"]').getByRole("button", { name: "Trocar" }).click();
  await expect(page.getByText(
    `Taxa de descida: R$ 10,00. Depois de paga, você segue no plano atual até ${dm(ate)} e passa para este plano a partir de ${dm(somarDias(11))}, por R$ 30,00 por mês.`,
    { exact: false },
  )).toBeVisible();
  await page.locator('[data-plano="gratis"]').scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "Cancelar assinatura" }).click();
  await expect(page.getByText(/continua valendo até o fim do período já pago/)).toBeVisible();
  await page.getByRole("button", { name: "Manter assinatura" }).click();
  await semRolagemHorizontal(page);
});

test("subida imediata: o plano maior vale na hora, sem taxa e sem cobrança nova", async ({ page }) => {
  test.skip(process.env.DEV_FERRAMENTAS !== "1", "precisa de DEV_FERRAMENTAS=1 para simular o Asaas");
  const u = await novoPersonal(page);
  await forcarPlanoGratis(u.id);
  const ate = somarDias(10);
  const x = Math.random().toString(16).slice(2, 10);
  const s = clienteServico();
  expect((await s.from("assinaturas").insert({
    personal_id: u.id, plano_id: "plano1", preco_contratado: 30, valido_ate: ate,
    asaas_customer_id: `sim_cus_${x}`, asaas_subscription_id: `sim_sub_${x}`,
  })).error).toBeNull();
  await page.goto("/painel/plano");
  await esperarHidratar(page);
  const linha = page.locator('[data-plano="plano3"]');
  await linha.getByRole("button", { name: "Trocar" }).click();
  await linha.getByRole("button", { name: "Confirmar troca" }).click();
  await expect(page.getByTestId("aviso-plano")).toContainText("Pronto: o plano novo já vale. O preço novo vem na próxima cobrança.");
  await expect(page.getByRole("heading", { name: "Seu plano: Plano 3" })).toBeVisible();
  const ass = (await s.from("assinaturas").select("plano_id, preco_contratado, valido_ate").eq("personal_id", u.id).single()).data!;
  expect(ass).toMatchObject({ plano_id: "plano3", preco_contratado: 50, valido_ate: ate });
  const { count } = await s.from("cobrancas").select("id", { count: "exact", head: true }).eq("personal_id", u.id).eq("tipo", "troca");
  expect(count).toBe(0);
});

test("descida com taxa: abre a fatura de R$ 10,00 e, depois de paga, agenda o plano menor para o próximo ciclo", async ({ page, browser }) => {
  test.skip(process.env.DEV_FERRAMENTAS !== "1", "precisa de DEV_FERRAMENTAS=1 para simular o Asaas");
  const u = await novoPersonal(page);
  await forcarPlanoGratis(u.id);
  const ate = somarDias(10);
  const x = Math.random().toString(16).slice(2, 10);
  const s = clienteServico();
  expect((await s.from("assinaturas").insert({
    personal_id: u.id, plano_id: "plano3", preco_contratado: 50, valido_ate: ate,
    asaas_customer_id: `sim_cus_${x}`, asaas_subscription_id: `sim_sub_${x}`,
  })).error).toBeNull();
  await page.route("https://sandbox.asaas.com/**", (r) => r.fulfill({ contentType: "text/html", body: "<h1>Fatura de teste</h1>" }));
  await page.goto("/painel/plano");
  await esperarHidratar(page);
  const linha = page.locator('[data-plano="plano1"]');
  await linha.getByRole("button", { name: "Trocar" }).click();
  await linha.getByRole("button", { name: "Confirmar troca" }).click();
  await page.waitForURL(/https:\/\/sandbox\.asaas\.com\/i\/sim_pay_/);
  const taxa = (await s.from("cobrancas").select("id, valor, status, plano_id").eq("personal_id", u.id).eq("tipo", "troca").single()).data!;
  expect(taxa).toMatchObject({ valor: 10, status: "PENDENTE", plano_id: "plano1" });
  // Antes de pagar, nada muda.
  expect((await s.from("assinaturas").select("plano_id, plano_proximo").eq("personal_id", u.id).single()).data).toMatchObject({ plano_id: "plano3", plano_proximo: null });

  // O admin simula o pagamento da taxa.
  const admin = await registrarPersonal(gerarCpf());
  criados.push(admin.email);
  expect((await s.from("papeis").insert({ conta_id: admin.id, papel: "admin" })).error).toBeNull();
  const ctx = await browser.newContext();
  const pa = await ctx.newPage();
  await pa.goto("/entrar");
  await esperarHidratar(pa);
  await pa.getByLabel("E-mail").fill(admin.email);
  await pa.getByLabel("Senha").fill(admin.senha);
  await pa.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(pa).toHaveURL(/\/(painel|admin)/);
  await pa.goto("/admin/assinaturas");
  await esperarHidratar(pa, 1);
  await pa.getByLabel("Cobrança a simular").selectOption(`cobranca:${taxa.id}`);
  await pa.getByRole("button", { name: "Simular pagamento" }).click();
  await expect(pa.getByText("Pagamento simulado e processado.")).toBeVisible();
  await ctx.close();

  await page.goto("/painel/plano");
  await esperarHidratar(page);
  await expect(page.getByRole("heading", { name: "Seu plano: Plano 3" })).toBeVisible();
  await expect(page.getByTestId("descida-agendada")).toContainText(`a partir de ${dm(somarDias(11))} você passa para o Plano 1`);
  const ass = (await s.from("assinaturas").select("plano_id, plano_proximo, preco_proximo, plano_proximo_desde").eq("personal_id", u.id).single()).data!;
  expect(ass).toMatchObject({ plano_id: "plano3", plano_proximo: "plano1", preco_proximo: 30, plano_proximo_desde: somarDias(11) });
  // Cancelar a assinatura mantém a descida paga: a confirmação diz que a próxima renovação é no plano menor.
  await page.getByRole("button", { name: "Cancelar assinatura" }).click();
  await expect(page.getByText("a próxima renovação, agora manual, já é no Plano 1")).toBeVisible();
  await expect(page.getByText("Depois, você volta ao plano grátis.")).toHaveCount(0);
  await page.getByRole("button", { name: "Manter assinatura" }).click();
});

test("primeira fatura em aberto: Pagamento pendente, abrir a fatura e cancelar; nunca Assinar", async ({ page }) => {
  const u = await novoPersonal(page);
  await forcarPlanoGratis(u.id); // fora do mês livre
  // id falso e link guardado pelo assinar: a tela não precisa falar com o Asaas
  const fatura = "https://sandbox.asaas.com/i/fatura-de-teste";
  const { error } = await clienteServico().from("assinaturas").insert({
    personal_id: u.id, plano_id: "plano2", preco_contratado: 40, valido_ate: null,
    asaas_subscription_id: "sub_teste_pendente", fatura_pendente_url: fatura,
  });
  expect(error).toBeNull();
  await page.goto("/painel/plano");
  await esperarHidratar(page);
  await expect(page.getByRole("heading", { name: "Pagamento pendente" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Abrir a fatura" })).toHaveAttribute("href", fatura);
  await expect(page.getByRole("button", { name: "Assinar" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Trocar" })).toHaveCount(0);
  await page.getByRole("button", { name: "Cancelar assinatura" }).click();
  await expect(page.getByText("A fatura em aberto é cancelada e você pode escolher outro plano.")).toBeVisible();
  await page.getByRole("button", { name: "Manter assinatura" }).click();
  await semRolagemHorizontal(page);
});

test("assinatura criada no mês livre: primeira cobrança agendada, sem cara de erro", async ({ page }) => {
  const u = await novoPersonal(page);
  const fatura = "https://sandbox.asaas.com/i/fatura-de-teste";
  const { error } = await clienteServico().from("assinaturas").insert({
    personal_id: u.id, plano_id: "plano2", preco_contratado: 40, valido_ate: null,
    asaas_subscription_id: "sub_teste_mes_livre", fatura_pendente_url: fatura,
  });
  expect(error).toBeNull();
  await page.goto("/painel/plano");
  await esperarHidratar(page);
  await expect(page.getByRole("heading", { name: "Assinatura criada" })).toBeVisible();
  await expect(page.getByText(`Primeira cobrança em ${dm(somarUmMes(hoje()))}, quando seu mês livre acaba.`)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pagamento pendente" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Abrir a fatura" })).toHaveAttribute("href", fatura);
  await expect(page.getByRole("button", { name: "Assinar" })).toHaveCount(0);
  await semRolagemHorizontal(page);
});

test("o aviso de limite leva para a tela do plano", async ({ page }) => {
  const u = await novoPersonal(page);
  await forcarPlanoGratis(u.id);
  const servico = clienteServico();
  for (let i = 1; i <= 10; i++) {
    expect((await servico.from("academias").insert({ personal_id: u.id, nome: `Academia ${i}` })).error).toBeNull();
  }
  await page.goto("/painel/academias");
  await esperarHidratar(page, 1);
  await page.getByRole("link", { name: "Ver planos" }).click();
  await expect(page).toHaveURL(/\/painel\/plano$/);
  await expect(page.getByRole("heading", { name: "Meu plano" })).toBeVisible();
});
