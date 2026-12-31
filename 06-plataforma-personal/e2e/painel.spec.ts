import { test, expect, type Page } from "@playwright/test";
import { hojeISO, instanteLocal, somarDias } from "../src/lib/agenda/tempo";
import { apagarUsuariosPorEmail, clienteServico, esperarHidratar, forcarPlanoGratis, gerarCpf, registrarPersonal, senhaTeste } from "./ajuda";

test.setTimeout(90000);
const criados: string[] = [];

test.afterEach(async () => {
  await apagarUsuariosPorEmail(criados.splice(0));
});

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

async function novoPersonal(cpf = gerarCpf()) {
  const u = await registrarPersonal(cpf);
  criados.push(u.email);
  return u;
}

async function entrar(page: Page, email: string, senha: string) {
  await page.goto("/entrar");
  await esperarHidratar(page);
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(senha);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/painel/);
}

async function semRolagemHorizontal(page: Page) {
  const [conteudo, janela] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(conteudo).toBeLessThanOrEqual(janela);
}

test("celular: menu embaixo, copiar meu link, aula de hoje às 07:00, perfil e quadro de limites", async ({ page, context }, info) => {
  test.skip(info.project.name !== "celular-390", "só no celular");
  const u = await novoPersonal();
  const servico = clienteServico();
  const slug = `painel-${Date.now()}`;
  expect((await servico.from("personais").update({ slug }).eq("id", u.id)).error).toBeNull();
  const { data: aluno, error: eAluno } = await servico.from("alunos").insert({ personal_id: u.id, nome: "Beatriz Lima" }).select("id").single();
  expect(eAluno).toBeNull();
  const hoje = hojeISO();
  const periodo = `[${instanteLocal(hoje, "07:00").toISOString()},${instanteLocal(hoje, "08:00").toISOString()})`;
  const { data: aula, error: eAula } = await servico
    .from("aulas").insert({ personal_id: u.id, periodo, local: "Academia Central" }).select("id").single();
  expect(eAula).toBeNull();
  expect((await servico.from("aula_alunos").insert({ aula_id: aula!.id, aluno_id: aluno!.id })).error).toBeNull();

  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await entrar(page, u.email, u.senha);
  await page.goto("/painel");
  await expect(page.getByRole("heading", { name: "Painel", level: 1 })).toBeVisible();

  // Menu inferior
  const menu = page.getByTestId("menu-painel");
  await expect(menu).toBeVisible();
  const caixa = (await menu.boundingBox())!;
  expect(Math.round(caixa.y + caixa.height)).toBe(844);
  expect(caixa.width).toBe(390);
  await expect(menu.getByRole("link", { name: "Início" })).toHaveAttribute("aria-current", "page");
  for (const nome of ["Agenda", "Alunos", "Treinos", "Perfil"]) await expect(menu.getByRole("link", { name: nome })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Conta" })).toHaveCount(0);

  // Ver minha página e Copiar meu link
  const ver = page.getByRole("link", { name: /Ver minha página/ });
  await expect(ver).toHaveAttribute("href", `/${slug}`);
  await expect(ver).toHaveAttribute("target", "_blank");
  await expect(page.locator('[data-copiar-pronto="true"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Copiar meu link" }).click();
  await expect(page.getByText("Link copiado")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(new RegExp(`^https?://[^/]+/${slug}$`));

  // Faixa do plano: conta nova está no mês livre
  const faixa = page.getByTestId("faixa-plano");
  await expect(faixa).toContainText("Mês grátis com limites do Plano 3: faltam");
  await expect(faixa).toHaveAttribute("href", "/painel/plano");

  // Aula de hoje
  const item = page.getByTestId("aula-hoje");
  await expect(item).toHaveCount(1);
  await expect(item).toContainText("07:00");
  await expect(item).toContainText("Beatriz Lima");
  await expect(item).toContainText("Academia Central");

  // Perfil X% completo: nome e link preenchidos, 2 de 11 itens; o próximo é a foto
  await expect(page.getByRole("heading", { name: "Perfil 18% completo" })).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "18");
  await expect(page.locator("p", { hasText: "Próximo passo:" })).toContainText("Foto de perfil");

  // Quadro de limites: os 6 contadores com os limites do Plano 3
  const quadro = page.getByTestId("quadro-limites");
  await expect(quadro.locator('[data-testid^="contador-"]')).toHaveCount(6);
  await expect(quadro.getByTestId("contador-alunos")).toHaveText("1 de 50 alunos");
  await expect(quadro.getByTestId("contador-alteracoes")).toHaveText("0 de 50 alterações de agenda neste mês");
  await expect(quadro).toContainText("nada é apagado");
  await semRolagemHorizontal(page);

  // "Mais" abre Fotos, Academias, CREF, Plano e Conta
  await page.getByRole("button", { name: "Mais" }).click();
  for (const nome of ["Fotos", "Academias", "CREF", "Plano"]) await expect(menu.getByRole("link", { name: nome })).toBeVisible();
  await menu.getByRole("link", { name: "Conta" }).click();
  await expect(page).toHaveURL(/\/painel\/conta$/);
  await expect(page.getByRole("heading", { name: "Minha conta", exact: true })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Conta" })).toHaveCount(0); // o "Mais" fecha ao navegar
  await expect(page.getByTestId("faixa-plano")).toBeVisible(); // a faixa está em todas as telas
  await semRolagemHorizontal(page);
});

test("faixa: grátis depois do mês livre, 3 dias para regularizar, vencido em destaque e pago com aviso nos 5 dias finais", async ({ page }, info) => {
  test.skip(info.project.name !== "celular-390", "só no celular");
  const u = await novoPersonal();
  await forcarPlanoGratis(u.id);
  await entrar(page, u.email, u.senha);

  await page.goto("/painel/agenda");
  const faixa = page.getByTestId("faixa-plano");
  await expect(faixa).toContainText("Plano Grátis: até 10 de cada item");
  await expect(faixa).toHaveAttribute("data-tom", "normal");

  const servico = clienteServico();
  expect((await servico.from("assinaturas").insert({
    personal_id: u.id, plano_id: "plano1", preco_contratado: 30, valido_ate: somarDias(hojeISO(), -1),
  })).error).toBeNull();
  // Venceu ontem: 3 dias para regularizar, com o plano ainda valendo.
  await page.goto("/painel/plano");
  await expect(faixa).toContainText(`Seu plano venceu em ${dm(somarDias(hojeISO(), -1))}: regularize até ${dm(somarDias(hojeISO(), 2))}`);
  await expect(faixa).toHaveAttribute("data-tom", "regularizar");

  // Passados os 3 dias: vencido em destaque.
  expect((await servico.from("assinaturas").update({ valido_ate: somarDias(hojeISO(), -4) }).eq("personal_id", u.id)).error).toBeNull();
  await page.goto("/painel/plano");
  await expect(faixa).toContainText("Seu plano venceu: itens acima do limite estão ocultos");
  await expect(faixa).toHaveAttribute("data-tom", "vencido");

  const ate = somarDias(hojeISO(), 2);
  expect((await servico.from("assinaturas").update({ valido_ate: ate }).eq("personal_id", u.id)).error).toBeNull();
  await page.goto("/painel");
  await expect(faixa).toContainText(`Plano 1 até ${dm(ate)}`);
  await expect(faixa).toHaveAttribute("data-tom", "aviso");
  await expect(page.getByTestId("quadro-limites").getByTestId("contador-fotos")).toHaveText("0 de 20 fotos");
});

test("mês livre: textos com o plano e o limite da tabela; quem já assinou não vê o aviso dos 5 dias finais", async ({ page }, info) => {
  test.skip(info.project.name !== "celular-390", "só no celular");
  const u = await novoPersonal();
  // 27 dias atrás: sempre dentro do mês livre e nos 5 dias finais.
  expect((await clienteServico().from("contas").update({ criado_em: new Date(Date.now() - 27 * 86_400_000).toISOString() }).eq("id", u.id)).error).toBeNull();
  await entrar(page, u.email, u.senha);

  await page.goto("/painel");
  const faixa = page.getByTestId("faixa-plano");
  await expect(faixa).toContainText("Mês grátis com limites do Plano 3");
  await expect(faixa).toHaveAttribute("data-tom", "aviso");
  await expect(page.getByTestId("quadro-limites")).toContainText("O primeiro mês é livre, com os limites do Plano 3 (até 50 de cada item).");

  // Assinou no mês livre (renovação automática agendada): a faixa continua, sem o aviso.
  expect((await clienteServico().from("assinaturas").insert({
    personal_id: u.id, plano_id: "plano1", preco_contratado: 30, asaas_subscription_id: `sim_sub_${u.id.slice(0, 8)}`,
  })).error).toBeNull();
  await page.goto("/painel/agenda");
  await expect(faixa).toContainText("Mês grátis com limites do Plano 3");
  await expect(faixa).toHaveAttribute("data-tom", "normal");

  await page.goto("/painel/boas-vindas");
  await expect(page.getByTestId("texto-mes-livre")).toContainText("os limites do Plano 3 (até 50 de cada item), sem pagar nada.");
});

test("computador: menu na lateral; Conta com CPF mascarado, troca de nome e de senha, e sair", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "só no computador");
  const cpf = gerarCpf();
  const u = await novoPersonal(cpf);
  await entrar(page, u.email, u.senha);
  await page.goto("/painel");

  const menu = page.getByTestId("menu-painel");
  const caixa = (await menu.boundingBox())!;
  expect(caixa.x).toBe(0);
  expect(caixa.y).toBe(0);
  expect(caixa.height).toBeGreaterThanOrEqual(790);
  expect(caixa.width).toBeLessThanOrEqual(260);
  await expect(page.getByRole("button", { name: "Mais" })).toBeHidden();
  for (const nome of ["Início", "Agenda", "Alunos", "Treinos", "Perfil", "Fotos", "Academias", "CREF", "Plano", "Conta"]) {
    await expect(menu.getByRole("link", { name: nome, exact: true })).toBeVisible();
  }
  // Sem link ainda: no lugar de "Ver minha página", leva para escolher o link
  await expect(page.getByRole("link", { name: "Escolher meu link" })).toHaveAttribute("href", "/painel/boas-vindas");

  await menu.getByRole("link", { name: "Conta", exact: true }).click();
  await expect(page).toHaveURL(/\/painel\/conta$/);
  await expect(menu.getByRole("link", { name: "Conta", exact: true })).toHaveAttribute("aria-current", "page");
  await esperarHidratar(page);
  await expect(page.getByTestId("cpf-mascarado")).toHaveText(`***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`);
  const html = await page.content();
  expect(html).not.toContain(cpf);
  expect(html).not.toContain(`${cpf.slice(0, 3)}.${cpf.slice(3, 6)}`);

  await page.getByLabel("Nome", { exact: true }).fill("Carlos Treinador");
  await page.getByRole("button", { name: "Salvar nome" }).click();
  await expect(page.getByText("Nome salvo.")).toBeVisible();
  expect((await clienteServico().from("contas").select("nome").eq("id", u.id).single()).data?.nome).toBe("Carlos Treinador");

  await page.getByRole("button", { name: "Trocar senha" }).click();
  await expect(page.getByText("A senha precisa ter pelo menos 8 caracteres.")).toBeVisible();
  const nova = senhaTeste();
  await page.getByLabel("Nova senha", { exact: true }).fill(nova);
  await page.getByLabel("Repita a nova senha").fill(nova);
  // Sem a senha atual: não troca.
  await page.getByRole("button", { name: "Trocar senha" }).click();
  await expect(page.getByText("Digite sua senha atual.")).toBeVisible();
  // Senha atual errada: não troca.
  await page.getByLabel("Senha atual", { exact: true }).fill("senha-errada-123");
  await page.getByLabel("Nova senha", { exact: true }).fill(nova);
  await page.getByLabel("Repita a nova senha").fill(nova);
  await page.getByRole("button", { name: "Trocar senha" }).click();
  await expect(page.getByText("Senha atual incorreta.")).toBeVisible();
  await page.getByLabel("Senha atual", { exact: true }).fill(u.senha);
  await page.getByLabel("Nova senha", { exact: true }).fill(nova);
  await page.getByLabel("Repita a nova senha").fill(nova);
  await page.getByRole("button", { name: "Trocar senha" }).click();
  await expect(page.getByText("Senha alterada.", { exact: false })).toBeVisible();

  await page.getByRole("button", { name: "Sair da conta" }).click();
  await expect(page).toHaveURL(/\/entrar/);
  await entrar(page, u.email, nova);
  await expect(page.getByRole("heading", { name: "Painel", level: 1 })).toBeVisible();
});
