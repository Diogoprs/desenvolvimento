// arrependimento em 7 dias, cancelar assinatura visível e Meus dados (LGPD).
// O Asaas não é chamado: as cobranças e a assinatura são semeadas no banco com ids "sim_" e o servidor,
// com DEV_FERRAMENTAS=1, simula o Asaas para esses ids ("_falha" simula a recusa do estorno).
import { test, expect, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { apagarUsuariosPorEmail, clienteServico, esperarHidratar, forcarPlanoGratis, gerarCpf, registrarPersonal } from "./ajuda";

test.setTimeout(120_000);
const criados: { id: string; email: string }[] = [];

test.afterEach(async () => {
  await apagarUsuariosPorEmail(criados.splice(0).map((u) => u.email));
});

const hoje = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const somarDias = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const sufixo = () => randomBytes(4).toString("hex");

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

test("arrependimento: dentro de 7 dias desiste, a recorrência sai, o estorno é pedido e o admin vê o que falhou", async ({ page }) => {
  test.skip(process.env.DEV_FERRAMENTAS !== "1", "precisa de DEV_FERRAMENTAS=1 para simular o Asaas");
  const u = await novoPersonal();
  await forcarPlanoGratis(u.id); // fora do mês livre: depois de desistir, valem os limites do Grátis
  const s = clienteServico();
  const contratou = somarDias(-2);
  const x = sufixo();
  const sub = `sim_sub_${x}`;
  const paga = `sim_pay_${x}`;
  const recusada = `sim_pay_falha_${x}`;
  expect((await s.from("assinaturas").insert({
    personal_id: u.id, plano_id: "plano2", preco_contratado: 40, valido_ate: somarDias(28), asaas_customer_id: "cus_teste_e2e",
    asaas_subscription_id: sub, arrependimento_desde: contratou,
  })).error).toBeNull();
  expect((await s.from("cobrancas").insert([
    { id: paga, personal_id: u.id, tipo: "assinatura", plano_id: "plano2", valor: 40, vencimento: contratou, status: "PAGA", pago_em: contratou },
    { id: recusada, personal_id: u.id, tipo: "troca", plano_id: "plano2", valor: 10, vencimento: hoje(), status: "PAGA", pago_em: hoje() },
  ])).error).toBeNull();

  await entrar(page, u);
  await page.goto("/painel/plano");
  await esperarHidratar(page);
  const secao = page.getByRole("region", { name: "Desistir da contratação" });
  await expect(secao).toContainText(`Você pode desistir até ${dm(somarDias(5))}`);
  await expect(secao).toContainText("R$ 50,00");
  // Cancelar assinatura continua visível, com o texto claro (sem multa; vale até o fim do período pago).
  await expect(page.getByTestId("texto-cancelar")).toContainText("Sem multa");
  await expect(page.getByTestId("texto-cancelar")).toContainText(`até ${dm(somarDias(28))}`);
  await semRolagemHorizontal(page);

  await secao.getByRole("button", { name: "Desistir da contratação" }).click();
  await secao.getByRole("button", { name: "Sim, desistir e pedir a devolução" }).click();
  await expect(page.getByTestId("aviso-plano")).toContainText("Pedimos ao Asaas a devolução de R$ 40,00");
  await expect(page.getByTestId("aviso-plano")).toContainText("Não conseguimos pedir a devolução de R$ 10,00 automaticamente");
  await expect(page.getByRole("region", { name: "Desistir da contratação" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Seu plano: Grátis" })).toBeVisible();
  await expect(page.getByTestId("devolucao")).toHaveCount(2);

  // Banco: sem recorrência e sem plano pago; estornos registrados e o evento guardado.
  const ass = (await s.from("assinaturas").select("asaas_subscription_id, valido_ate, arrependimento_desde, arrependido_em").eq("personal_id", u.id).single()).data!;
  expect(ass).toMatchObject({ asaas_subscription_id: null, valido_ate: null, arrependimento_desde: null });
  expect(ass.arrependido_em).not.toBeNull();
  const cobs = (await s.from("cobrancas").select("id, status, estorno_falha").in("id", [paga, recusada])).data!;
  expect(cobs.find((c) => c.id === paga)?.status).toBe("ESTORNADA");
  expect(cobs.find((c) => c.id === recusada)).toMatchObject({ status: "ESTORNO_FALHOU", estorno_falha: "ASAAS_HTTP_400" });
  const evento = await s.from("eventos_asaas").select("tipo").like("id", `arrependimento:${u.id}:%`);
  expect(evento.data).toHaveLength(1);

  // O admin vê o estorno que falhou, para devolver pelo Asaas.
  const admin = await novoPersonal();
  expect((await s.from("papeis").insert({ conta_id: admin.id, papel: "admin" })).error).toBeNull();
  await page.context().clearCookies();
  await entrar(page, admin);
  await page.goto("/admin/assinaturas");
  await expect(page.getByTestId("estornos-falhos")).toContainText(recusada);
});

test("desistir da descida paga: devolve a taxa de R$ 10,00, desfaz a descida agendada e mantém o plano e a validade", async ({ page }) => {
  test.skip(process.env.DEV_FERRAMENTAS !== "1", "precisa de DEV_FERRAMENTAS=1 para simular o Asaas");
  const u = await novoPersonal();
  await forcarPlanoGratis(u.id);
  const s = clienteServico();
  const x = sufixo();
  const sub = `sim_sub_${x}`;
  const taxa = `sim_pay_troca_${x}`;
  const validoAte = somarDias(28);
  const desde = somarDias(29);
  const pagou = somarDias(-1);
  expect((await s.from("assinaturas").insert({
    personal_id: u.id, plano_id: "plano2", preco_contratado: 40, valido_ate: validoAte, asaas_customer_id: "cus_teste_e2e",
    asaas_subscription_id: sub, arrependimento_desde: null,
    plano_proximo: "plano1", preco_proximo: 30, plano_proximo_desde: desde,
    troca_arrependimento_desde: pagou, troca_plano_anterior: "plano2", troca_preco_anterior: 40, troca_cobranca: taxa,
  })).error).toBeNull();
  expect((await s.from("cobrancas").insert([
    { id: taxa, personal_id: u.id, tipo: "troca", plano_id: "plano1", valor: 10, vencimento: pagou, status: "PAGA", pago_em: pagou },
  ])).error).toBeNull();

  await entrar(page, u);
  await page.goto("/painel/plano");
  await esperarHidratar(page);
  await expect(page.getByTestId("descida-agendada")).toContainText(`a partir de ${dm(desde)} você passa para o Plano 1`);
  await expect(page.getByRole("region", { name: "Desistir da contratação" })).toHaveCount(0);
  const secao = page.getByRole("region", { name: "Desistir da descida de plano" });
  await expect(secao).toContainText(`até ${dm(somarDias(6))}`);
  await expect(secao).toContainText("Plano 2");
  await expect(secao).toContainText("R$ 40,00");
  await expect(secao).toContainText("R$ 10,00");
  await semRolagemHorizontal(page);

  await secao.getByRole("button", { name: "Desistir da descida" }).click();
  await secao.getByRole("button", { name: "Sim, desistir e pedir a devolução" }).click();
  await expect(page.getByTestId("aviso-plano")).toContainText("a descida de plano foi desfeita");
  await expect(page.getByTestId("aviso-plano")).toContainText("Pedimos ao Asaas a devolução de R$ 10,00");
  await expect(page.getByRole("region", { name: "Desistir da descida de plano" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Seu plano: Plano 2" })).toBeVisible();
  await expect(page.getByTestId("descida-agendada")).toHaveCount(0);

  const ass = (await s.from("assinaturas")
    .select("plano_id, preco_contratado, valido_ate, asaas_subscription_id, plano_proximo, plano_proximo_desde, troca_arrependimento_desde, arrependido_em")
    .eq("personal_id", u.id).single()).data!;
  expect(ass).toMatchObject({
    plano_id: "plano2", preco_contratado: 40, valido_ate: validoAte, asaas_subscription_id: sub,
    plano_proximo: null, plano_proximo_desde: null, troca_arrependimento_desde: null,
  });
  expect(ass.arrependido_em).not.toBeNull();
  expect((await s.from("cobrancas").select("status").eq("id", taxa).single()).data?.status).toBe("ESTORNADA");
});

test("fora dos 7 dias não aparece o arrependimento; renovação manual mostra como cancelar", async ({ page }) => {
  const u = await novoPersonal();
  await forcarPlanoGratis(u.id);
  expect((await clienteServico().from("assinaturas").insert({
    personal_id: u.id, plano_id: "plano1", preco_contratado: 30, valido_ate: somarDias(20), asaas_customer_id: "cus_teste_e2e",
    arrependimento_desde: somarDias(-8),
  })).error).toBeNull();
  await entrar(page, u);
  await page.goto("/painel/plano");
  await esperarHidratar(page);
  await expect(page.getByRole("region", { name: "Desistir da contratação" })).toHaveCount(0);
  await expect(page.getByTestId("texto-cancelar")).toContainText("Sua renovação é manual: não há cobrança automática para cancelar.");
  await expect(page.getByRole("button", { name: "Cancelar assinatura" })).toHaveCount(0);
});

test("Meus dados: baixa o arquivo, pede ao encarregado, o admin responde na fila e o personal vê a resposta", async ({ page }) => {
  const u = await novoPersonal();
  const s = clienteServico();
  expect((await s.from("personais").update({ cref_numero: "123456-G", cref_uf: "SP", cref_foto_path: `${u.id}/carteira.jpg` }).eq("id", u.id)).error).toBeNull();
  expect((await s.from("alunos").insert({ personal_id: u.id, nome: "Aluna do Arquivo" })).error).toBeNull();

  await entrar(page, u);
  await page.goto("/painel/conta");
  await esperarHidratar(page);
  const secao = page.getByRole("region", { name: "Meus dados (LGPD)" });
  await expect(secao).toBeVisible();
  await expect(secao.getByRole("link", { name: "Perfil e página pública" })).toHaveAttribute("href", "/painel/perfil");
  await expect(secao.getByRole("link", { name: "Ir para Encerrar minha conta" })).toHaveAttribute("href", "#t-encerrar");
  await semRolagemHorizontal(page);

  // Baixar meus dados.
  const [download] = await Promise.all([page.waitForEvent("download"), secao.getByRole("link", { name: "Baixar meus dados" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^meus-dados-\d{4}-\d{2}-\d{2}\.json$/);
  const resp = await page.request.get("/painel/conta/meus-dados");
  expect(resp.headers()["content-type"]).toContain("application/json");
  const dados = await resp.json();
  expect(dados.conta.email).toBe(u.email);
  expect(dados.alunos.map((a: { nome: string }) => a.nome)).toContain("Aluna do Arquivo");
  expect(dados.cref).toMatchObject({ cref_numero: "123456-G", foto_da_carteira_enviada: true });
  expect(JSON.stringify(dados)).not.toContain("carteira.jpg");

  // Pedido ao encarregado.
  const texto = `Quero saber com quem meus dados são compartilhados ${sufixo()}`;
  await secao.getByLabel("Seu pedido").fill(texto);
  await secao.getByRole("button", { name: "Enviar pedido" }).click();
  await expect(secao.getByText("Pedido enviado.")).toBeVisible();
  const meu = secao.getByTestId("meu-pedido").filter({ hasText: texto });
  await expect(meu).toContainText("Aberto · resposta até");

  // O admin vê na fila (com prazo) e responde.
  const admin = await novoPersonal();
  expect((await s.from("papeis").insert({ conta_id: admin.id, papel: "admin" })).error).toBeNull();
  await page.context().clearCookies();
  await entrar(page, admin);
  await page.goto("/admin");
  expect(Number(await page.getByTestId("num-lgpd").textContent())).toBeGreaterThanOrEqual(1);
  await page.getByTestId("num-lgpd").click();
  await expect(page).toHaveURL(/\/admin\/pedidos$/);
  await esperarHidratar(page);
  const item = page.getByTestId("item-pedido").filter({ hasText: texto });
  await expect(item).toContainText("Prazo:");
  await item.getByLabel("Resposta").fill("Compartilhamos só com os serviços externos listados na política.");
  await item.getByRole("button", { name: "Marcar como respondido" }).click();
  await expect(page.getByTestId("item-pedido").filter({ hasText: texto })).toHaveCount(0);
  await page.getByRole("link", { name: "Respondidos" }).click();
  await expect(page.getByTestId("item-pedido").filter({ hasText: texto })).toContainText("Respondido em");
  await semRolagemHorizontal(page);

  await page.context().clearCookies();
  await entrar(page, u);
  await page.goto("/painel/conta");
  await expect(page.getByTestId("meu-pedido").filter({ hasText: texto })).toContainText("Respondido em");
  await expect(page.getByTestId("meu-pedido").filter({ hasText: texto })).toContainText("Compartilhamos só com os serviços externos");
});

test("pedido atrasado fica em destaque na fila do admin", async ({ page }) => {
  const u = await novoPersonal();
  const admin = await novoPersonal();
  const s = clienteServico();
  expect((await s.from("papeis").insert({ conta_id: admin.id, papel: "admin" })).error).toBeNull();
  const texto = `Pedido antigo ${sufixo()}`;
  expect((await s.from("pedidos_lgpd").insert({
    conta_id: u.id, texto, criado_em: new Date(Date.now() - 16 * 86_400_000).toISOString(), prazo: new Date(Date.now() - 86_400_000).toISOString(),
  })).error).toBeNull();
  await entrar(page, admin);
  await page.goto("/admin/pedidos");
  await esperarHidratar(page);
  await expect(page.getByTestId("aviso-atrasados")).toBeVisible();
  await expect(page.getByTestId("item-pedido").filter({ hasText: texto })).toContainText("Prazo vencido em");
});
