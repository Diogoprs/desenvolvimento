import { test, expect } from "@playwright/test";
import {
  apagarUsuariosPorEmail, clienteServico, emailTeste, gerarCpf, registrarPersonal, senhaTeste,
} from "./ajuda";
import { aceitesAtuais } from "../src/lib/legal/documentos";

const criados: string[] = [];
test.afterEach(async () => {
  await apagarUsuariosPorEmail(criados.splice(0));
});

// Link de confirmação real do Auth, gerado pela Admin API (sem enviar e-mail).
// Por padrão, o metadata traz as versões vigentes, como o formulário de cadastro manda.
async function linkDeConfirmacao(cpf: string, comMetadata: boolean, aceites: unknown = aceitesAtuais()) {
  const email = emailTeste();
  criados.push(email);
  const { data, error } = await clienteServico().auth.admin.generateLink({
    type: "signup",
    email,
    password: senhaTeste(),
    options: comMetadata ? { data: { nome: "Ana Personal", cpf, aceite: true, aceites } } : undefined,
  });
  if (error) throw new Error(`generateLink falhou: ${error.message}`);
  return `/auth/callback?token_hash=${data.properties.hashed_token}&type=signup`;
}

test("callback: com os dados do cadastro cria a conta e vai ao painel", async ({ page }) => {
  await page.goto(await linkDeConfirmacao(gerarCpf(), true));
  await expect(page).toHaveURL(/\/painel$/);
  await expect(page.getByRole("heading", { name: "Painel" })).toBeVisible();
});

test("callback: versão futura no metadata (pré-aceite) não é gravada; a conta abre na tela de aceite", async ({ page }) => {
  const futuras = aceitesAtuais().map((a) => ({ ...a, versao: a.versao + 1 }));
  await page.goto(await linkDeConfirmacao(gerarCpf(), true, futuras));
  await expect(page).toHaveURL(/\/painel\/aceitar-termos$/);
  await expect(page.getByTestId("aceitar-termos").getByRole("heading", { name: "Atualizamos nossos termos" })).toBeVisible();
});

test("callback: sem os dados do cadastro vai para completar o cadastro", async ({ page }) => {
  await page.goto(await linkDeConfirmacao(gerarCpf(), false));
  await expect(page).toHaveURL(/\/completar-cadastro$/);
});

test("callback: CPF já cadastrado mostra a mensagem", async ({ page }) => {
  const cpf = gerarCpf();
  const existente = await registrarPersonal(cpf);
  criados.push(existente.email);
  await page.goto(await linkDeConfirmacao(cpf, true));
  await expect(page).toHaveURL(/\/completar-cadastro/);
  await expect(page.getByText("Este CPF já tem uma conta. Use 'Entrar'.")).toBeVisible();
});

const AVISO_LINK = "Link inválido ou expirado. Entre com seu e-mail e senha ou peça um novo link.";
const AVISO_NAVEGADOR = "Não foi possível abrir o link. Abra o link no mesmo navegador em que pediu, ou peça um novo link.";
for (const [nome, caminho, erro, aviso] of [
  // código PKCE sem o cookie do navegador que pediu (ou inválido): sugere abrir no mesmo navegador
  ["código inválido", "/auth/callback?code=inexistente", "link_outro_navegador", AVISO_NAVEGADOR],
  ["token inválido", "/auth/callback?token_hash=inexistente&type=signup", "link_invalido", AVISO_LINK],
  ["sem código", "/auth/callback", "link_invalido", AVISO_LINK],
] as const) {
  test(`callback: ${nome} volta para /entrar com aviso`, async ({ page }) => {
    await page.goto(caminho);
    await expect(page).toHaveURL(new RegExp(`/entrar\\?erro=${erro}$`));
    await expect(page.getByText(aviso)).toBeVisible();
  });
}

// quem chega pelo link (recuperação de senha; na etapa 18, Google) passa pela mesma
// verificação em duas etapas do login com senha.
test("callback: com a verificação ligada, o link de recuperação leva antes à tela do código", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "só no computador");
  const u = await registrarPersonal(gerarCpf());
  criados.push(u.email);
  const s = clienteServico();
  expect((await s.from("segundo_fator").insert({ conta_id: u.id, ligado: true, ligado_em: new Date().toISOString() })).error).toBeNull();
  const { data, error } = await s.auth.admin.generateLink({ type: "recovery", email: u.email });
  if (error) throw new Error(`generateLink falhou: ${error.message}`);
  await page.goto(`/auth/callback?token_hash=${data.properties.hashed_token}&type=recovery&volta=/redefinir-senha`);
  await expect(page).toHaveURL(/\/verificar\?volta=%2Fredefinir-senha$/);
  await page.goto("/redefinir-senha");
  await expect(page).toHaveURL(/\/verificar\?volta=%2Fredefinir-senha$/);
  await expect(page.getByTestId("codigo-teste")).toHaveText(/^\d{6}$/);
});
