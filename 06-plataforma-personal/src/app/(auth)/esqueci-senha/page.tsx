import Link from "next/link";
import FormularioEsqueciSenha from "./formulario";

export const metadata = { title: "Esqueci minha senha | Treinador e Treinados" };

export default function EsqueciSenha() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 space-y-6 px-6 py-12">
      <h1 className="text-3xl font-bold">Esqueci minha senha</h1>
      <p className="text-zinc-700">Informe o e-mail da sua conta. Se ele estiver cadastrado, enviamos um link para criar uma nova senha.</p>
      <FormularioEsqueciSenha />
      <p className="text-sm">
        <Link href="/entrar" className="underline">Voltar para entrar</Link>
      </p>
    </main>
  );
}
