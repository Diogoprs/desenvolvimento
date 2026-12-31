import { Suspense } from "react";
import { exigirConta } from "@/lib/auth";
import FormularioRedefinir from "./formulario";

export const metadata = { title: "Criar nova senha | Treinador e Treinados" };

async function Conteudo() {
  await exigirConta(); // sem sessão (link vencido), volta para entrar
  return <FormularioRedefinir />;
}

export default function RedefinirSenha() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 space-y-6 px-6 py-12">
      <h1 className="text-3xl font-bold">Criar nova senha</h1>
      <Suspense fallback={null}>
        <Conteudo />
      </Suspense>
    </main>
  );
}
