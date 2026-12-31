import { test, expect, type Page } from "@playwright/test";
import { apagarUsuariosPorEmail, clienteServico, gerarCpf, registrarPersonal, esperarHidratar, forcarPlanoGratis } from "./ajuda";

test.setTimeout(90000);
const criados: { id: string; email: string }[] = [];

test.afterEach(async () => {
  await apagarUsuariosPorEmail(criados.splice(0).map((u) => u.email));
});

async function entrar(page: Page, u: { email: string; senha: string }) {
  await page.goto("/entrar");
  await esperarHidratar(page);
  await page.getByLabel("E-mail").fill(u.email);
  await page.getByLabel("Senha").fill(u.senha);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/painel/);
}

async function novoPersonal(page: Page) {
  const u = await registrarPersonal(gerarCpf());
  await forcarPlanoGratis(u.id);
  criados.push(u);
  await entrar(page, u);
  return u;
}

test("tipos de treino e treinos prontos: criar, rascunho, publicar, reordenar", async ({ page }) => {
  const u = await novoPersonal(page);
  await page.goto("/painel/treinos");
  await esperarHidratar(page, 2); // tipos + treinos
  await expect(page.getByTestId("contador-tipos_treino")).toHaveText("0 de 10 tipos de treino");
  await expect(page.getByTestId("contador-treinos")).toHaveText("0 de 10 treinos");

  // Dois tipos de treino
  const nomeTipo = page.getByLabel("Nome do tipo de treino");
  await nomeTipo.fill("Funcional");
  await page.getByLabel("Duração (min)").fill("50");
  await page.getByLabel("Preço (R$)").fill("89,90");
  await page.getByRole("button", { name: "Adicionar" }).click();
  await expect(page.getByTestId("tipo-treino")).toHaveCount(1);
  await expect(page.getByTestId("tipo-treino").filter({ hasText: "Funcional" })).toContainText("50 min");
  await expect(page.getByTestId("tipo-treino").filter({ hasText: "Funcional" })).toContainText("89,90");
  await nomeTipo.fill("Musculação");
  await page.getByRole("button", { name: "Adicionar" }).click();
  await expect(page.getByTestId("tipo-treino")).toHaveCount(2);
  await expect(page.getByTestId("contador-tipos_treino")).toHaveText("2 de 10 tipos de treino");

  // Nome vazio: erro do servidor
  await nomeTipo.fill(" ");
  await page.getByRole("button", { name: "Adicionar" }).click();
  await expect(page.getByText("Informe o nome do tipo de treino.")).toBeVisible();

  // Editar o primeiro tipo
  await page.getByRole("button", { name: "Editar Funcional" }).click();
  await page.getByTestId("tipo-treino").filter({ has: page.getByRole("button", { name: "Salvar", exact: true }) }).getByLabel("Nome do tipo de treino").fill("Funcional ao ar livre");
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(page.getByText("Funcional ao ar livre")).toBeVisible();

  // Treino pronto
  await page.getByLabel("Título do treino").fill("Iniciante em casa");
  await page.getByRole("button", { name: "Criar treino" }).click();
  await expect(page).toHaveURL(/\/painel\/treinos\/[0-9a-f-]{36}$/, { timeout: 20000 });
  await esperarHidratar(page);
  await expect(page.getByTestId("situacao")).toHaveText("Rascunho");

  // Publicar vazio é recusado; rascunho vazio salva
  await page.getByRole("button", { name: "Publicar" }).click();
  await expect(page.getByText("Adicione pelo menos um dia de treino")).toBeVisible();
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
  await expect(page.getByText("Rascunho salvo.")).toBeVisible();

  await page.getByLabel("Nível").selectOption("iniciante");
  await page.getByRole("button", { name: "Adicionar dia" }).click();
  await page.getByRole("button", { name: "Publicar" }).click();
  await expect(page.getByText("Adicione pelo menos um exercício em Treino A")).toBeVisible();
  await page.getByRole("button", { name: "Adicionar exercício em Treino A" }).click();
  await page.getByTestId("exercicio-0-0").getByLabel("Exercício", { exact: true }).fill("Agachamento");
  await page.getByRole("button", { name: "Adicionar exercício em Treino A" }).click();
  await page.getByTestId("exercicio-0-1").getByLabel("Exercício", { exact: true }).fill("Flexão");
  await page.getByTestId("exercicio-0-1").getByLabel("Séries").fill("0");
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
  await expect(page.getByText(/Séries: informe um número de 1 a 20/)).toBeVisible();
  await page.getByTestId("exercicio-0-1").getByLabel("Séries").fill("4");

  await page.getByRole("button", { name: "Adicionar dia" }).click();
  await page.getByRole("button", { name: "Adicionar exercício em Treino B" }).click();
  await page.getByTestId("exercicio-1-0").getByLabel("Exercício", { exact: true }).fill("Prancha");
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
  await expect(page.getByText("Rascunho salvo.")).toBeVisible();

  // Reordenar: Flexão sobe acima de Agachamento; Treino B sobe acima do A
  await page.getByRole("button", { name: "Subir exercício 2 de Treino A" }).click();
  await expect(page.getByTestId("exercicio-0-0").getByLabel("Exercício", { exact: true })).toHaveValue("Flexão");
  await page.getByRole("button", { name: "Subir Treino B" }).click();
  await expect(page.getByTestId("dia-0").getByLabel("Nome do dia")).toHaveValue("Treino B");
  await page.getByRole("button", { name: "Descer Treino B" }).click();

  // Remover e readicionar um exercício
  await page.getByRole("button", { name: "Remover exercício 2 de Treino A" }).click();
  await expect(page.getByTestId(/^exercicio-/)).toHaveCount(2);
  await page.getByRole("button", { name: "Adicionar exercício em Treino A" }).click();
  await page.getByTestId("exercicio-0-1").getByLabel("Exercício", { exact: true }).fill("Agachamento");

  await page.getByRole("button", { name: "Publicar" }).click();
  await expect(page.getByText("Treino publicado.")).toBeVisible();
  await expect(page.getByTestId("situacao")).toHaveText("Publicado");

  // O banco guardou tudo
  const { data } = await clienteServico().from("treinos").select("*").eq("personal_id", u.id).single();
  expect(data?.rascunho).toBe(false);
  expect(data?.nivel).toBe("iniciante");
  expect(data?.dias).toHaveLength(2);
  expect(data?.dias[0].nome).toBe("Treino A");
  expect(data?.dias[0].exercicios.map((e: { nome: string }) => e.nome)).toEqual(["Flexão", "Agachamento"]);
  expect(data?.dias[0].exercicios[0].series).toBe(4);
  expect(data?.dias[1].exercicios).toHaveLength(1);

  // Lista mostra publicado
  await page.goto("/painel/treinos");
  await esperarHidratar(page, 2); // tipos + treinos
  await expect(page.getByTestId("treino").filter({ hasText: "Iniciante em casa" })).toContainText("Publicado");
  await expect(page.getByTestId("contador-treinos")).toHaveText("1 de 10 treinos");
});

test("academias: CEP preenche o endereço e o limite do plano aparece", async ({ page }) => {
  await page.route("https://brasilapi.com.br/api/cep/v2/*", (rota) =>
    rota.fulfill({
      status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ cep: "01310100", state: "SP", city: "São Paulo", neighborhood: "Bela Vista", street: "Avenida Paulista" }),
    }),
  );
  const u = await novoPersonal(page);
  const servico = clienteServico();
  const { error } = await servico.from("academias").insert(
    [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ personal_id: u.id, nome: `Academia ${n}` })),
  );
  expect(error).toBeNull();

  await page.goto("/painel/academias");

  await esperarHidratar(page);
  await expect(page.getByTestId("contador-academias")).toHaveText("8 de 10 academias");

  await page.getByLabel("Nome da academia").fill("Smart Fit Paulista");
  await page.getByLabel("CEP").fill("01310100");
  await expect(page.getByLabel("Endereço")).toHaveValue("Avenida Paulista, Bela Vista, São Paulo - SP");
  await page.getByRole("button", { name: "Adicionar" }).click();
  await expect(page.getByTestId("academia")).toHaveCount(9);
  await expect(page.getByTestId("contador-academias")).toHaveText("9 de 10 academias");

  await page.getByLabel("Nome da academia").fill("Bluefit");
  await page.getByRole("button", { name: "Adicionar" }).click();
  await expect(page.getByTestId("contador-academias")).toHaveText("10 de 10 academias");
  await expect(page.getByText("Você chegou ao limite do seu plano.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Adicionar" })).toHaveCount(0);

  // Mesmo burlando a tela, o banco recusa a 11ª
  const { error: erroLimite } = await servico.from("academias").insert({ personal_id: u.id, nome: "Décima primeira" });
  expect(erroLimite?.message).toContain("LIMITE_PLANO");

  // Apagar libera vaga
  await page.getByRole("button", { name: "Apagar Bluefit" }).click();
  await page.getByRole("button", { name: "Confirmar" }).click();
  await expect(page.getByTestId("contador-academias")).toHaveText("9 de 10 academias");
});
