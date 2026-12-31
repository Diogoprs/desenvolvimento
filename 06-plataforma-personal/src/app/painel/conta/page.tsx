import { Suspense } from "react";
import { exigirConta } from "@/lib/auth";
import { carregarEmpresa, mostrar } from "@/lib/legal/empresa";
import { ferramentasDevLigadas } from "@/lib/dev-ferramentas";
import { lerCaixaTeste } from "@/lib/segundo-fator/caixa-teste";
import { contaTemSenha } from "@/lib/conta/reautenticar";
import { mascararEmail } from "@/lib/segundo-fator/regras";
import { criarClienteServidor } from "@/lib/supabase/server";
import { ocultarCpf } from "@/lib/validacao/cpf";
import FormulariosConta from "./formularios";
import MeusDados, { type PedidoEncarregado } from "./meus-dados";
import SegundoFator from "./segundo-fator";

export const metadata = { title: "Minha conta | Treinador e Treinados" };

const dma = (instante: string) => new Date(instante).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

async function Conteudo() {
  const { id, email } = await exigirConta();
  const supabase = await criarClienteServidor();
  const [{ data: conta }, { data: pedidos }, empresa, { data: fator }, { data: auth }] = await Promise.all([
    supabase.from("contas").select("nome, cpf").eq("id", id).single(),
    supabase
      .from("pedidos_lgpd")
      .select("id, texto, criado_em, prazo, situacao, resposta, respondido_em")
      .eq("conta_id", id)
      .order("criado_em", { ascending: false }),
    carregarEmpresa(),
    supabase.from("segundo_fator").select("ligado, ligado_em").eq("conta_id", id).maybeSingle(),
    supabase.auth.getUser(),
  ]);
  // Caixa de teste do desenvolvimento (DEV_FERRAMENTAS=1): o código para ligar a verificação.
  const caixa = ferramentasDevLigadas() && !fator?.ligado ? await lerCaixaTeste(id) : null;
  const lista: PedidoEncarregado[] = (pedidos ?? []).map((p) => ({
    id: p.id as string,
    texto: p.texto as string,
    criadoEm: dma(p.criado_em as string),
    prazo: dma(p.prazo as string),
    respondido: p.situacao === "respondido",
    respondidoEm: p.respondido_em ? dma(p.respondido_em as string) : null,
    resposta: (p.resposta as string | null) ?? null,
  }));
  return (
    <FormulariosConta
      nome={(conta?.nome as string | undefined) ?? ""}
      email={email ?? ""}
      cpfOculto={ocultarCpf((conta?.cpf as string | undefined) ?? "")}
      // Na dúvida (falha ao ler), mostra o campo da senha: o servidor decide de qualquer jeito.
      temSenha={auth.user ? contaTemSenha(auth.user) : true}
      depoisDaSenha={
        <SegundoFator
          ligado={!!fator?.ligado}
          ligadoEm={fator?.ligado && fator.ligado_em ? dma(fator.ligado_em as string) : null}
          emailMascarado={mascararEmail(email ?? "")}
          caixaTeste={caixa?.finalidade === "ligar" ? caixa.codigo : null}
        />
      }
      antesDeEncerrar={<MeusDados pedidos={lista} emailEncarregado={mostrar(empresa.emailEncarregado)} />}
    />
  );
}

export default function PaginaConta() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div>
        <h1 className="text-3xl font-bold">Minha conta</h1>
        <p className="mt-1 text-zinc-600">Seus dados de acesso, senha, verificação em duas etapas, seus direitos sobre os dados (LGPD) e o encerramento da conta.</p>
      </div>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo />
      </Suspense>
    </main>
  );
}
