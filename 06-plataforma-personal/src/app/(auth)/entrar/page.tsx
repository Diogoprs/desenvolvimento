import Link from "next/link";
import { Suspense } from "react";
import { destinoSeguro } from "@/lib/validacao/cadastro";
import { ANOS_GUARDA, MSG_CONTA_ENCERRADA } from "@/lib/conta/encerrar";
import BotaoGoogle from "@/components/BotaoGoogle";
import FormularioEntrar from "./formulario";

export const metadata = { title: "Entrar | Treinador e Treinados" };

async function Conteudo({ searchParams }: { searchParams: Promise<{ volta?: string; erro?: string; conta?: string }> }) {
  const { volta, erro, conta } = await searchParams;
  return (
    <>
      {erro === "link_invalido" && (
        <p role="alert" className="text-sm text-red-700">
          Link inválido ou expirado. Entre com seu e-mail e senha ou peça um novo link.
        </p>
      )}
      {erro === "link_outro_navegador" && (
        <p role="alert" className="text-sm text-red-700">
          Não foi possível abrir o link. Abra o link no mesmo navegador em que pediu, ou peça um novo link.
        </p>
      )}
      {conta === "encerrada" && (
        <p role="status" data-testid="aviso-conta-encerrada" className="rounded-lg bg-zinc-100 p-3 text-sm">
          {MSG_CONTA_ENCERRADA} Os dados ficam guardados por {ANOS_GUARDA} anos e depois são apagados.
        </p>
      )}
      {erro === "google_cancelado" && (
        <p role="alert" className="text-sm text-red-700">
          O login com o Google foi cancelado ou não pôde ser concluído. Tente de novo ou entre com e-mail e senha.
        </p>
      )}
      <FormularioEntrar volta={destinoSeguro(volta)} />
      <p className="text-center text-sm text-zinc-600">ou</p>
      <BotaoGoogle rotulo="Entrar com Google" volta={destinoSeguro(volta)} />
    </>
  );
}

export default function Entrar(props: { searchParams: Promise<{ volta?: string; erro?: string; conta?: string }> }) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 space-y-6 px-6 py-12">
      <h1 className="text-3xl font-bold">Entrar</h1>
      <Suspense fallback={null}>
        <Conteudo searchParams={props.searchParams} />
      </Suspense>
      <p className="text-sm">
        <Link href="/esqueci-senha" className="underline">Esqueci minha senha</Link>
      </p>
      <p className="text-sm">
        Ainda não tem conta? <Link href="/cadastro" className="underline">Criar conta</Link>
      </p>
    </main>
  );
}
