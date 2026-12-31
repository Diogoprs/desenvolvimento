import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 30000,
  reporter: "list",
  // O servidor de desenvolvimento compila cada rota na primeira visita; com muitos testes em paralelo
  // isso estoura os prazos. Por isso poucos workers fora do CI.
  workers: process.env.CI ? 1 : 2,
  use: {
    baseURL: "http://localhost:3000",
    channel: "chrome",
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    // Todo teste começa com a escolha de cookies já feita (o aviso não cobre a tela).
    // O e2e/legal.spec.ts limpa isto para testar o aviso na primeira visita.
    storageState: "e2e/fixtures/estado-cookies.json",
  },
  projects: [
    {
      name: "celular-390",
      use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 390, height: 844 } },
    },
    {
      name: "desktop-1280",
      use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    timeout: 120000,
  },
});
