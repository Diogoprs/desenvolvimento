import { test, expect, type Page } from "@playwright/test";
import { DOCUMENTOS, formatarVigencia } from "../src/lib/legal/documentos";
import {
  apagarUsuariosPorEmail, clienteServico, criarUsuarioConfirmado, esperarHidratar, gerarCpf, mascararCpf, registrarPersonal,
} from "./ajuda";

test.setTimeout(90000);
const criados: string[] = [];
test.afterEach(async () => {
  await apagarUsuariosPorEmail(criados.splice(0));
});

async function entrar(page: Page, email: string, senha: string) {
  await page.goto("/entrar");
  await esperarHidratar(page);
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(senha);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}

const rodape = (page: Page) => page.getByTestId("rodape");

test("rodapé com os 5 documentos, cada um com versão e data", async ({ page }) => {
  for (const caminho of ["/", "/entrar", "/cadastro"]) {
    await page.goto(caminho);
    for (const d of DOCUMENTOS) {
      await expect(rodape(page).getByRole("link", { name: d.rotulo, exact: true })).toHaveAttribute("href", d.caminho);
    }
    await expect(rodape(page)).toContainText("EMPRESA EXEMPLO LTDA");
    await expect(rodape(page)).toContainText("11.222.333/0001-81");
    await expect(rodape(page)).toContainText(/© \d{4} Treinador e Treinados/);
    await expect(rodape(page)).toContainText("Desenvolvido por");
  }
  for (const d of DOCUMENTOS) {
    await page.goto("/");
    await rodape(page).getByRole("link", { name: d.rotulo, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${d.caminho}$`));
    await expect(page.getByRole("heading", { level: 1, name: d.titulo })).toBeVisible();
    await expect(page.getByText(`Versão ${d.versao}, vigente desde ${formatarVigencia(d.vigenteDesde)}`)).toBeVisible();
  }
  // O aviso interno de revisão jurídica fica só no código.
  await page.goto("/termos");
  await expect(page.getByText(/revisão jurídica|revisar com advogado/i)).toHaveCount(0);
});

test.describe("aviso de cookies (primeira visita)", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("aparece sem bloquear, some depois da escolha e não volta; muda em /cookies", async ({ page, context }) => {
    await page.goto("/");
    const aviso = page.getByTestId("aviso-cookies");
    await expect(aviso).toBeVisible();
    // Não bloqueia: o botão da página continua clicável.
    await expect(page.getByRole("link", { name: "Sou personal" })).toBeVisible();
    await aviso.getByRole("button", { name: "Recusar não essenciais" }).click();
    await expect(aviso).toHaveCount(0);
    let escolha = (await context.cookies()).find((c) => c.name === "cookies_escolha");
    expect(escolha?.value).toBe("necessarios");
    await page.reload();
    await page.goto("/entrar");
    await esperarHidratar(page);
    await expect(page.getByTestId("aviso-cookies")).toHaveCount(0);

    // Muda a escolha pela página de cookies (link "Cookies" do rodapé).
    await rodape(page).getByRole("link", { name: "Cookies", exact: true }).click();
    await expect(page).toHaveURL(/\/cookies$/);
    const pref = page.getByTestId("preferencias-cookies");
    await expect(pref).toContainText("Somente os necessários");
    await pref.getByRole("button", { name: "Aceitar" }).click();
    await expect(pref).toContainText("Aceitos");
    escolha = (await context.cookies()).find((c) => c.name === "cookies_escolha");
    expect(escolha?.value).toBe("aceitos");
  });

  test("Aceitar também fecha o aviso", async ({ page, context }) => {
    await page.goto("/cadastro");
    await page.getByTestId("aviso-cookies").getByRole("button", { name: "Aceitar" }).click();
    await expect(page.getByTestId("aviso-cookies")).toHaveCount(0);
    expect((await context.cookies()).find((c) => c.name === "cookies_escolha")?.value).toBe("aceitos");
  });
});

test("o cadastro grava o aceite versionado dos Termos e da Privacidade", async ({ page }) => {
  const u = await criarUsuarioConfirmado();
  criados.push(u.email);
  await entrar(page, u.email, u.senha);
  await expect(page).toHaveURL(/\/completar-cadastro/);
  await esperarHidratar(page);
  await expect(page.locator("form").getByRole("link", { name: /Termos de Uso/ })).toHaveAttribute("href", "/termos");
  await expect(page.locator("form").getByRole("link", { name: /Política de Privacidade/ })).toHaveAttribute("href", "/privacidade");
  await page.getByLabel("Nome").fill("Ana Aceite");
  await page.getByLabel("CPF").fill(mascararCpf(gerarCpf()));
  await page.getByLabel(/aceito os termos/i).check();
  await page.getByRole("button", { name: "Concluir cadastro" }).click();
  await expect(page).toHaveURL(/\/painel/);
  await expect(page.getByRole("heading", { name: "Painel" })).toBeVisible();

  const { data } = await clienteServico().from("aceites").select("documento, versao").eq("conta_id", u.id).order("documento");
  const obrig = DOCUMENTOS.filter((d) => d.obrigatorio);
  expect(data).toEqual(obrig.map((d) => ({ documento: d.id, versao: d.versao })).sort((a, b) => a.documento.localeCompare(b.documento)));
});

test("versão nova pendente: tela de aceite, painel travado, aceitar libera", async ({ page }, info) => {
  const u = await registrarPersonal(gerarCpf());
  criados.push(u.email);
  const s = clienteServico();
  // Simula uma versão nova dos Termos: a pessoa não tem o aceite da versão vigente.
  expect((await s.from("aceites").delete().eq("conta_id", u.id).eq("documento", "termos")).error).toBeNull();

  await entrar(page, u.email, u.senha);
  await expect(page).toHaveURL(/\/painel\/aceitar-termos$/);
  const tela = page.getByTestId("aceitar-termos");
  await expect(tela.getByRole("heading", { name: "Atualizamos nossos termos" })).toBeVisible();
  await expect(tela).toContainText("Termos de Uso");
  await expect(tela).not.toContainText("Política de Privacidade");
  await expect(tela.getByRole("button", { name: "Sair" })).toBeVisible();
  // Texto neutro: a exclusão ou o encerramento fica em Minha conta, que abre mesmo com a versão pendente.
  await expect(tela).not.toContainText("desfazer");
  await expect(tela.getByRole("link", { name: "Ir para Minha conta" })).toBeVisible();
  await page.goto("/painel/conta");
  await expect(page).toHaveURL(/\/painel\/conta$/);

  // Sem aceitar, o resto do painel não abre.
  await page.goto("/painel/agenda");
  await expect(page).toHaveURL(/\/painel\/aceitar-termos$/);

  // O login ficou nos registros de acesso (Marco Civil, art. 15), com a data e o navegador.
  const { data: acessos } = await s.from("registros_acesso").select("evento, user_agent, em").eq("conta_id", u.id);
  expect(acessos?.some((r) => r.evento === "login" && !!r.user_agent && !!r.em)).toBe(true);

  await esperarHidratar(page);
  await tela.getByRole("button", { name: "Aceitar" }).click();
  await expect(page).toHaveURL(/\/painel$/);
  await expect(page.getByRole("heading", { name: "Painel" })).toBeVisible();
  const { data } = await s.from("aceites").select("versao").eq("conta_id", u.id).eq("documento", "termos");
  expect(data).toHaveLength(1);

  // Sem pendência, a tela de aceite devolve ao painel.
  await page.goto("/painel/aceitar-termos");
  await expect(page).toHaveURL(/\/painel$/);

  // O rodapé aparece no painel e, no celular, fica acima do menu inferior.
  const r = rodape(page);
  await r.scrollIntoViewIfNeeded();
  await expect(r.getByRole("link", { name: "Privacidade", exact: true })).toBeVisible();
  if (info.project.name === "celular-390") {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const caixaRodape = await r.boundingBox();
    // O Next pode manter a rota anterior escondida no DOM (Activity): mede só o menu visível.
    const caixaMenu = await page.getByTestId("menu-painel").filter({ visible: true }).boundingBox();
    expect(caixaRodape && caixaMenu && caixaRodape.y + caixaRodape.height <= caixaMenu.y + 1).toBe(true);
  }
});

test.describe("dados da empresa", () => {
  let original: Record<string, unknown> | null = null;

  test.afterEach(async () => {
    if (original) await clienteServico().from("empresa_config").update(original).eq("id", true);
  });

  test("o admin vê o aviso, salva os dados e a página legal mostra o novo valor", async ({ page }, info) => {
    // O registro é único e compartilhado: roda só num projeto para não disputar com o outro.
    test.skip(info.project.name !== "desktop-1280", "só no computador");
    const s = clienteServico();
    original = (await s.from("empresa_config").select("razao_social, cnpj, endereco, email_encarregado, desenvolvido_por").single()).data;
    expect((await s.from("empresa_config").update({ endereco: "", email_encarregado: "" }).eq("id", true)).error).toBeNull();

    const admin = await registrarPersonal(gerarCpf());
    criados.push(admin.email);
    expect((await s.from("papeis").insert({ conta_id: admin.id, papel: "admin" })).error).toBeNull();
    await entrar(page, admin.email, admin.senha);
    await expect(page).toHaveURL(/\/painel/);
    await page.goto("/admin");
    await expect(page.getByTestId("aviso-empresa")).toContainText("Preencha os dados da empresa antes de lançar");
    await page.getByTestId("aviso-empresa").getByRole("link").click();
    await expect(page).toHaveURL(/\/admin\/empresa$/);
    await esperarHidratar(page);

    const endereco = `Rua do Teste, ${Date.now() % 100000} - Curitiba/PR`;
    await page.getByLabel("CNPJ").fill("11.222.333/0001-82");
    await page.getByLabel("Endereço").fill(endereco);
    await page.getByLabel("E-mail do encarregado").fill("sem-arroba");
    await page.getByRole("button", { name: "Salvar dados da empresa" }).click();
    await expect(page.getByText("CNPJ inválido. Confira os números.")).toBeVisible();
    await expect(page.getByText("Informe um e-mail válido.")).toBeVisible();

    await page.getByLabel("CNPJ").fill("11.222.333/0001-81");
    await page.getByLabel("E-mail do encarregado").fill("dpo@exemplo.test");
    await page.getByLabel("Desenvolvido por").fill("Estúdio de Teste");
    await page.getByRole("button", { name: "Salvar dados da empresa" }).click();
    await expect(page.getByText("Dados da empresa salvos.")).toBeVisible();

    await page.goto("/privacidade");
    await expect(page.getByTestId("dados-controlador")).toContainText(endereco);
    await expect(page.getByTestId("dados-controlador")).toContainText("dpo@exemplo.test");
    // O rodapé (no cache, etiqueta "empresa") também foi atualizado.
    await expect(rodape(page)).toContainText(endereco);
    await expect(rodape(page)).toContainText("dpo@exemplo.test");
    await expect(rodape(page)).toContainText("Desenvolvido por Estúdio de Teste");
    await page.goto("/admin");
    await expect(page.getByTestId("aviso-empresa")).toHaveCount(0);

    // Devolve os valores originais pela própria tela (que também limpa o cache do rodapé e das páginas).
    await page.goto("/admin/empresa");
    await esperarHidratar(page);
    const o = original as Record<string, string>;
    await page.getByLabel("Razão social").fill(o.razao_social);
    await page.getByLabel("CNPJ").fill(o.cnpj);
    await page.getByLabel("Endereço").fill(o.endereco);
    await page.getByLabel("E-mail do encarregado").fill(o.email_encarregado);
    await page.getByLabel("Desenvolvido por").fill(o.desenvolvido_por);
    await page.getByRole("button", { name: "Salvar dados da empresa" }).click();
    await expect(page.getByText("Dados da empresa salvos.")).toBeVisible();
  });
});
