import type { NextRequest } from "next/server";
import { gerarCsv, linhasCsvAlunos, nomeArquivoCsv, type LinhaAlunoCsv } from "@/lib/admin/csv";
import { lerFiltrosAlunos } from "@/lib/admin/filtros";
import { dataSP } from "@/lib/admin/rotulos";
import { exigirAdmin } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";

// Planilha da lista de alunos, com os mesmos filtros da tela. Só admin (exigirAdmin e o banco);
// admin_exportar_alunos registra quem exportou. Alunos não têm CPF.
export async function GET(request: NextRequest) {
  await exigirAdmin();
  const filtros = lerFiltrosAlunos(Object.fromEntries(request.nextUrl.searchParams));
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("admin_exportar_alunos", {
    p_busca: filtros.q || null, p_personal: filtros.personal || null, p_situacao: filtros.situacao || null,
  });
  if (error) {
    return new Response("Não foi possível gerar a planilha. Tente de novo.", {
      status: 500, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  const { cabecalho, linhas } = linhasCsvAlunos((data ?? []) as LinhaAlunoCsv[]);
  return new Response(gerarCsv(cabecalho, linhas), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${nomeArquivoCsv("alunos", dataSP(new Date().toISOString()))}"`,
      "Cache-Control": "no-store",
    },
  });
}
