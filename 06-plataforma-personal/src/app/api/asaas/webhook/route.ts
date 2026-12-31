import { timingSafeEqual } from "node:crypto";
import { depsReais } from "@/lib/asaas/deps-reais";
import { ErroEventoInvalido, responderEventoAsaas, type EventoAsaas } from "@/lib/asaas/webhook";

function tokenConfere(recebido: string | null): boolean {
  const esperado = process.env.ASAAS_WEBHOOK_TOKEN;
  if (!esperado || !recebido) return false;
  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request): Promise<Response> {
  if (!tokenConfere(request.headers.get("asaas-access-token"))) {
    return new Response("Não autorizado", { status: 401 });
  }
  // 500 só para falha passageira (o Asaas tenta de novo). Falha que nova tentativa não resolve vira
  // pendência para o admin e responde 200, para o Asaas não pausar a fila. Corpo que não é
  // JSON (com o token certo) entra no mesmo caminho.
  let evento: EventoAsaas;
  try {
    evento = (await request.json()) as EventoAsaas;
  } catch {
    evento = { id: "CORPO_INVALIDO", event: "CORPO_INVALIDO" };
    const deps = depsReais();
    const status = await responderEventoAsaas(evento, deps, async () => {
      throw new ErroEventoInvalido("CORPO_INVALIDO");
    });
    return new Response(status === 200 ? "Corpo inválido" : "Erro ao processar", { status });
  }
  const status = await responderEventoAsaas(evento, depsReais());
  return status === 200 ? new Response("ok", { status: 200 }) : new Response("Erro ao processar", { status: 500 });
}
