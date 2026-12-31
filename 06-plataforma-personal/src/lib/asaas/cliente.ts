// Cliente mínimo da API v3 do Asaas (só servidor). `fetch`, URL e chave são injetáveis nos testes.
// Nunca registra a chave nem o corpo das respostas (têm dados pessoais).

export type OpcoesAsaas = { fetch?: typeof fetch; url?: string; chave?: string };

/** Erro devolvido pela API do Asaas. `descricao` pode conter dados pessoais: nunca registrar nem mostrar crua. */
export class ErroAsaas extends Error {
  constructor(
    public readonly status: number,
    public readonly codigo: string,
    public readonly descricao: string,
  ) {
    super(`ASAAS_HTTP_${status}`);
    this.name = "ErroAsaas";
  }
}

function config(opc?: OpcoesAsaas) {
  const url = opc?.url ?? process.env.ASAAS_API_URL;
  const chave = opc?.chave ?? process.env.ASAAS_API_KEY;
  if (!url || !chave) throw new Error("PAGAMENTO_INDISPONIVEL");
  return { url: url.replace(/\/+$/, ""), chave, f: opc?.fetch ?? fetch };
}

/** Prazo de resposta de cada chamada: sem ele, um Asaas parado prenderia a tela (TimeoutError). */
const PRAZO_MS = 20_000;

async function chamar<T>(metodo: "GET" | "POST", caminho: string, corpo: unknown, opc?: OpcoesAsaas): Promise<T> {
  const { url, chave, f } = config(opc);
  const resp = await f(`${url}${caminho}`, {
    method: metodo,
    signal: AbortSignal.timeout(PRAZO_MS),
    headers: {
      "Content-Type": "application/json",
      access_token: chave,
      "User-Agent": "treinador-treinados",
    },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  let json: unknown = null;
  try {
    json = await resp.json();
  } catch {
    json = null;
  }
  if (!resp.ok) {
    const erro = (json as { errors?: { code?: string; description?: string }[] } | null)?.errors?.[0];
    throw new ErroAsaas(resp.status, erro?.code ?? "", erro?.description ?? "");
  }
  return json as T;
}

export async function criarClienteAsaas(
  d: { nome: string; cpfCnpj: string; email: string },
  opc?: OpcoesAsaas,
): Promise<{ id: string }> {
  const r = await chamar<{ id: string }>("POST", "/customers", { name: d.nome, cpfCnpj: d.cpfCnpj, email: d.email }, opc);
  return { id: r.id };
}

export async function criarAssinatura(
  d: { customer: string; valor: number; proximoVencimento: string; descricao: string; externalReference: string },
  opc?: OpcoesAsaas,
): Promise<{ id: string }> {
  const r = await chamar<{ id: string }>(
    "POST",
    "/subscriptions",
    {
      customer: d.customer,
      billingType: "UNDEFINED", // o personal escolhe Pix, cartão ou boleto na fatura do Asaas
      cycle: "MONTHLY",
      value: d.valor,
      nextDueDate: d.proximoVencimento,
      description: d.descricao,
      externalReference: d.externalReference,
    },
    opc,
  );
  return { id: r.id };
}

/**
 * Muda o valor da assinatura. Com `pendentes` (padrão), `updatePendingPayments: true` faz a mensalidade já
 * gerada (e ainda não paga) sair pelo valor novo; sem ele, só as faturas geradas depois (subida de plano,
 * spec 6.18). A cobrança avulsa de troca não é da assinatura, então não muda.
 */
export async function atualizarValorAssinatura(id: string, valor: number, opc?: OpcoesAsaas, pendentes = true): Promise<void> {
  await chamar("POST", `/subscriptions/${encodeURIComponent(id)}`, { value: valor, updatePendingPayments: pendentes }, opc);
}

async function apagar(caminho: string, opc?: OpcoesAsaas): Promise<void> {
  const { url, chave, f } = config(opc);
  const resp = await f(`${url}${caminho}`, {
    method: "DELETE",
    signal: AbortSignal.timeout(PRAZO_MS),
    headers: { access_token: chave, "User-Agent": "treinador-treinados" },
  });
  // 404 = já não existe no Asaas: o resultado desejado.
  if (!resp.ok && resp.status !== 404) throw new ErroAsaas(resp.status, "", "");
}

export async function cancelarAssinaturaAsaas(id: string, opc?: OpcoesAsaas): Promise<void> {
  await apagar(`/subscriptions/${encodeURIComponent(id)}`, opc);
}

/** Cancela uma cobrança avulsa (ex.: a taxa de troca de um ciclo que já fechou). */
export async function cancelarCobrancaAsaas(id: string, opc?: OpcoesAsaas): Promise<void> {
  await apagar(`/payments/${encodeURIComponent(id)}`, opc);
}

/**
 * Estorno de uma cobrança paga (arrependimento em 7 dias): POST /payments/{id}/refund. Sem `valor`, total;
 * com `valor`, parcial (diferença de preço ao desistir da troca). O Asaas devolve pelo mesmo meio (Pix ou
 * cartão) e avisa depois pelo webhook (PAYMENT_REFUNDED ou PAYMENT_PARTIALLY_REFUNDED).
 */
export async function estornarCobrancaAsaas(id: string, opc?: OpcoesAsaas, valor?: number): Promise<void> {
  const corpo = valor === undefined ? { description: "Arrependimento (CDC art. 49)" } : { value: valor, description: "Arrependimento da troca de plano (CDC art. 49)" };
  await chamar("POST", `/payments/${encodeURIComponent(id)}/refund`, corpo, opc);
}

export async function criarCobrancaAvulsa(
  d: { customer: string; valor: number; vencimento: string; descricao: string; externalReference: string },
  opc?: OpcoesAsaas,
): Promise<{ id: string; invoiceUrl: string }> {
  const r = await chamar<{ id: string; invoiceUrl: string }>(
    "POST",
    "/payments",
    {
      customer: d.customer,
      billingType: "UNDEFINED",
      value: d.valor,
      dueDate: d.vencimento,
      description: d.descricao,
      externalReference: d.externalReference,
    },
    opc,
  );
  return { id: r.id, invoiceUrl: r.invoiceUrl };
}

/** Primeira cobrança da assinatura com o status pedido (PENDING por padrão; OVERDUE = mensalidade atrasada). */
export async function cobrancaPendenteDaAssinatura(
  id: string,
  opc?: OpcoesAsaas,
  status: "PENDING" | "OVERDUE" = "PENDING",
): Promise<{ id: string; invoiceUrl: string } | null> {
  const r = await chamar<{ data?: { id: string; invoiceUrl: string }[] }>(
    "GET",
    `/subscriptions/${encodeURIComponent(id)}/payments?status=${status}`,
    undefined,
    opc,
  );
  const p = r.data?.[0];
  return p ? { id: p.id, invoiceUrl: p.invoiceUrl } : null;
}

/** Fatura em aberto da assinatura, com o meio de pagamento (para as tentativas D-3, D-1 e D0). */
export type FaturaAberta = {
  id: string;
  invoiceUrl: string;
  dueDate: string;
  value: number;
  /** CREDIT_CARD, PIX, BOLETO ou UNDEFINED (o cliente ainda não escolheu). */
  billingType: string;
  /** Cartão já guardado pelo Asaas (pagou antes com cartão), se vier na resposta. */
  creditCardToken: string | null;
};

/** A fatura em aberto (PENDING; senão OVERDUE) da assinatura, ou null. */
export async function faturaAbertaDaAssinatura(id: string, opc?: OpcoesAsaas): Promise<FaturaAberta | null> {
  for (const status of ["PENDING", "OVERDUE"] as const) {
    const r = await chamar<{
      data?: { id: string; invoiceUrl: string; dueDate: string; value: number; billingType?: string; creditCard?: { creditCardToken?: string } | null }[];
    }>("GET", `/subscriptions/${encodeURIComponent(id)}/payments?status=${status}`, undefined, opc);
    const p = r.data?.[0];
    if (p) {
      return {
        id: p.id, invoiceUrl: p.invoiceUrl, dueDate: p.dueDate, value: Number(p.value),
        billingType: p.billingType ?? "UNDEFINED", creditCardToken: p.creditCard?.creditCardToken ?? null,
      };
    }
  }
  return null;
}

/**
 * Nova tentativa no cartão guardado: POST /payments/{id}/payWithCreditCard com o token do cartão.
 * Melhor esforço (não conferido no sandbox desta máquina): uma recusa sobe como ErroAsaas.
 */
export async function cobrarCartaoComToken(paymentId: string, creditCardToken: string, opc?: OpcoesAsaas): Promise<void> {
  await chamar("POST", `/payments/${encodeURIComponent(paymentId)}/payWithCreditCard`, { creditCardToken }, opc);
}
