import Link from "next/link";
import FormularioCadastro from "./formulario";

export const metadata = { title: "Criar conta | Treinador e Treinados" };

export default function Cadastro() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 space-y-6 px-6 py-12">
      <h1 className="text-3xl font-bold">Criar conta de personal</h1>
      <FormularioCadastro />
      <p className="text-sm">
        Já tem conta? <Link href="/entrar" className="underline">Entrar</Link>
      </p>
    </main>
  );
}
