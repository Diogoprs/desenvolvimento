// Fluxo completo da Parte 1: do cadastro à página pública, passando pelo limite de fotos e pelo pagamento.
import { test, expect, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import {
  apagarUsuariosPorEmail, clienteServico, criarUsuarioConfirmado, esperarHidratar, forcarPlanoGratis,
  gerarCpf, mascararCpf, registrarPersonal,
} from "./ajuda";

// A página pública guarda o perfil em cache por até 60 s (cacheLife) e o envio de fotos e o pagamento não
// limpam esse cache. Por isso as conferências da página pública esperam até ela se atualizar.
test.setTimeout(360_000);
const FIXTURES = "e2e/fixtures";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const criados: { id: string; email: string }[] = [];

test.afterEach(async () => {
  const lote = criados.splice(0);
  if (lote.length === 0) return;
  const servico = clienteServico();
  for (const u of lote) {
    const { data } = await servico.storage.from("portfolio").list(u.id);
    if (data?.length) await servico.storage.from("portfolio").remove(data.map((o) => `${u.id}/${o.name}`));
    await servico.storage.from("avatares").remove([`${u.id}/perfil.webp`]);
  }
  await apagarUsuariosPorEmail(lote.map((u) => u.email));
});

// Vencido há 4 dias: passa dos 3 dias para regularizar (0056).
const venceuHa4Dias = () => new Date(Date.now() - 4 * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

async function entrar(page: Page, u: { email: string; senha: string }) {
  await page.goto("/entrar");
  await esperarHidratar(page);
  await page.getByLabel("E-mail").fill(u.email);
  await page.getByLabel("Senha").fill(u.senha);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}

async function simularMensalidade(admin: Page, personalId: string) {
  await admin.goto("/admin/assinaturas");
  await esperarHidratar(admin, 1);
  await admin.getByLabel("Cobrança a simular").selectOption(`mensalidade:${personalId}`);
  await admin.getByRole("button", { name: "Simular pagamento" }).click();
  await expect(admin.getByText("Pagamento simulado e processado.")).toBeVisible();
}

/** Recarrega a página pública até a galeria ter `n` fotos (o cache dura até 60 s). */
async function galeriaCom(visitante: Page, n: number) {
  await expect(async () => {
    await visitante.reload();
    await expect(visitante.getByRole("region", { name: "Galeria" }).getByRole("img")).toHaveCount(n, { timeout: 3000 });
  }).toPass({ timeout: 150_000, intervals: [3000, 5000, 10000] });
}

test("Parte 1 de ponta a ponta: cadastro, publicação, limite de fotos, pagamento e vencimento", async ({ page, browser }) => {
  test.skip(process.env.DEV_FERRAMENTAS !== "1", "precisa de DEV_FERRAMENTAS=1 para simular o pagamento");
  const sufixo = randomBytes(3).toString("hex");
  const nome = `Fluxo Completo ${sufixo}`;
  const slug = `fluxo-completo-${sufixo}`;
  const servico = clienteServico();
  const baseURL = test.info().project.use.baseURL;

  // 1) Cadastro: e-mail já confirmado (o envio de e-mail tem limite no Supabase), o resto pela tela.
  const u = await criarUsuarioConfirmado();
  criados.push(u);
  await entrar(page, u);
  await expect(page).toHaveURL(/\/completar-cadastro/);
  await esperarHidratar(page);
  await page.getByLabel("Nome").fill(nome);
  await page.getByLabel("CPF").fill(mascararCpf(gerarCpf()));
  await page.getByLabel(/aceito os termos/i).check();
  await page.getByRole("button", { name: "Concluir cadastro" }).click();
  await expect(page).toHaveURL(/\/painel/);
  // Sai do mês livre (limites do Plano 3) para valer o limite grátis de 10 fotos.
  await forcarPlanoGratis(u.id);

  // 2) Assistente de boas-vindas
  await page.route("**/brasilapi.com.br/api/cep/v2/**", (r) =>
    r.fulfill({
      json: {
        cep: "01310100", state: "SP", city: "São Paulo", neighborhood: "Bela Vista",
        street: "Avenida Paulista", location: { coordinates: { latitude: "-23.56", longitude: "-46.65" } },
      },
    }),
  );
  await page.goto("/painel/boas-vindas");
  await esperarHidratar(page);
  await page.getByLabel("Nome", { exact: true }).fill(nome);
  await page.getByLabel("Foto de perfil").setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByText("Foto enviada")).toBeVisible();
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByLabel("WhatsApp").fill("(11) 98765-4321");
  await page.getByLabel("CEP").fill("01310-100");
  await expect(page.getByLabel("Cidade")).toHaveValue("São Paulo");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByLabel("Link do perfil").fill(slug);
  await expect(page.getByText("Link disponível")).toBeVisible();
  await page.getByRole("button", { name: "Concluir" }).click();

  // 3) Perfil completo
  await expect(page).toHaveURL(/\/painel\/perfil/);
  await esperarHidratar(page, 2);
  await page.getByRole("button", { name: "Emagrecimento" }).click();
  await page.getByLabel("Sobre mim").fill("Personal há 10 anos, foco em emagrecimento.");
  await page.getByLabel("Presencial").check();
  await page.getByLabel("Preço da aula").fill("120");
  await page.getByRole("button", { name: "Salvar perfil" }).click();
  await expect(page.getByText("Perfil salvo")).toBeVisible();
  // O CREF passa pela conferência do admin (outro fluxo, coberto em cref.spec): aqui vai direto pelo servidor.
  expect((await servico.from("personais").update({ cref_numero: "012345-G", cref_uf: "SP", cref_foto_path: `${u.id}/carteira.png` }).eq("id", u.id)).error).toBeNull();

  // 4) Um tipo de treino
  await page.goto("/painel/treinos");
  await esperarHidratar(page, 2);
  await page.getByLabel("Nome do tipo de treino").fill("Funcional");
  await page.getByRole("button", { name: "Adicionar" }).click();
  await expect(page.getByTestId("tipo-treino")).toHaveCount(1);

  // 5) Publicar
  await page.goto("/painel/perfil");
  await esperarHidratar(page, 2);
  const publicar = page.getByRole("button", { name: "Publicar", exact: true });
  await expect(publicar).toBeEnabled();
  await publicar.click();
  await expect(page.getByText("Seu perfil está no ar")).toBeVisible();

  // 6) A página pública abre sem login
  const contextoVisitante = await browser.newContext({ baseURL });
  const visitante = await contextoVisitante.newPage();
  const resp = await visitante.goto(`/${slug}`);
  expect(resp?.status()).toBe(200);
  await expect(visitante.getByRole("heading", { level: 1, name: nome })).toBeVisible();
  await expect(visitante.getByText("Funcional")).toBeVisible();

  // 7) Dez fotos enchem o plano grátis; a 11ª é barrada
  await page.goto("/painel/fotos");
  await esperarHidratar(page);
  await expect(page.getByTestId("contador-fotos")).toHaveText("0 de 10 fotos");
  await page.getByLabel("Enviar fotos").setInputFiles([1, 2, 3, 4, 5, 1, 2, 3, 4, 5].map((n) => `${FIXTURES}/foto-${n}.png`));
  await expect(page.getByTestId("contador-fotos")).toHaveText("10 de 10 fotos", { timeout: 30000 });
  await expect(page.getByText("Você chegou ao limite do seu plano.")).toBeVisible();
  await expect(page.getByLabel("Enviar fotos")).toBeDisabled();
  // O banco também recusa: um insert direto (sem pedir para ignorar o limite) falha.
  const onze = await servico.from("fotos").insert({ personal_id: u.id, storage_path: `${u.id}/forcada.webp`, ordem: 99 });
  expect(onze.error).not.toBeNull();
  await expect.poll(async () => (await servico.storage.from("portfolio").list(u.id)).data?.length).toBe(10);

  // 8) O admin simula o pagamento da assinatura do Plano 1 (assinatura criada pelo servidor, sem Asaas)
  expect((await servico.from("assinaturas").insert({
    personal_id: u.id, plano_id: "plano1", preco_contratado: 30, valido_ate: null,
  })).error).toBeNull();
  const admin = await registrarPersonal(gerarCpf());
  criados.push(admin);
  expect((await servico.from("papeis").insert({ conta_id: admin.id, papel: "admin" })).error).toBeNull();
  const contextoAdmin = await browser.newContext({ baseURL });
  const paginaAdmin = await contextoAdmin.newPage();
  await entrar(paginaAdmin, admin);
  await expect(paginaAdmin).toHaveURL(/\/painel/);
  await simularMensalidade(paginaAdmin, u.id);

  // 9) Com o Plano 1 pago (20 fotos), a 11ª foto entra
  await page.reload();
  await esperarHidratar(page);
  await expect(page.getByTestId("contador-fotos")).toHaveText("10 de 20 fotos");
  await expect(page.getByLabel("Enviar fotos")).toBeEnabled();
  await page.getByLabel("Enviar fotos").setInputFiles(`${FIXTURES}/foto-6.png`);
  await expect(page.getByTestId("contador-fotos")).toHaveText("11 de 20 fotos", { timeout: 30000 });
  await expect(page.getByTestId("foto")).toHaveCount(11);
  await expect(page.getByText("Bloqueada: acima do limite do plano")).toHaveCount(0);
  await expect.poll(async () => (await servico.storage.from("portfolio").list(u.id)).data?.length).toBe(11);

  // 10) O plano vence (valido_ate há 4 dias, fora do prazo para regularizar): a página pública mostra 10 e o painel marca a 11ª como bloqueada
  expect((await servico.from("assinaturas").update({ valido_ate: venceuHa4Dias() }).eq("personal_id", u.id)).error).toBeNull();
  await page.reload();
  await esperarHidratar(page);
  await expect(page.getByTestId("contador-fotos")).toHaveText("11 de 10 fotos");
  await expect(page.getByText("Bloqueada: acima do limite do plano")).toHaveCount(1);
  await expect(page.getByTestId("foto").nth(10)).toContainText("Bloqueada: acima do limite do plano");
  await expect(page.getByLabel("Enviar fotos")).toBeDisabled();
  await galeriaCom(visitante, 10);

  // 11) Um novo pagamento: as onze voltam
  await simularMensalidade(paginaAdmin, u.id);
  await page.reload();
  await esperarHidratar(page);
  await expect(page.getByTestId("contador-fotos")).toHaveText("11 de 20 fotos");
  await expect(page.getByText("Bloqueada: acima do limite do plano")).toHaveCount(0);
  await galeriaCom(visitante, 11);

  await contextoVisitante.close();
  await contextoAdmin.close();
});
