import { test, expect, type Page } from "@playwright/test";
import { apagarUsuariosPorEmail, clienteServico, esperarHidratar, gerarCpf, registrarPersonal } from "./ajuda";

// verificação em duas etapas por e-mail. Sem RESEND_API_KEY, o código aparece na
// caixa de teste da tela (DEV_FERRAMENTAS=1 no .env.local).
test.setTimeout(150000);
const criados: string[] = [];
const s = clienteServico();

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

async function codigoDaCaixa(page: Page): Promise<string> {
  const caixa = page.getByTestId("codigo-teste");
  await expect(caixa).toHaveText(/^\d{6}$/);
  return (await caixa.textContent())!.trim();
}

const outro = (c: string) => (c === "000000" ? "111111" : "000000");

async function ligarPeloBanco(id: string) {
  const agora = new Date().toISOString();
  expect((await s.from("segundo_fator").upsert({ conta_id: id, ligado: true, ligado_em: agora })).error).toBeNull();
}

test("ligar, sair, entrar pede código, errado recusa, certo entra, confiar no aparelho", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "fluxo completo só no computador");
  const u = await registrarPersonal(gerarCpf());
  criados.push(u.email);

  // Ligar em Minha conta (só liga depois de confirmar o código enviado).
  await preencherEntrar(page, u);
  await expect(page).toHaveURL(/\/painel/, { timeout: 15000 });
  await page.goto("/painel/conta");
  await esperarHidratar(page);
  const secao = page.getByTestId("secao-segundo-fator");
  await expect(secao.getByTestId("segundo-fator-situacao")).toHaveText("Desligada.");
  await expect(secao).toContainText("Recomendamos ligar");
  await secao.getByRole("button", { name: "Ligar verificação" }).click();
  await expect(secao.getByRole("status").filter({ hasText: "Enviamos um código" })).toBeVisible();
  const codigoLigar = await codigoDaCaixa(page);
  await secao.getByLabel("Código de 6 dígitos").fill(outro(codigoLigar));
  await secao.getByRole("button", { name: "Confirmar e ligar" }).click();
  await expect(secao.getByRole("alert")).toContainText("Código incorreto");
  expect((await s.from("segundo_fator").select("ligado").eq("conta_id", u.id).maybeSingle()).data?.ligado ?? false).toBe(false);
  await secao.getByLabel("Código de 6 dígitos").fill(codigoLigar);
  await secao.getByRole("button", { name: "Confirmar e ligar" }).click();
  await expect(secao.getByTestId("segundo-fator-situacao")).toContainText("Ligada");
  expect((await s.from("segundo_fator").select("ligado").eq("conta_id", u.id).single()).data?.ligado).toBe(true);
  // Esta sessão já está verificada: o painel continua aberto.
  await page.goto("/painel/agenda");
  await expect(page).toHaveURL(/\/painel\/agenda$/);

  // Sair e entrar de novo: pede o código.
  await page.goto("/painel/conta");
  await esperarHidratar(page);
  await page.getByRole("button", { name: "Sair da conta" }).click();
  await expect(page).toHaveURL(/\/entrar/);
  await preencherEntrar(page, u);
  await expect(page).toHaveURL(/\/verificar/, { timeout: 15000 });
  await esperarHidratar(page);
  await expect(page.getByRole("heading", { name: "Verificação em duas etapas" })).toBeVisible();
  const codigo = await codigoDaCaixa(page);

  // Sem o código, o painel e o admin não abrem.
  await page.goto("/painel/alunos");
  await expect(page).toHaveURL(/\/verificar\?volta=%2Fpainel%2Falunos$/);
  await esperarHidratar(page);

  // Errado recusa (e conta a tentativa).
  await page.getByLabel("Código de 6 dígitos").fill(outro(codigo));
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(page.locator("p[role=alert]")).toContainText("Código incorreto. Restam 4 tentativas.");

  // Certo entra; confiar neste aparelho.
  await page.getByLabel("Código de 6 dígitos").fill(codigo);
  await page.getByLabel("Confiar neste aparelho por 30 dias").check();
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(page).toHaveURL(/\/painel\/alunos$/, { timeout: 15000 });
  const cookie = (await page.context().cookies()).find((c) => c.name === "tt_aparelho");
  expect(cookie?.httpOnly).toBe(true);
  expect((await s.from("aparelhos_confiaveis").select("id").eq("conta_id", u.id)).data).toHaveLength(1);

  // Próximo login neste aparelho: não pede o código.
  await page.goto("/painel/conta");
  await esperarHidratar(page);
  await page.getByRole("button", { name: "Sair da conta" }).click();
  await expect(page).toHaveURL(/\/entrar/);
  await preencherEntrar(page, u);
  await expect(page).toHaveURL(/\/painel/, { timeout: 15000 });
  await expect(page).not.toHaveURL(/verificar/);

  // Sair de todos os aparelhos encerra a confiança: o login seguinte pede o código de novo.
  await page.goto("/painel/conta");
  await esperarHidratar(page);
  await page.getByRole("button", { name: "Sair de todos os aparelhos" }).click();
  await expect(page).toHaveURL(/\/entrar/);
  expect((await s.from("aparelhos_confiaveis").select("id").eq("conta_id", u.id)).data).toEqual([]);
  await preencherEntrar(page, u);
  await expect(page).toHaveURL(/\/verificar/, { timeout: 15000 });
});

test("admin com a verificação ligada só abre o /admin depois do código; desliga a de um personal", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "só no computador");
  const admin = await registrarPersonal(gerarCpf());
  const personal = await registrarPersonal(gerarCpf());
  criados.push(admin.email, personal.email);
  expect((await s.from("papeis").insert({ conta_id: admin.id, papel: "admin" })).error).toBeNull();
  await ligarPeloBanco(admin.id);
  await ligarPeloBanco(personal.id);

  await preencherEntrar(page, admin);
  await expect(page).toHaveURL(/\/verificar/, { timeout: 15000 });
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/verificar\?volta=%2Fadmin$/);
  await esperarHidratar(page);
  await page.getByLabel("Código de 6 dígitos").fill(await codigoDaCaixa(page));
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });

  await page.goto(`/admin/personais/${personal.id}`);
  await esperarHidratar(page);
  const acesso = page.getByTestId("ficha-acesso");
  await expect(acesso.getByTestId("segundo-fator-ficha")).toContainText("ligada");
  await acesso.getByRole("button", { name: "Desligar verificação" }).click();
  await acesso.getByLabel("Motivo").fill("Perdeu o acesso ao e-mail");
  await acesso.getByRole("button", { name: "Confirmar e desligar" }).click();
  await expect(acesso.getByTestId("segundo-fator-ficha")).toContainText("desligada");
  await expect(page.getByTestId("item-historico").filter({ hasText: "Verificação em duas etapas desligada" }))
    .toContainText("Perdeu o acesso ao e-mail");
  expect((await s.from("segundo_fator").select("ligado").eq("conta_id", personal.id).single()).data?.ligado).toBe(false);
});

test("celular: a tela de verificação cabe na tela e leva ao painel", async ({ page }, info) => {
  test.skip(info.project.name !== "celular-390", "só no celular");
  const u = await registrarPersonal(gerarCpf());
  criados.push(u.email);
  await ligarPeloBanco(u.id);
  await preencherEntrar(page, u);
  await expect(page).toHaveURL(/\/verificar/, { timeout: 15000 });
  await esperarHidratar(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // Reenviar antes de 60 segundos: pede para aguardar.
  await page.getByRole("button", { name: "Enviar novo código" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("Aguarde");
  await page.getByLabel("Código de 6 dígitos").fill(await codigoDaCaixa(page));
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(page).toHaveURL(/\/painel/, { timeout: 15000 });
  await expect(page).not.toHaveURL(/verificar/);
});
