// npm run cobranca: chama a rota /api/cobranca-diaria do servidor (local: npm run dev rodando) com o segredo
// EXPURGO_SEGREDO do .env.local. Mostra só as contagens; nunca imprime o segredo.
// Endereço: EXPURGO_URL, ou NEXT_PUBLIC_SITE_URL, ou http://localhost:3000.
import { existsSync } from "node:fs";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const segredo = process.env.EXPURGO_SEGREDO;
if (!segredo) {
  console.error("Defina EXPURGO_SEGREDO no .env.local (veja o .env.example).");
  process.exit(1);
}
const base = process.env.EXPURGO_URL ?? process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

let resposta;
try {
  resposta = await fetch(new URL("/api/cobranca-diaria", base), { method: "POST", headers: { "x-expurgo-segredo": segredo } });
} catch {
  console.error(`Não foi possível chamar ${base}/api/cobranca-diaria. O servidor está rodando (npm run dev)?`);
  process.exit(1);
}
const corpo = await resposta.json().catch(() => ({}));
console.log(`Cobrança diária (${resposta.status}):`, corpo);
process.exit(resposta.ok ? 0 : 1);
