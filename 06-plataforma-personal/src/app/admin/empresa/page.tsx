import { Suspense } from "react";
import { Dica, Erro } from "@/components/ui";
import { exigirAdmin } from "@/lib/auth";
import type { Empresa } from "@/lib/legal/empresa-formato";
import { criarClienteServidor } from "@/lib/supabase/server";
import FormEmpresa from "./formulario";

export const metadata = { title: "Dados da empresa | Administração" };

async function Conteudo() {
  await exigirAdmin();
  const supabase = await criarClienteServidor();
  // Leitura direta (sem o cache das páginas): o admin vê sempre o que está gravado.
  const { data, error } = await supabase
    .from("empresa_config").select("razao_social, cnpj, endereco, email_encarregado, desenvolvido_por").maybeSingle();
  if (error || !data) return <Erro texto="Não conseguimos carregar os dados da empresa. Recarregue a página." />;
  const empresa: Empresa = {
    razaoSocial: data.razao_social as string,
    cnpj: data.cnpj as string,
    endereco: (data.endereco as string) ?? "",
    emailEncarregado: (data.email_encarregado as string) ?? "",
    desenvolvidoPor: (data.desenvolvido_por as string) ?? "",
  };
  return <FormEmpresa empresa={empresa} />;
}

export default function PaginaAdminEmpresa() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <div className="space-y-1">
        <h1 className="text-3xl font-bold">Dados da empresa</h1>
        <Dica>
          Aparecem nos Termos de Uso, na Política de Privacidade, nas outras páginas legais e no rodapé do site.
          Ao salvar, as páginas são atualizadas na hora.
        </Dica>
      </div>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo />
      </Suspense>
    </main>
  );
}
