import { test, expect, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { apagarUsuariosPorEmail, clienteServico, gerarCpf, registrarPersonal, esperarHidratar } from "./ajuda";

// PNG 1x1 válido (o navegador reduz e converte para WebP antes de enviar).
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const criados: { id: string; email: string }[] = [];
test.afterEach(async () => {
  const lote = criados.splice(0);
  if (lote.length === 0) return;
  await clienteServico().storage.from("avatares").remove(lote.map((u) => `${u.id}/perfil.webp`));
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

test("assistente, perfil e publicação do começo ao fim", async ({ page }) => {
  const u = await registrarPersonal(gerarCpf());
  criados.push(u);
  const outro = await registrarPersonal(gerarCpf());
  criados.push(outro);
  const servico = clienteServico();
  // Sufixo aleatório: os dois projetos (390 e 1280) rodam em paralelo e o link é único no banco.
  const sufixo = randomBytes(3).toString("hex");
  const slugDoOutro = `outro-${sufixo}`;
  const meuSlug = `maria-treinadora-${sufixo}`;
  expect((await servico.from("personais").update({ slug: slugDoOutro }).eq("id", outro.id)).error).toBeNull();

  // O CEP é consultado no navegador: resposta fixa para o teste não depender da internet.
  await page.route("**/brasilapi.com.br/api/cep/v2/**", (r) =>
    r.fulfill({
      json: {
        cep: "01310100", state: "SP", city: "São Paulo", neighborhood: "Bela Vista",
        street: "Avenida Paulista", location: { coordinates: { latitude: "-23.56", longitude: "-46.65" } },
      },
    }),
  );

  await entrar(page, u);
  await page.goto("/painel/boas-vindas");
  await esperarHidratar(page);

  // Passo 1: nome e foto
  await page.getByLabel("Nome", { exact: true }).fill(`Maria Treinadora ${sufixo}`);
  await page.getByLabel("Foto de perfil").setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByText("Foto enviada")).toBeVisible();
  await page.getByRole("button", { name: "Continuar" }).click();

  // Passo 2: WhatsApp e CEP (a cidade vem sozinha)
  await page.getByLabel("WhatsApp").fill("(11) 98765-4321");
  await page.getByLabel("CEP").fill("01310-100");
  await expect(page.getByLabel("Cidade")).toHaveValue("São Paulo");
  await page.getByRole("button", { name: "Continuar" }).click();

  // Passo 3: link sugerido a partir do nome
  const campoLink = page.getByLabel("Link do perfil");
  await expect(campoLink).toHaveValue(meuSlug);
  await expect(page.getByText("Link disponível")).toBeVisible();
  await campoLink.fill(slugDoOutro);
  await expect(page.getByText("Esse link já está em uso")).toBeVisible();
  await campoLink.fill(meuSlug);
  await expect(page.getByText("Link disponível")).toBeVisible();
  await page.getByRole("button", { name: "Concluir" }).click();

  // Perfil: não dá para publicar e mostra o que falta
  await expect(page).toHaveURL(/\/painel\/perfil/);
  await esperarHidratar(page, 2); // formulário + publicação
  const publicar = page.getByRole("button", { name: "Publicar", exact: true });
  await expect(publicar).toBeDisabled();
  await expect(page.getByTestId("situacao-cadastro")).toHaveText("Página ainda não publicada");
  await expect(page.getByRole("button", { name: "Enviar para análise" })).toBeEnabled();
  const lista = page.getByTestId("lista-faltando");
  for (const item of ["CREF", "Especialidades", "Sobre mim", "Formas de atendimento", "Preço da aula", "Pelo menos 1 tipo de treino"]) {
    await expect(lista).toContainText(item);
  }
  for (const item of ["Nome", "Foto de perfil", "Link do perfil", "WhatsApp", "CEP"]) {
    await expect(lista).not.toContainText(item);
  }
  await expect(page.getByRole("link", { name: "Enviar CREF" })).toHaveAttribute("href", "/painel/cref");

  // Trocar o link avisa que o antigo para de funcionar
  await page.getByLabel("Link do perfil").fill("maria-nova");
  await expect(page.getByText("o link antigo vai parar de funcionar")).toBeVisible();
  await page.getByLabel("Link do perfil").fill(meuSlug);

  // Completa o que o formulário cobre
  await page.getByRole("button", { name: "Emagrecimento" }).click();
  await page.getByLabel("Sobre mim").fill("Personal há 10 anos, foco em emagrecimento.");
  await page.getByLabel("Presencial").check();
  await page.getByLabel("Preço da aula").fill("120");
  await page.getByRole("button", { name: "Salvar perfil" }).click();
  await expect(page.getByText("Perfil salvo")).toBeVisible();
  await expect(lista).not.toContainText("Sobre mim");
  await expect(publicar).toBeDisabled();

  // CREF e tipo de treino chegam por outros caminhos (tarefas seguintes): servidor
  expect((await servico.from("personais").update({ cref_numero: "012345-G", cref_uf: "SP", cref_foto_path: `${u.id}/carteira.png` }).eq("id", u.id)).error).toBeNull();
  expect((await servico.from("tipos_treino").insert({ personal_id: u.id, nome: "Funcional" })).error).toBeNull();

  await page.reload();
  await esperarHidratar(page, 2);
  await expect(publicar).toBeEnabled();
  await publicar.click();
  await expect(page.getByText("Seu perfil está no ar")).toBeVisible();
  await expect(page.getByTestId("situacao-cadastro")).toHaveText("Cadastro ativo");
  await expect(page.getByRole("link", { name: new RegExp(meuSlug) })).toHaveAttribute("href", new RegExp(`/${meuSlug}$`));
});
