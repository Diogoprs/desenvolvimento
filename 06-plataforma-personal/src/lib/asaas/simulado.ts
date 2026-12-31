// Asaas simulado para o desenvolvimento e o ponta a ponta (o sandbox não responde de toda máquina).
// Só com DEV_FERRAMENTAS=1 fora de produção, e só para ids que começam com "sim_" (os do simulador do
// admin e os semeados pelos testes). Um id com "_falha" simula a recusa do Asaas. Fora disso, chama o Asaas.
import { randomUUID } from "node:crypto";
import {
  atualizarValorAssinatura,
  cancelarAssinaturaAsaas,
  cancelarCobrancaAsaas,
  criarCobrancaAvulsa,
  ErroAsaas,
  estornarCobrancaAsaas,
} from "@/lib/asaas/cliente";
import { ferramentasDevLigadas } from "@/lib/dev-ferramentas";

export function idSimulado(id: string): boolean {
  return ferramentasDevLigadas() && id.startsWith("sim_");
}

async function simularOu(id: string, real: (id: string) => Promise<void>): Promise<void> {
  if (!idSimulado(id)) return real(id);
  if (id.includes("_falha")) throw new ErroAsaas(400, "simulado", "");
}

export const estornarOuSimular = (id: string, valor?: number) => simularOu(id, (x) => estornarCobrancaAsaas(x, undefined, valor));
export const cancelarAssinaturaOuSimular = (id: string) => simularOu(id, cancelarAssinaturaAsaas);
export const cancelarCobrancaOuSimular = (id: string) => simularOu(id, cancelarCobrancaAsaas);

/** Cliente "sim_": cria uma cobrança avulsa falsa (id sim_pay_..., link do sandbox que o teste intercepta). */
export async function criarCobrancaAvulsaOuSimular(d: Parameters<typeof criarCobrancaAvulsa>[0]): Promise<{ id: string; invoiceUrl: string }> {
  if (!idSimulado(d.customer)) return criarCobrancaAvulsa(d);
  if (d.customer.includes("_falha")) throw new ErroAsaas(400, "simulado", "");
  const id = `sim_pay_${randomUUID()}`;
  return { id, invoiceUrl: `https://sandbox.asaas.com/i/${id}` };
}

/** Assinatura "sim_": não fala com o Asaas. */
export async function atualizarValorOuSimular(id: string, valor: number, pendentes = true): Promise<void> {
  if (idSimulado(id)) return;
  await atualizarValorAssinatura(id, valor, undefined, pendentes);
}
