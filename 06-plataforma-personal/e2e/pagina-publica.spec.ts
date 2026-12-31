import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { apagarUsuariosPorEmail, clienteServico, gerarCpf, registrarPersonal, forcarPlanoGratis } from "./ajuda";

const MSG = "Olá! Vi seu perfil no Treinador e Treinados e quero saber sobre as aulas.";
let slug = "";
let treinoId = "";
let email = "";
let id = "";

test.beforeAll(async () => {
  const u = await registrarPersonal(gerarCpf());
  await forcarPlanoGratis(u.id);
  email = u.email;
  id = u.id;
  slug = `carla-mendes-${randomBytes(3).toString("hex")}`;
  const s = clienteServico();
  const ignorar = (await import("@supabase/supabase-js")).createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false }, global: { headers: { "x-ignorar-limite": "on" } } },
  );
  expect((await s.from("contas").update({ nome: "Carla Mendes" }).eq("id", id)).error).toBeNull();
  expect(
    (
      await s.from("personais").update({
        slug, cidade: "Curitiba", uf: "PR", whatsapp: "41999998888", instagram: "@carla.fit",
        especialidades: ["Emagrecimento", "Hipertrofia"], sobre: "Personal há 10 anos.",
        atendimento: ["presencial"], publicado: true,
        // Host de fora: a página não pode renderizar esta foto.
        foto_url: `https://exemplo-malicioso.test/storage/v1/object/public/avatares/${id}/perfil.webp`,
      }).eq("id", id)
    ).error,
  ).toBeNull();
  for (let i = 0; i < 12; i++) {
    expect((await ignorar.from("fotos").insert({ personal_id: id, storage_path: `${id}/f${i}.webp`, legenda: `Legenda ${i}`, ordem: i })).error).toBeNull();
  }
  expect((await s.from("tipos_treino").insert({ personal_id: id, nome: "Funcional em dupla", duracao_min: 50, preco: 90 })).error).toBeNull();
  expect((await s.from("academias").insert({ personal_id: id, nome: "Academia Central", endereco: "Rua A, 10" })).error).toBeNull();
  const t = await s.from("treinos").insert([
    { personal_id: id, titulo: "Full body iniciante", objetivo: "Condicionamento", nivel: "iniciante", rascunho: false,
      dias: [{ nome: "Treino A", exercicios: [{ nome: "Agachamento livre", series: 3, repeticoes: "12", tempo: "", descanso: "60s", obs: "" }] }] },
    { personal_id: id, titulo: "Treino secreto em rascunho", rascunho: true, dias: [] },
  ]).select("id, titulo");
  expect(t.error).toBeNull();
  treinoId = t.data!.find((x) => x.titulo === "Full body iniciante")!.id;
});

test.afterAll(async () => {
  await apagarUsuariosPorEmail([email]);
});

test("visitante sem login vê o perfil completo", async ({ page }) => {
  await page.goto(`/${slug}`);
  await expect(page.getByRole("heading", { level: 1, name: "Carla Mendes" })).toBeVisible();
  await expect(page.getByText("Curitiba, PR")).toBeVisible();
  // Só 10 das 12 fotos estão liberadas pelo plano grátis.
  await expect(page.getByRole("region", { name: "Galeria" }).getByRole("img")).toHaveCount(10);
  await expect(page.getByText("Funcional em dupla")).toBeVisible();
  await expect(page.getByText("Academia Central")).toBeVisible();
  await expect(page.getByRole("link", { name: /Full body iniciante/ })).toBeVisible();
  await expect(page.getByText("Treino secreto em rascunho")).toHaveCount(0);
  // Foto de perfil de outro host não é renderizada.
  await expect(page.locator('img[src*="exemplo-malicioso"]')).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Agendar aula" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Agendar aula" })).toHaveCount(0);

  const zap = page.getByRole("link", { name: /WhatsApp/ });
  const href = (await zap.getAttribute("href"))!;
  expect(href.startsWith("https://wa.me/5541999998888?text=")).toBe(true);
  expect(decodeURIComponent(href.split("?text=")[1])).toBe(MSG);
  await expect(page.getByRole("link", { name: "Instagram" })).toHaveAttribute("href", "https://instagram.com/carla.fit");
});

test("tem prévia para redes sociais", async ({ page }) => {
  await page.goto(`/${slug}`);
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "Carla Mendes | Personal trainer em Curitiba");
  const img = await page.locator('meta[property="og:image"]').getAttribute("content");
  expect(img).toBeTruthy();
  // A primeira visita compila a rota da imagem (dev): tenta de novo até responder.
  await expect(async () => {
    const r = await page.request.get(new URL(img!).pathname);
    expect(r.status()).toBe(200);
    expect(r.headers()["content-type"]).toContain("image/png");
  }).toPass({ timeout: 20000 });
});

test("abre o treino com exercícios e aviso", async ({ page }) => {
  await page.goto(`/${slug}`);
  await page.getByRole("link", { name: /Full body iniciante/ }).click();
  await expect(page).toHaveURL(new RegExp(`/${slug}/treinos/${treinoId}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Full body iniciante" })).toBeVisible();
  await expect(page.getByText("Agachamento livre")).toBeVisible();
  await expect(page.getByText("Consulte um profissional antes de começar.")).toBeVisible();
});

test("slug inexistente e treino em rascunho mostram 404 em português", async ({ page }) => {
  const resposta = await page.goto("/slug-que-nao-existe");
  expect(resposta?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Perfil não encontrado" })).toBeVisible();
  const rascunho = await clienteServico().from("treinos").select("id").eq("personal_id", id).eq("rascunho", true).single();
  await page.goto(`/${slug}/treinos/${rascunho.data!.id}`);
  await expect(page.getByRole("heading", { name: "Perfil não encontrado" })).toBeVisible();
});

test("maiúsculas redirecionam para o link normalizado", async ({ page }) => {
  const maiusculo = slug.replace("carla-mendes", "Carla-Mendes");
  await page.goto(`/${maiusculo}`);
  await expect(page).toHaveURL(new RegExp(`/${slug}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Carla Mendes" })).toBeVisible();
});

test("rotas fixas continuam funcionando", async ({ page }) => {
  await page.goto("/entrar");
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeVisible();
});
