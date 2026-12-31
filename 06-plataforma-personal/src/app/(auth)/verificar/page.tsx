import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { ferramentasDevLigadas } from "@/lib/dev-ferramentas";
import { lerCaixaTeste } from "@/lib/segundo-fator/caixa-teste";
import { mascararEmail } from "@/lib/segundo-fator/regras";
import { criarClienteServidor } from "@/lib/supabase/server";
import { destinoSeguro } from "@/lib/validacao/cadastro";
import FormularioVerificar from "./formulario";

export const metadata = { title: "Verificação em duas etapas | Treinador e Treinados" };

type Busca = { volta?: string };

async function Conteudo({ searchParams }: { searchParams: Promise<Busca> }) {
  await connection();
  const { volta } = await searchParams;
  const destino = destinoSeguro(volta);
  const supabase = await criarClienteServidor();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/entrar");
  const { data: pendente, error } = await supabase.rpc("verificacao_pendente");
  if (!error && pendente === false) redirect(destino);

  // Caixa de teste: só com DEV_FERRAMENTAS=1 e fora de produção.
  const caixa = ferramentasDevLigadas() ? await lerCaixaTeste(data.user.id) : null;
  return (
    <>
      <p>
        Enviamos um código de 6 dígitos para <strong className="break-all">{mascararEmail(data.user.email ?? "")}</strong>.
        Digite o código abaixo para continuar. Ele vale por 10 minutos.
      </p>
      {ferramentasDevLigadas() && (
        <aside data-testid="caixa-teste" aria-label="Caixa de teste" className="rounded-lg border border-dashed border-amber-500 bg-amber-50 p-3 text-sm">
          <p className="font-medium">Caixa de teste (só no desenvolvimento)</p>
          {caixa
            ? <p>Último código enviado: <span data-testid="codigo-teste" className="font-mono text-base font-bold tracking-widest">{caixa.codigo}</span></p>
            : <p>Nenhum código enviado ainda. Use &quot;Enviar novo código&quot;.</p>}
        </aside>
      )}
      <FormularioVerificar volta={destino} />
    </>
  );
}

export default function PaginaVerificar(props: { searchParams: Promise<Busca> }) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 space-y-6 px-6 py-12">
      <h1 className="text-3xl font-bold">Verificação em duas etapas</h1>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
