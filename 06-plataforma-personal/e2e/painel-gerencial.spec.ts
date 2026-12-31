import { test, expect, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { apagarUsuariosPorEmail, clienteServico, esperarHidratar, forcarPlanoGratis, gerarCpf, registrarPersonal } from "./ajuda";

// Painel gerencial do administrador: resumo, ficha, alunos e planilhas.
const criados: { id: string; email: string }[] = [];

test.afterEach(async () => {
  const lote = criados.splice(0);
  const s = clienteServico();
  for (const u of lote) await s.from("exportacoes_admin").delete().eq("admin_id", u.id);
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

const hoje = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const emDias = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

test("o admin vê o resumo, abre a ficha, filtra alunos por personal e baixa as planilhas", async ({ page }) => {
  const s = clienteServico();
  const admin = await registrarPersonal(gerarCpf());
  criados.push(admin);
  expect((await s.from("papeis").insert({ conta_id: admin.id, papel: "admin" })).error).toBeNull();

  const cpf = gerarCpf();
  const personal = await registrarPersonal(cpf);
  criados.push(personal);
  const sufixo = randomBytes(3).toString("hex");
  const nome = `Gerencia Ficha ${sufixo}`;
  const cidade = `Cidade ${sufixo}`;
  expect((await s.from("contas").update({ nome }).eq("id", personal.id)).error).toBeNull();
  expect((await s.from("personais").update({ slug: `ger-${sufixo}`, publicado: true, cidade, uf: "PR" }).eq("id", personal.id)).error).toBeNull();
  await forcarPlanoGratis(personal.id);
  expect((await s.from("assinaturas").insert({ personal_id: personal.id, plano_id: "plano2", preco_contratado: 40, valido_ate: emDias(20) })).error).toBeNull();
  expect((await s.from("cobrancas").insert({
    id: `pay_e2e_ger_${sufixo}`, personal_id: personal.id, tipo: "assinatura", plano_id: "plano2", valor: 40,
    vencimento: hoje(), status: "PAGA", pago_em: hoje(),
  })).error).toBeNull();
  expect((await s.from("alunos").insert([
    { personal_id: personal.id, nome: `Aluna Gerencia ${sufixo}`, arquivado: false },
    { personal_id: personal.id, nome: `Aluno Antigo ${sufixo}`, arquivado: true },
  ])).error).toBeNull();

  // 1) Resumo em números, com o aviso da empresa no lugar de sempre e o menu na ordem nova.
  await entrar(page, admin);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Resumo", level: 1 })).toBeVisible();
  const menu = page.getByRole("navigation", { name: "Administração" });
  await expect(menu.getByRole("link")).toHaveText([
    "Início", /^Aprovações/, "Personais", "Alunos", "CREF", "Pedidos LGPD", "Planos", "Assinaturas", "Empresa", "Voltar ao painel",
  ]);
  await expect(page.getByTestId("num-personais")).toHaveText(/^\d+$/);
  expect(Number(await page.getByTestId("num-personais").textContent())).toBeGreaterThanOrEqual(2);
  expect(Number(await page.getByTestId("num-alunos").textContent())).toBeGreaterThanOrEqual(2);
  expect(Number(await page.getByTestId("num-plano-plano2").textContent())).toBeGreaterThanOrEqual(1);
  await expect(page.getByTestId("num-recebido")).toContainText("R$");
  await expect(page.getByTestId("num-lgpd")).toHaveText(/^\d+$/); // pedidos LGPD em aberto (16e)

  // 2) Pelo número de Plano 2, chega à lista filtrada; busca pela cidade e abre a ficha.
  await page.getByTestId("num-plano-plano2").click();
  await expect(page).toHaveURL(/\/admin\/personais\?plano=plano2$/);
  await expect(page.getByLabel("Plano", { exact: true })).toHaveValue("plano2");
  await page.getByLabel("Cidade", { exact: true }).fill(sufixo);
  await page.getByRole("button", { name: "Buscar" }).click();
  await expect(page).toHaveURL(new RegExp(`cidade=${sufixo}`));
  await esperarHidratar(page, 1);
  const item = page.getByTestId("item-personal").filter({ hasText: nome });
  await expect(item).toHaveCount(1);
  await expect(page.getByTestId("total-personais")).toContainText("1 personal");
  await expect(item).toContainText(`CPF ***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`);
  await expect(item).not.toContainText(cpf);

  // 3) Planilha da lista filtrada: BOM, CPF mascarado e o registro de quem exportou.
  const [baixa] = await Promise.all([page.waitForEvent("download"), page.getByTestId("baixar-csv").click()]);
  expect(baixa.suggestedFilename()).toMatch(/^personais-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await readFile((await baixa.path())!, "utf-8");
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  expect(csv).toContain("Nome;CPF (mascarado);Link");
  expect(csv).toContain(`${nome};***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**;/ger-${sufixo};${cidade};PR;Ativo;Sim`);
  expect(csv).not.toContain(cpf);
  const reg = await s.from("exportacoes_admin").select("tipo, linhas, filtros").eq("admin_id", admin.id);
  expect(reg.data).toEqual([{ tipo: "personais", linhas: 1, filtros: { plano: "plano2", cidade: sufixo } }]);

  await item.getByRole("link", { name: `Ver ficha completa de ${nome}` }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/personais/${personal.id}$`));

  // 4) Ficha: dados, plano e pagamentos, alunos, agenda e as ações de situação.
  await expect(page.getByRole("heading", { name: nome, level: 1 })).toBeVisible();
  await esperarHidratar(page, 1);
  await expect(page.getByTestId("ficha-dados")).toContainText(personal.email);
  await expect(page.getByTestId("ficha-dados")).toContainText(`***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`);
  await expect(page.getByTestId("plano-em-vigor")).toContainText(/Plano 2 até \d{2}\/\d{2}\/\d{4}/);
  await expect(page.getByTestId("item-cobranca")).toHaveCount(1);
  await expect(page.getByTestId("item-cobranca")).toContainText("Paga");
  await expect(page.getByTestId("ficha-alunos")).toContainText("Alunos (1 ativo de 2)");
  await expect(page.getByTestId("item-aluno-ficha")).toHaveCount(2);
  await expect(page.getByTestId("ficha-agenda")).toContainText("Nenhuma aula marcada pela frente.");

  // Desativar pela ficha grava no histórico, com o motivo.
  const acoes = page.getByTestId("acoes-ficha");
  await acoes.getByRole("button", { name: "Desativar" }).click();
  await acoes.getByLabel("Motivo (o personal vai ver)").fill("Teste da ficha");
  await acoes.getByRole("button", { name: "Confirmar desativação" }).click();
  await expect(page.getByTestId("ficha-cabecalho").getByTestId("situacao-cadastro")).toHaveText("Desativado");
  await expect(page.getByTestId("item-historico").first()).toContainText("Cadastro: Desativado");
  await expect(page.getByTestId("item-historico").first()).toContainText("Motivo: Teste da ficha");
  await acoes.getByRole("button", { name: "Reativar" }).click();
  await expect(page.getByTestId("ficha-cabecalho").getByTestId("situacao-cadastro")).toHaveText("Ativo");

  // 5) Alunos filtrados por este personal, e a planilha deles.
  await page.getByRole("link", { name: "Ver na lista de alunos" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/alunos\\?personal=${personal.id}$`));
  await expect(page.getByLabel("Personal", { exact: true })).toHaveValue(personal.id);
  await expect(page.getByTestId("item-aluno")).toHaveCount(2);
  await expect(page.getByTestId("total-alunos")).toContainText(`2 alunos de ${nome}`);
  await page.getByLabel("Situação do aluno").selectOption("arquivado");
  await page.getByRole("button", { name: "Buscar" }).click();
  await expect(page.getByTestId("item-aluno")).toHaveCount(1);
  await expect(page.getByTestId("item-aluno")).toContainText(`Aluno Antigo ${sufixo}`);
  await expect(page.getByTestId("item-aluno")).toContainText(`Aluno de ${nome}`);

  const [baixaAlunos] = await Promise.all([page.waitForEvent("download"), page.getByTestId("baixar-csv").click()]);
  expect(baixaAlunos.suggestedFilename()).toMatch(/^alunos-\d{4}-\d{2}-\d{2}\.csv$/);
  const csvAlunos = await readFile((await baixaAlunos.path())!, "utf-8");
  expect(csvAlunos.charCodeAt(0)).toBe(0xfeff);
  expect(csvAlunos).toContain(`Aluno Antigo ${sufixo};${nome};/ger-${sufixo};Arquivado;`);
  expect(csvAlunos).not.toContain(`Aluna Gerencia ${sufixo}`);
});

test("quem não é admin não abre o painel gerencial nem baixa planilhas", async ({ page }) => {
  const personal = await registrarPersonal(gerarCpf());
  criados.push(personal);
  await entrar(page, personal);
  for (const caminho of ["/admin", "/admin/personais", "/admin/alunos", `/admin/personais/${personal.id}`]) {
    await page.goto(caminho);
    await expect(page).toHaveURL(/\/painel$/);
  }
  const resp = await page.request.get("/admin/personais/exportar", { maxRedirects: 0 });
  expect(resp.status()).toBeGreaterThanOrEqual(300);
  expect(resp.status()).toBeLessThan(400);
  expect(resp.headers()["location"]).toMatch(/\/painel$/);
  expect(await resp.text()).not.toContain("CPF (mascarado)");
});
