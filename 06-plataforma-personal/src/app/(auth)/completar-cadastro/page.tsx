import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { criarClienteServidor } from "@/lib/supabase/server";
import { mensagemDeErro } from "@/lib/erros";
import FormularioCompletar from "./formulario";

export const metadata = { title: "Completar cadastro | Treinador e Treinados" };

async function Conteudo({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { erro } = await searchParams;
  await connection();
  const supabase = await criarClienteServidor();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/entrar?volta=%2Fcompletar-cadastro");
  const { data: conta } = await supabase.from("contas").select("id").eq("id", data.user.id).maybeSingle();
  if (conta) redirect("/painel");
  // Cadastro com senha guarda "nome"; o Google manda "full_name" (ou "name").
  const meta = data.user.user_metadata ?? {};
  const nome = [meta.nome, meta.full_name, meta.name].find((v): v is string => typeof v === "string" && v.trim() !== "") ?? "";
  return <FormularioCompletar nome={nome} erro={erro ? mensagemDeErro(erro) : undefined} />;
}

export default function CompletarCadastro(props: { searchParams: Promise<{ erro?: string }> }) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 space-y-6 px-6 py-12">
      <h1 className="text-3xl font-bold">Complete seu cadastro</h1>
      <p>Falta pouco: confirme seu nome e informe o CPF para criar sua conta.</p>
      <Suspense fallback={null}>
        <Conteudo searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
