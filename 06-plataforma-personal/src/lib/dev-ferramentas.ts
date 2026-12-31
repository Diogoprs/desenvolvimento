/** Ferramentas de desenvolvimento (simular pagamento): só com DEV_FERRAMENTAS=1 e nunca em produção. */
export function ferramentasDevLigadas(): boolean {
  return process.env.DEV_FERRAMENTAS === "1" && process.env.NODE_ENV !== "production";
}
