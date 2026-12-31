import { executarExpurgo, segredoConfere } from "@/lib/conta/expurgo";
import { depsExpurgoReais } from "@/lib/conta/expurgo-servidor";

// Rotina diária de expurgo. Protegida por segredo (EXPURGO_SEGREDO), aceito no cabeçalho
// "x-expurgo-segredo" ou como "Authorization: Bearer <segredo>" (formato dos agendadores, como o
// Vercel). Sem o segredo configurado, a rota fica desligada (503). Usa a service_role.
// GET também roda, porque agendadores costumam chamar com GET.
async function rodar(request: Request): Promise<Response> {
  const esperado = process.env.EXPURGO_SEGREDO;
  if (!esperado) return Response.json({ erro: "Expurgo desligado: EXPURGO_SEGREDO não configurado." }, { status: 503 });
  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
  const recebido = request.headers.get("x-expurgo-segredo") ?? bearer;
  if (!segredoConfere(recebido, esperado)) return Response.json({ erro: "Não autorizado." }, { status: 401 });

  const resumo = await executarExpurgo(depsExpurgoReais());
  return Response.json(resumo, { status: resumo.falhas > 0 ? 500 : 200 });
}

export const GET = rodar;
export const POST = rodar;
