import { segredoConfere } from "@/lib/conta/expurgo";
import { executarCobrancaDiaria } from "@/lib/asaas/cobranca-diaria";
import { depsCobrancaDiariaReais } from "@/lib/asaas/cobranca-diaria-servidor";

// Rotina diária da cobrança da renovação: tentativas D-3, D-1 e D0 e o aviso dos 3 dias para
// regularizar. Protegida pelo mesmo segredo do expurgo (EXPURGO_SEGREDO), no cabeçalho
// "x-expurgo-segredo" ou como "Authorization: Bearer <segredo>". Sem o segredo, desligada (503).
async function rodar(request: Request): Promise<Response> {
  const esperado = process.env.EXPURGO_SEGREDO;
  if (!esperado) return Response.json({ erro: "Rotina desligada: EXPURGO_SEGREDO não configurado." }, { status: 503 });
  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
  const recebido = request.headers.get("x-expurgo-segredo") ?? bearer;
  if (!segredoConfere(recebido, esperado)) return Response.json({ erro: "Não autorizado." }, { status: 401 });

  try {
    const resumo = await executarCobrancaDiaria(depsCobrancaDiariaReais());
    return Response.json(resumo, { status: resumo.falhas > 0 ? 500 : 200 });
  } catch {
    return Response.json({ erro: "Falha ao listar as assinaturas." }, { status: 500 });
  }
}

export const GET = rodar;
export const POST = rodar;
