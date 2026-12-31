import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ferramentasDevLigadas } from "@/lib/dev-ferramentas";
import type { Finalidade } from "./servico";

// Caixa de teste do desenvolvimento: o último código enviado para cada conta, para aparecer na tela de
// verificação (e nos testes ponta a ponta) sem precisar de e-mail de verdade. Só com DEV_FERRAMENTAS=1 e
// fora de produção; nunca grava nada em produção. Fica num arquivo por conta na pasta temporária do
// sistema (funciona mesmo com mais de um processo do servidor de desenvolvimento).

export type ItemCaixaTeste = { codigo: string; finalidade: Finalidade; em: string };

const PASTA = path.join(tmpdir(), "treinador-treinados-caixa-teste");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function arquivo(conta: string): string | null {
  return UUID.test(conta) ? path.join(PASTA, `${conta.toLowerCase()}.json`) : null;
}

export async function gravarCaixaTeste(conta: string, codigo: string, finalidade: Finalidade): Promise<void> {
  const a = arquivo(conta);
  if (!a || !ferramentasDevLigadas()) return;
  try {
    await mkdir(PASTA, { recursive: true });
    await writeFile(a, JSON.stringify({ codigo, finalidade, em: new Date().toISOString() } satisfies ItemCaixaTeste));
  } catch {
    // Só uma ajuda de teste: falhar aqui não atrapalha o envio.
  }
}

export async function lerCaixaTeste(conta: string): Promise<ItemCaixaTeste | null> {
  const a = arquivo(conta);
  if (!a || !ferramentasDevLigadas()) return null;
  try {
    return JSON.parse(await readFile(a, "utf8")) as ItemCaixaTeste;
  } catch {
    return null;
  }
}
