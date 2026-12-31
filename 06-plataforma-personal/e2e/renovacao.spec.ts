// Renovação manual por padrão, automática opcional e janela de renovação.
// O Asaas não é chamado: a cobrança de renovação em aberto é semeada no banco (com link falso) e o
// "Renovar por 1 mês" a reaproveita; o pagamento é confirmado pelo simulador do admin.
import { test, expect, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { somarUmMes } from "../src/lib/planos/ciclo";
import { apagarUsuariosPorEmail, clienteServico, esperarHidratar, forcarPlanoGratis, gerarCpf, registrarPersonal } from "./ajuda";

test.setTimeout(120_000);
const criados: { id: string; email: string }[] = [];

test.afterEach(async () => {
  await apagarUsuariosPorEmail(criados.splice(0).map((u) => u.email));
});

const hoje = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const somarDias = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const brl = (n: number) => `R$ ${n.toFixed(2).replace(".", ",")}`;
const FATURA = "https://sandbox.asaas.com/i/renovacao-de-teste";

async function novoPersonal() {
  const u = await registrarPersonal(gerarCpf());
  criados.push(u);
  return u;
}

async function entrar(page: Page, u: { email: string; senha: string }) {
  await page.goto("/entrar");
  await esperarHidratar(page);
  await page.getByLabel("E-mail").fill(u.email);
  await page.getByLabel("Senha").fill(u.senha);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/painel/);
}

async function semRolagemHorizontal(page: Page) {
  const [rolagem, janela] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(rolagem).toBeLessThanOrEqual(janela);
}

async function precoPlano1(): Promise<number> {
  const { data } = await clienteServico().from("planos").select("preco").eq("id", "plano1").single();
  return Number(data!.preco);
}

test("contratar: a caixa Renovação automática vem desmarcada", async ({ page }) => {
  const u = await novoPersonal();
  await entrar(page, u);
  await page.goto("/painel/plano");
  await esperarHidratar(page);
  await page.locator('[data-plano="plano1"]').getByRole("button", { name: "Assinar" }).click();
  const caixa = page.locator('[data-plano="plano1"]').getByRole("checkbox", { name: "Renovação automática" });
  await expect(caixa).toBeVisible();
  await expect(caixa).not.toBeChecked();
  await expect(page.getByText("Desmarcada, você paga só este mês e renova quando quiser.")).toBeVisible();
  await caixa.check();
  await expect(page.getByText("A cobrança se repete todo mês na mesma data.")).toBeVisible();
  await semRolagemHorizontal(page);
});

test("plano vencido sem renovação automática: a faixa vermelha abre a janela, renova e o plano volta", async ({ page, browser }) => {
  test.skip(process.env.DEV_FERRAMENTAS !== "1", "precisa de DEV_FERRAMENTAS=1 para simular o pagamento");
  const u = await novoPersonal();
  await forcarPlanoGratis(u.id);
  const servico = clienteServico();
  const preco = await precoPlano1();
  // Contratado sem renovação automática (nenhuma assinatura no Asaas) e vencido há 4 dias (passou o prazo para regularizar).
  expect((await servico.from("assinaturas").insert({
    personal_id: u.id, plano_id: "plano1", preco_contratado: preco, valido_ate: somarDias(-4), asaas_customer_id: "cus_teste_e2e",
  })).error).toBeNull();
  const idCobranca = `pay_e2e_ren_${randomBytes(4).toString("hex")}`;
  expect((await servico.from("cobrancas").insert({
    id: idCobranca, personal_id: u.id, tipo: "renovacao", plano_id: "plano1", valor: preco, vencimento: hoje(),
    status: "PENDENTE", fatura_url: FATURA,
  })).error).toBeNull();

  await entrar(page, u);
  await page.goto("/painel/agenda");
  const faixa = page.getByTestId("faixa-plano");
  await expect(faixa).toHaveAttribute("data-tom", "vencido");
  await expect(faixa).toContainText("Seu plano venceu");
  await expect(faixa).toBeEnabled(); // hidratada

  // Abre a janela: título, plano, preço, ações; Esc fecha e o foco volta para a faixa.
  await faixa.click();
  const janela = page.getByRole("dialog", { name: "Renove seu plano" });
  await expect(janela).toBeVisible();
  await expect(janela).toContainText(`Plano 1 · ${brl(preco)} por mês`);
  await expect(janela.getByRole("button", { name: "Renovar por 1 mês" })).toBeVisible();
  await expect(janela.getByRole("checkbox", { name: "Renovação automática" })).not.toBeChecked();
  await expect(janela.getByRole("link", { name: "Trocar de plano" })).toHaveAttribute("href", "/painel/plano");
  await semRolagemHorizontal(page);
  await page.keyboard.press("Escape");
  await expect(janela).toBeHidden();
  await expect(faixa).toBeFocused();

  // Renovar: reaproveita a cobrança em aberto e vai para a fatura (o Asaas fica de fora do teste).
  await page.route("https://sandbox.asaas.com/**", (r) => r.fulfill({ contentType: "text/html", body: "<h1>Fatura de teste</h1>" }));
  await faixa.click();
  await janela.getByRole("button", { name: "Renovar por 1 mês" }).click();
  await page.waitForURL(FATURA);
  const { count } = await servico.from("cobrancas").select("id", { count: "exact", head: true }).eq("personal_id", u.id).eq("tipo", "renovacao");
  expect(count).toBe(1); // nenhuma cobrança nova

  // O admin simula o pagamento confirmado da renovação.
  const admin = await novoPersonal();
  expect((await servico.from("papeis").insert({ conta_id: admin.id, papel: "admin" })).error).toBeNull();
  const ctxAdmin = await browser.newContext();
  const paginaAdmin = await ctxAdmin.newPage();
  await entrar(paginaAdmin, admin);
  await paginaAdmin.goto("/admin/assinaturas");
  await esperarHidratar(paginaAdmin, 1);
  await expect(paginaAdmin.locator(`#alvo-simulacao option[value="cobranca:${idCobranca}"]`)).toContainText("mês avulso");
  await paginaAdmin.getByLabel("Cobrança a simular").selectOption(`cobranca:${idCobranca}`);
  await paginaAdmin.getByRole("button", { name: "Simular pagamento" }).click();
  await expect(paginaAdmin.getByText("Pagamento simulado e processado.")).toBeVisible();
  await paginaAdmin.goto(`/admin/personais/${u.id}`);
  await expect(paginaAdmin.getByTestId("renovacao-automatica")).toHaveText("Renovação automática: não");
  await ctxAdmin.close();

  // O plano volta: um mês a partir do dia do pagamento.
  await page.goto("/painel");
  await expect(faixa).toContainText(`Plano 1 até ${dm(somarUmMes(hoje()))}`);
  await expect(faixa).toHaveAttribute("data-tom", "normal");
  await expect(faixa).toHaveAttribute("href", "/painel/plano");
});

test("aviso dos últimos dias: abre a janela só na renovação manual; a caixa mostra a renovação atual", async ({ page }) => {
  const u = await novoPersonal();
  await forcarPlanoGratis(u.id);
  const servico = clienteServico();
  const ate = somarDias(2);
  expect((await servico.from("assinaturas").insert({
    personal_id: u.id, plano_id: "plano1", preco_contratado: 30, valido_ate: ate,
  })).error).toBeNull();

  await entrar(page, u);
  await page.goto("/painel/agenda");
  const faixa = page.getByTestId("faixa-plano");
  await expect(faixa).toHaveAttribute("data-tom", "aviso");
  await expect(faixa).toBeEnabled();
  await faixa.click();
  const janela = page.getByRole("dialog", { name: "Seu plano vence em breve" });
  await expect(janela).toBeVisible();
  await expect(janela).toContainText(`Renovando agora, ele passa a valer até ${dm(somarUmMes(ate))}.`);
  await janela.getByRole("button", { name: "Fechar" }).click();
  await expect(janela).toBeHidden();
  await expect(faixa).toBeFocused();

  // Tela do plano: bloco Renovação com a caixa desmarcada (manual) e o botão de renovar.
  await page.goto("/painel/plano");
  await esperarHidratar(page);
  const bloco = page.getByRole("region", { name: "Renovação" });
  await expect(bloco.getByRole("checkbox", { name: "Renovação automática" })).not.toBeChecked();
  await expect(bloco.getByRole("button", { name: "Renovar por 1 mês" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancelar assinatura" })).toHaveCount(0);
  await semRolagemHorizontal(page);

  // Com renovação automática (assinatura no Asaas), o aviso é só o link para o plano.
  expect((await servico.from("assinaturas").update({ asaas_subscription_id: "sub_teste_e2e" }).eq("personal_id", u.id)).error).toBeNull();
  await page.goto("/painel/agenda");
  await expect(faixa).toHaveAttribute("data-tom", "aviso");
  await expect(faixa).toHaveAttribute("href", "/painel/plano");
  await page.goto("/painel/plano");
  await esperarHidratar(page);
  await expect(bloco.getByRole("checkbox", { name: "Renovação automática" })).toBeChecked();
  await expect(bloco).toContainText(`a próxima cobrança vence em ${dm(ate)}`);
  await expect(bloco.getByRole("button", { name: "Renovar por 1 mês" })).toHaveCount(0);
});

test("próximo mês já pago em plano menor: o plano atual segue até o fim do ciclo e a troca espera", async ({ page }) => {
  const u = await novoPersonal();
  await forcarPlanoGratis(u.id);
  const ate = somarDias(10);
  const desde = somarDias(11);
  expect((await clienteServico().from("assinaturas").insert({
    personal_id: u.id, plano_id: "plano3", preco_contratado: 50, valido_ate: somarUmMes(ate),
    plano_proximo: "plano1", preco_proximo: 30, plano_proximo_desde: desde,
  })).error).toBeNull();

  await entrar(page, u);
  await page.goto("/painel/plano");
  await esperarHidratar(page);
  await expect(page.getByRole("heading", { name: "Seu plano: Plano 3" })).toBeVisible();
  await expect(page.getByText(`O próximo mês já está pago: a partir de ${dm(desde)} você passa para o Plano 1.`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Trocar" })).toHaveCount(0);
  // A renovação seguinte é do plano menor, pelo preço já contratado dele.
  await expect(page.getByRole("region", { name: "Renovação" })).toContainText(`Plano 1 · ${brl(30)} por mês`);
  await semRolagemHorizontal(page);
});

test("taxa de descida abandonada: a janela e Meu plano oferecem Desistir da descida no lugar de Renovar", async ({ page }) => {
  // O clique em "Desistir da descida" chama o Asaas (cancelar a taxa); o efeito no banco é coberto pelo
  // teste de banco (tests/db/renovacao-manual.test.ts) e pelos testes de unidade do núcleo.
  const u = await novoPersonal();
  await forcarPlanoGratis(u.id);
  const servico = clienteServico();
  const ate = somarDias(2);
  expect((await servico.from("assinaturas").insert({
    personal_id: u.id, plano_id: "plano3", preco_contratado: 50, valido_ate: ate,
  })).error).toBeNull();
  expect((await servico.from("cobrancas").insert({
    id: `pay_e2e_troca_${randomBytes(4).toString("hex")}`, personal_id: u.id, tipo: "troca", plano_id: "plano1", valor: 10,
    vencimento: hoje(), status: "PENDENTE", ciclo_valido_ate: ate,
  })).error).toBeNull();

  await entrar(page, u);
  await page.goto("/painel/agenda");
  const faixa = page.getByTestId("faixa-plano");
  await expect(faixa).toBeEnabled();
  await faixa.click();
  const janela = page.getByRole("dialog", { name: "Seu plano vence em breve" });
  await expect(janela.getByTestId("troca-em-aberto")).toContainText(`Você começou a descida para o Plano 1 e a taxa de ${brl(10)} está em aberto.`);
  await expect(janela.getByRole("button", { name: "Desistir da descida" })).toBeEnabled();
  await expect(janela.getByRole("button", { name: "Renovar por 1 mês" })).toHaveCount(0);
  await semRolagemHorizontal(page);
  await page.keyboard.press("Escape");

  await page.goto("/painel/plano");
  await esperarHidratar(page);
  const bloco = page.getByRole("region", { name: "Renovação" });
  await expect(bloco.getByRole("button", { name: "Desistir da descida" })).toBeVisible();
  await expect(bloco.getByRole("button", { name: "Renovar por 1 mês" })).toHaveCount(0);

  // Sem a taxa em aberto (paga ou cancelada), Renovar volta.
  expect((await servico.from("cobrancas").update({ status: "CANCELADA" }).eq("personal_id", u.id).eq("tipo", "troca")).error).toBeNull();
  await page.reload();
  await esperarHidratar(page);
  await expect(bloco.getByRole("button", { name: "Renovar por 1 mês" })).toBeVisible();
  await expect(bloco.getByRole("button", { name: "Desistir da descida" })).toHaveCount(0);
});

test("3 dias para regularizar: o plano segue valendo e o aviso aparece no Início e no Perfil, com o botão que abre a janela", async ({ page }) => {
  const u = await novoPersonal();
  await forcarPlanoGratis(u.id);
  const venceu = somarDias(-1);
  expect((await clienteServico().from("assinaturas").insert({
    personal_id: u.id, plano_id: "plano1", preco_contratado: 30, valido_ate: venceu,
  })).error).toBeNull();

  await entrar(page, u);
  await page.goto("/painel");
  const aviso = page.getByTestId("aviso-regularizar");
  await expect(aviso).toContainText(`Seu plano venceu: regularize até ${dm(somarDias(2))}`);
  await expect(page.getByTestId("faixa-plano")).toHaveAttribute("data-tom", "regularizar");
  const botao = aviso.getByRole("button", { name: "Renovar agora" });
  await expect(botao).toBeEnabled();
  await botao.click();
  const janela = page.getByRole("dialog", { name: "Regularize seu plano" });
  await expect(janela).toBeVisible();
  await expect(janela.getByRole("button", { name: "Renovar por 1 mês" })).toBeVisible();
  // Nos dias de prazo a automática só liga depois de renovar, e Trocar de plano não aparece.
  await expect(janela.getByRole("checkbox", { name: "Renovação automática" })).toBeDisabled();
  await expect(janela).toContainText("Renove o mês primeiro");
  await expect(janela.getByRole("link", { name: "Trocar de plano" })).toHaveCount(0);
  await semRolagemHorizontal(page);
  await page.keyboard.press("Escape");
  await expect(janela).toBeHidden();

  await page.goto("/painel/perfil");
  await expect(page.getByTestId("aviso-regularizar")).toContainText(`regularize até ${dm(somarDias(2))}`);

  // Meu plano: o plano ainda vale (não é o Grátis) e o aviso traz o prazo.
  await page.goto("/painel/plano");
  await esperarHidratar(page);
  await expect(page.getByRole("heading", { name: "Seu plano: Plano 1" })).toBeVisible();
  await expect(page.getByTestId("aviso-regularizar-plano")).toContainText(`Você tem até ${dm(somarDias(2))} para regularizar`);
  // Sem a lista de Assinar/Trocar de outros planos (seria uma descida sem taxa).
  await expect(page.getByRole("button", { name: "Assinar" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Trocar" })).toHaveCount(0);
});
