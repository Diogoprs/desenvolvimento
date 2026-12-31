import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import path from "node:path";

// Testes de banco: rodam contra o Supabase de desenvolvimento (npm run test:db).
// As chaves vêm do .env.local (carregado aqui, nunca impresso).
export default defineConfig({
  resolve: { alias: {
    "@": path.resolve(__dirname, "src"),
    // Os testes de banco também exercitam módulos do servidor (ex.: o expurgo com as dependências reais).
    "server-only": path.resolve(__dirname, "tests/stubs/server-only.ts"),
  } },
  test: {
    environment: "node",
    include: ["tests/db/**/*.test.ts"],
    testTimeout: 30000,
    hookTimeout: 60000,
    fileParallelism: false,
    env: loadEnv("development", __dirname, ""),
  },
});
