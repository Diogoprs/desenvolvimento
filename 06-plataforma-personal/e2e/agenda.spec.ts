import { test, expect, type Page } from "@playwright/test";
import { somarDias, diaSemanaDeData, hojeISO } from "../src/lib/agenda/tempo";
import { apagarUsuariosPorEmail, clienteServico, esperarHidratar, gerarCpf, registrarPersonal, forcarPlanoGratis } from "./ajuda";

test.setTimeout(120000);

// A próxima segunda-feira (pelo menos amanhã), para as horas das aulas nunca estarem no passado.
const amanha = somarDias(hojeISO(), 1);
const SEG = somarDias(amanha, (8 - diaSemanaDeData(amanha)) % 7);
const QUA = somarDias(SEG, 2);
const SEX = somarDias(SEG, 4);

let personal: { id: string; email: string; senha: string };

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  personal = await registrarPersonal(gerarCpf());
  await forcarPlanoGratis(personal.id);
  const { error } = await clienteServico().from("alunos").insert(
    ["Maria", "Ana", "Joao"].map((nome) => ({ personal_id: personal.id, nome })),
  );
  if (error) throw new Error(`alunos: ${error.message}`);
});

test.afterAll(async () => {
  if (personal) await apagarUsuariosPorEmail([personal.email]);
});

async function entrar(page: Page) {
  await page.goto("/entrar");
  await esperarHidratar(page);
  await page.getByLabel("E-mail").fill(personal.email);
  await page.getByLabel("Senha").fill(personal.senha);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/painel/);
}

async function verDia(page: Page, data: string, aulas: number) {
  await page.goto(`/painel/agenda?data=${data}&visao=dia`);
  await expect(page.getByTestId("aula")).toHaveCount(aulas);
  await esperarHidratar(page, aulas);
}

const resumo = (page: Page, nome: string) => page.getByTestId("aula").filter({ hasText: nome });

test("atendimento seg-sex, série Maria seg/qua/sex e cancelar só a de quarta", async ({ page }) => {
  await entrar(page);
  await page.goto("/painel/agenda/horarios");
  await esperarHidratar(page);
  for (const d of ["seg", "ter", "qua", "qui", "sex"]) await page.getByLabel(d, { exact: true }).check();
  await page.getByLabel("Das").fill("06:00");
  await page.getByLabel("Até as").fill("12:00");
  await page.getByRole("button", { name: "Adicionar horário" }).click();
  await expect(page.getByTestId("horario")).toHaveCount(5);
  await expect(page.getByTestId("horario").first()).toContainText("segunda, 06:00 às 12:00");

  await page.goto(`/painel/agenda/marcar?data=${SEG}&hora=07:00`);
  await esperarHidratar(page);
  await page.getByLabel("Buscar aluno").fill("mar");
  await expect(page.getByLabel("Ana", { exact: true })).toHaveCount(0);
  await page.getByLabel("Maria", { exact: true }).check();
  await page.getByLabel("Repetir toda semana").check();
  await page.getByLabel("qua", { exact: true }).check();
  await page.getByLabel("sex", { exact: true }).check();
  await page.getByRole("button", { name: "Criar série" }).click();
  await expect(page.getByText(/^\d+ aulas criadas\.$/)).toBeVisible();
  await expect(page.getByTestId("conflito")).toHaveCount(0);

  await verDia(page, SEG, 1);
  await expect(page.getByTestId("aula")).toContainText("07:00 às 08:00");
  await expect(page.getByTestId("aula")).toContainText("Maria");
  await expect(page.getByTestId("aula")).toContainText("Toda semana");
  // 07:00 aparece como ocupado e 06:00 como livre
  await expect(page.getByTestId("livre").first()).toHaveText("06:00");
  await expect(page.getByTestId("livre").filter({ hasText: /^07:00$/ })).toHaveCount(0);

  // Cancelar só a de quarta
  await verDia(page, QUA, 1);
  await page.getByTestId("aula").getByRole("button", { name: /Maria/ }).click();
  await page.getByRole("button", { name: "Cancelar aula", exact: true }).click();
  await page.getByRole("button", { name: "Só esta aula" }).click();
  await expect(page.getByTestId("aula")).toHaveAttribute("data-status", "cancelada");
  await expect(page.getByTestId("aula")).toContainText("Cancelada");

  await verDia(page, SEG, 1);
  await expect(page.getByTestId("aula")).toHaveAttribute("data-status", "marcada");
  await expect(page.getByTestId("contador-cancelamentos")).toContainText("Cancelamentos livres: 2 de 3 neste mês");
  await verDia(page, SEX, 1);
  await expect(page.getByTestId("aula")).toHaveAttribute("data-status", "marcada");
  await verDia(page, somarDias(QUA, 7), 1);
  await expect(page.getByTestId("aula")).toHaveAttribute("data-status", "marcada");
});

test("aula em grupo, choque de horário e aviso de fora do atendimento", async ({ page }) => {
  await entrar(page);
  await page.goto(`/painel/agenda/marcar?data=${SEG}&hora=09:00`);
  await esperarHidratar(page);
  await page.getByLabel("Ana", { exact: true }).check();
  await page.getByLabel("Joao", { exact: true }).check();
  await page.getByLabel("Vagas").fill("2");
  await page.getByRole("button", { name: "Marcar aula" }).click();
  await expect(page).toHaveURL(/\/painel\/agenda\?data=/);
  await expect(page.getByTestId("aula")).toHaveCount(2);
  await esperarHidratar(page, 2);
  await expect(resumo(page, "09:00 às 10:00")).toContainText("Ana, Joao");
  await expect(resumo(page, "09:00 às 10:00")).toContainText("2/2 vagas");

  // Choque: 09:30 bate com a aula em grupo
  await page.goto(`/painel/agenda/marcar?data=${SEG}&hora=09:30`);
  await esperarHidratar(page);
  await page.getByRole("button", { name: "Marcar aula" }).click();
  await expect(page.getByText("Já existe uma aula nesse horário.")).toBeVisible();

  // Fora do atendimento: avisa, e ao confirmar cria
  await page.goto(`/painel/agenda/marcar?data=${SEG}&hora=05:00`);
  await esperarHidratar(page);
  await page.getByRole("button", { name: "Marcar aula" }).click();
  await expect(page.getByText("Este horário está fora do seu atendimento. Marcar mesmo assim?")).toBeVisible();
  await page.getByRole("button", { name: "Marcar mesmo assim" }).click();
  await expect(page).toHaveURL(/\/painel\/agenda\?data=/);
  await expect(page.getByTestId("aula")).toHaveCount(3);
  await esperarHidratar(page, 3);
  await expect(resumo(page, "05:00 às 06:00")).toBeVisible();
});

test("esta e as próximas, e a semana (7 colunas no computador, um dia no celular)", async ({ page }) => {
  await entrar(page);
  await verDia(page, SEX, 1);
  await page.getByTestId("aula").getByRole("button", { name: /Maria/ }).click();
  await page.getByRole("button", { name: "Cancelar aula", exact: true }).click();
  await page.getByLabel("Motivo (opcional)").fill("Viagem");
  await page.getByRole("button", { name: "Esta e as próximas" }).click();
  // pede confirmação dizendo o alcance, com os dias reais da série; o foco vai para o aviso
  const alcance = page.getByText(/Isso vale para todas as aulas desta série \(seg, qua, sex\) a partir de \d{2}\/\d{2}\./);
  await expect(alcance).toBeVisible();
  await expect(alcance).toBeFocused();
  await page.getByRole("button", { name: "Cancelar as próximas" }).click();
  await expect(page.getByTestId("resultado")).toHaveText(/^\d+ aulas canceladas\.$/);
  await verDia(page, somarDias(SEX, 7), 1);
  await expect(page.getByTestId("aula")).toHaveAttribute("data-status", "cancelada");
  // a série inteira acaba na sexta: a segunda seguinte também foi cancelada, e a desta semana continua
  await verDia(page, somarDias(SEG, 7), 1);
  await expect(page.getByTestId("aula")).toHaveAttribute("data-status", "cancelada");
  await verDia(page, SEG, 3);
  await expect(resumo(page, "07:00 às 08:00")).toHaveAttribute("data-status", "marcada");

  await page.goto(`/painel/agenda?data=${SEG}&visao=semana`);
  const largo = (page.viewportSize()?.width ?? 0) >= 768;
  const colunas = page.locator("section[aria-label]:visible");
  await expect(colunas).toHaveCount(largo ? 7 : 1);
  const aulas = largo ? 5 : 3;
  await expect(page.locator("[data-testid=aula]:visible")).toHaveCount(aulas);
  await esperarHidratar(page, aulas);
  if (!largo) {
    await page.getByRole("link", { name: "Próximo dia" }).click();
    await expect(page.getByTestId("titulo-visao")).toBeVisible();
    await expect(page.getByText("Sem aulas.").locator("visible=true")).toHaveCount(1);
  }
});

test("mudar o horário de uma aula e bloqueio de agenda", async ({ page }) => {
  const TER = somarDias(SEG, 1);
  await entrar(page);
  await page.goto(`/painel/agenda/marcar?data=${TER}&hora=10:00`);
  await esperarHidratar(page);
  await page.getByLabel("Observação (opcional)").fill("Avaliação");
  await page.getByRole("button", { name: "Marcar aula" }).click();
  await expect(page.getByTestId("aula")).toHaveCount(1);
  await esperarHidratar(page, 1);
  await page.getByTestId("aula").getByRole("button", { name: /10:00/ }).click();
  await page.getByRole("button", { name: "Mudar horário", exact: true }).click();
  await page.getByTestId("aula").getByLabel("Hora", { exact: true }).fill("10:30");
  await page.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByTestId("aula")).toContainText("10:30 às 11:30");

  // Mudar para fora do atendimento avisa antes (e o foco vai para o aviso)
  await page.getByTestId("aula").getByRole("button", { name: /10:30/ }).click();
  await page.getByRole("button", { name: "Mudar horário", exact: true }).click();
  await page.getByTestId("aula").getByLabel("Hora", { exact: true }).fill("23:00");
  await page.getByRole("button", { name: "Salvar" }).click();
  const fora = page.getByText("Este horário está fora do seu atendimento. Marcar mesmo assim?");
  await expect(fora).toBeVisible();
  await expect(fora).toBeFocused();
  await page.getByRole("button", { name: "Voltar" }).click();
  await expect(page.getByTestId("aula")).toContainText("10:30 às 11:30");

  // Bloqueio: o horário some dos livres e volta ao remover
  await page.goto(`/painel/agenda?data=${TER}&visao=dia`);
  await esperarHidratar(page, 1);
  await expect(page.getByTestId("livre").filter({ hasText: /^06:00$/ })).toHaveCount(1);
  await page.goto("/painel/agenda/horarios");
  await esperarHidratar(page);
  await page.getByLabel("Começa no dia").fill(TER);
  await page.getByLabel("Termina no dia").fill(TER);
  await page.getByLabel("Hora de início").fill("06:00");
  await page.getByLabel("Hora de fim").fill("07:00");
  await page.getByLabel("Motivo (opcional)").fill("Consulta");
  await page.getByRole("button", { name: "Adicionar bloqueio" }).click();
  await expect(page.getByTestId("bloqueio")).toHaveCount(1);
  await expect(page.getByTestId("bloqueio")).toContainText("Consulta");
  await page.goto(`/painel/agenda?data=${TER}&visao=dia`);
  await esperarHidratar(page, 1);
  await expect(page.getByTestId("livre").filter({ hasText: /^06:00$/ })).toHaveCount(0);
  await expect(page.getByTestId("livre").filter({ hasText: /^07:00$/ })).toHaveCount(1);
  await page.goto("/painel/agenda/horarios");
  await esperarHidratar(page);
  await page.getByRole("button", { name: /^Remover bloqueio/ }).click();
  await expect(page.getByTestId("bloqueio")).toHaveCount(0);
});

test("a 11ª alteração mostra o aviso de limite na agenda, na aula e nos horários", async ({ page }) => {
  const TER = somarDias(SEG, 1);
  // 10 alterações já registradas neste ciclo (inseridas direto, sem 10 edições lentas pela tela)
  const servico = clienteServico();
  await servico.from("alteracoes_agenda").delete().eq("personal_id", personal.id);
  const { error } = await servico.from("alteracoes_agenda").insert(
    Array.from({ length: 10 }, () => ({ personal_id: personal.id, tipo: "aula" })),
  );
  if (error) throw new Error(`alteracoes_agenda: ${error.message}`);

  await entrar(page);
  await page.goto(`/painel/agenda?data=${TER}&visao=dia`);
  await expect(page.getByTestId("aula")).toHaveCount(1);
  await esperarHidratar(page, 1);
  await expect(page.getByTestId("contador-alteracoes")).toHaveText("10 de 10 alterações de agenda neste mês");
  await expect(page.getByText("Você chegou ao limite de alterações de agenda deste mês.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Ver planos" })).toHaveAttribute("href", "/painel/plano");

  // A 11ª alteração (mudar o horário da aula) é recusada com a mensagem amigável e nada muda.
  await page.getByTestId("aula").getByRole("button", { name: /10:30/ }).click();
  await page.getByRole("button", { name: "Mudar horário", exact: true }).click();
  await page.getByTestId("aula").getByLabel("Hora", { exact: true }).fill("11:00");
  await page.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByTestId("aula").getByText(/limite de alterações de agenda deste mês/)).toBeVisible();
  await page.goto(`/painel/agenda?data=${TER}&visao=dia`);
  await expect(page.getByTestId("aula")).toContainText("10:30 às 11:30");

  // Nos horários de atendimento: contador, aviso e a mudança também é recusada.
  await page.goto("/painel/agenda/horarios");
  await esperarHidratar(page);
  await expect(page.getByTestId("contador-alteracoes")).toHaveText("10 de 10 alterações de agenda neste mês");
  await expect(page.getByText("Você chegou ao limite de alterações de agenda deste mês.").first()).toBeVisible();
  await page.getByRole("button", { name: /^Remover segunda/ }).click();
  await expect(page.getByText(/limite de alterações de agenda deste mês no seu plano/)).toBeVisible();
  await expect(page.getByTestId("horario")).toHaveCount(5);
});

test("cancelamentos livres: o contador cai e o 4º cancelamento sem alterações sobrando é recusado", async ({ page }) => {
  const TER = somarDias(SEG, 1);
  const servico = clienteServico();
  await servico.from("alteracoes_agenda").delete().eq("personal_id", personal.id);
  await entrar(page);
  await page.goto(`/painel/agenda?data=${TER}&visao=dia`);
  await expect(page.getByTestId("aula")).toHaveCount(1);
  await esperarHidratar(page, 1);
  await expect(page.getByTestId("contador-cancelamentos")).toContainText("Cancelamentos livres: 3 de 3 neste mês");

  // 3 cancelamentos já feitos as 10 alterações do plano gastas: o próximo não passa.
  const { error } = await servico.from("alteracoes_agenda").insert([
    ...Array.from({ length: 3 }, () => ({ personal_id: personal.id, tipo: "cancelamento", consome: false })),
    ...Array.from({ length: 10 }, () => ({ personal_id: personal.id, tipo: "aula", consome: true })),
  ]);
  if (error) throw new Error(`alteracoes_agenda: ${error.message}`);
  await page.goto(`/painel/agenda?data=${TER}&visao=dia`);
  await expect(page.getByTestId("aula")).toHaveCount(1);
  await esperarHidratar(page, 1);
  await expect(page.getByTestId("contador-cancelamentos")).toContainText("Cancelamentos livres: 0 de 3 neste mês");
  await expect(page.getByText("Os próximos cancelamentos deste mês contam como alteração de agenda.")).toBeVisible();
  await page.getByTestId("aula").getByRole("button", { name: /10:30/ }).click();
  await page.getByRole("button", { name: "Cancelar aula", exact: true }).click();
  await page.getByRole("button", { name: "Sim, cancelar" }).click();
  await expect(page.getByTestId("aula").getByText(/limite de alterações de agenda deste mês/)).toBeVisible();
  await page.goto(`/painel/agenda?data=${TER}&visao=dia`);
  await expect(page.getByTestId("aula")).toHaveAttribute("data-status", "marcada");
});
