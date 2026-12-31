import { Suspense } from "react";
import { Dica, Erro } from "@/components/ui";
import { exigirAdmin } from "@/lib/auth";
import { mensagemDeErro } from "@/lib/erros";
import { criarClienteServidor } from "@/lib/supabase/server";
import FormPlanos, { type LinhaPlano } from "./form-planos";

export const metadata = { title: "Planos | Administração" };

async function Conteudo() {
  await exigirAdmin();
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.from("planos").select("id, nome, limite, preco, ativo").order("ordem");
  if (error) return <Erro texto={mensagemDeErro(error)} />;
  const planos: LinhaPlano[] = (data ?? []).map((p) => ({
    id: p.id as string, nome: p.nome as string, limite: p.limite as number, preco: Number(p.preco), ativo: p.ativo as boolean,
  }));
  return <FormPlanos planos={planos} />;
}

export default function PaginaAdminPlanos() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <div>
        <h1 className="text-3xl font-bold">Planos</h1>
        <Dica>
          Mudar o preço vale para novas assinaturas. Quem já assina continua pagando o valor contratado.
          Mudar o limite vale para todos na hora.
        </Dica>
      </div>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo />
      </Suspense>
    </main>
  );
}
