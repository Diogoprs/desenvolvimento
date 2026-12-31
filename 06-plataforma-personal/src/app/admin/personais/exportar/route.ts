import type { NextRequest } from "next/server";
import { gerarCsv, linhasCsvPersonais, nomeArquivoCsv, type LinhaPersonalCsv } from "@/lib/admin/csv";
import { lerFiltrosPersonais } from "@/lib/admin/filtros";
import { dataSP } from "@/lib/admin/rotulos";
import { exigirAdmin } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";

// Planilha da lista de personais, com os mesmos filtros da tela. Só admin (exigirAdmin e o banco);
// admin_exportar_personais registra quem exportou. CPF só mascarado.
export async function GET(request: NextRequest) {
  await exigirAdmin();
  const filtros = lerFiltrosPersonais(Object.fromEntries(request.nextUrl.searchParams));
  const supabase = await criarClienteServidor();
  const [{ data, error }, { data: planos }] = await Promise.all([
    supabase.rpc("admin_exportar_personais", {
      p_busca: filtros.q || null, p_situacao: filtros.situacao || null,
      p_plano: filtros.plano || null, p_cidade: filtros.cidade || null,
    }),
    supabase.from("planos").select("id, nome"),
  ]);
  if (error) {
    return new Response("Não foi possível gerar a planilha. Tente de novo.", {
      status: 500, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  const nomes = new Map((planos ?? []).map((p) => [p.id as string, p.nome as string]));
  const { cabecalho, linhas } = linhasCsvPersonais((data ?? []) as LinhaPersonalCsv[], (id) => nomes.get(id) ?? id);
  return new Response(gerarCsv(cabecalho, linhas), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${nomeArquivoCsv("personais", dataSP(new Date().toISOString()))}"`,
      "Cache-Control": "no-store",
    },
  });
}
