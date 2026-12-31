import Link from "next/link";
import { Suspense } from "react";
import { Erro } from "@/components/ui";
import { exigirAdmin } from "@/lib/auth";
import { rolarPlanosAgendados } from "@/lib/planos/rolar";
import { empresaIncompleta } from "@/lib/legal/empresa-formato";
import { mensagemDeErro } from "@/lib/erros";
import { brl } from "@/lib/planos/troca";
import { criarClienteServidor } from "@/lib/supabase/server";

export const metadata = { title: "Início | Administração" };

type Resumo = {
  personais: Record<"total" | "ativos" | "em_analise" | "desativados" | "encerrados" | "novos_mes", number>;
  alunos: Record<"total" | "ativos" | "novos_mes", number>;
  planos: { mes_gratis: number; vencidas: number; por_plano: { id: string; nome: string; quantidade: number }[] };
  financeiro: Record<"recebido_mes" | "a_receber" | "a_receber_qtd" | "vencidas_valor" | "vencidas_qtd", number>;
  pendencias: Record<"aprovacoes" | "cref" | "lgpd" | "lgpd_atrasados", number>;
};

type Cartao = { rotulo: string; valor: string | number; detalhe?: string; href?: string; id: string; destaque?: boolean };

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

function Grupo({ id, titulo, cartoes }: { id: string; titulo: string; cartoes: Cartao[] }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="text-xl font-semibold">{titulo}</h2>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {cartoes.map((c) => {
          const corpo = (
            <>
              <span className="text-sm text-zinc-600">{c.rotulo}</span>
              <span data-testid={c.id} className="text-2xl font-bold tabular-nums sm:text-3xl">{c.valor}</span>
              {c.detalhe && <span className="text-sm text-zinc-600">{c.detalhe}</span>}
            </>
          );
          const base = `flex h-full min-h-11 flex-col gap-1 rounded-xl border p-4 ${c.destaque ? "border-amber-400 bg-amber-50" : "border-zinc-300"}`;
          return (
            <li key={c.id}>
              {c.href ? (
                <Link
                  href={c.href}
                  className={`${base} hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900`}
                >
                  {corpo}
                </Link>
              ) : <div className={base}>{corpo}</div>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

async function Conteudo() {
  await exigirAdmin();
  await rolarPlanosAgendados(); // troca de plano já paga que venceu (0045), antes de listar
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("admin_resumo");
  if (error || !data) return <Erro texto={mensagemDeErro(error)} />;
  const r = data as Resumo;
  const p = r.personais;
  const fin = r.financeiro;
  return (
    <>
      <Grupo id="resumo-pendencias" titulo="Pendências" cartoes={[
        { id: "num-aprovacoes", rotulo: "Aprovações", valor: r.pendencias.aprovacoes, href: "/admin/aprovacoes", destaque: r.pendencias.aprovacoes > 0 },
        { id: "num-cref", rotulo: "CREF para conferir", valor: r.pendencias.cref, href: "/admin/cref", destaque: r.pendencias.cref > 0 },
        {
          id: "num-lgpd", rotulo: "Pedidos LGPD", valor: r.pendencias.lgpd, href: "/admin/pedidos", destaque: r.pendencias.lgpd > 0,
          detalhe: r.pendencias.lgpd_atrasados > 0
            ? `${plural(r.pendencias.lgpd_atrasados, "fora do prazo", "fora do prazo")} de 15 dias`
            : "em aberto · prazo de 15 dias",
        },
      ]} />
      <Grupo id="resumo-personais" titulo="Personais" cartoes={[
        { id: "num-personais", rotulo: "Total", valor: p.total, href: "/admin/personais" },
        { id: "num-ativos", rotulo: "Ativos", valor: p.ativos, href: "/admin/personais?situacao=ativo" },
        { id: "num-em-analise", rotulo: "Em análise", valor: p.em_analise, href: "/admin/personais?situacao=em_analise" },
        { id: "num-desativados", rotulo: "Desativados", valor: p.desativados, href: "/admin/personais?situacao=desativado" },
        // "Encerrado" chega com a Task 16f (conta excluída/encerrada); até lá é sempre 0.
        { id: "num-encerrados", rotulo: "Encerrados", valor: p.encerrados },
        { id: "num-novos-personais", rotulo: "Novos no mês", valor: p.novos_mes },
      ]} />
      <Grupo id="resumo-alunos" titulo="Alunos" cartoes={[
        { id: "num-alunos", rotulo: "Total", valor: r.alunos.total, detalhe: `${r.alunos.ativos} ativos`, href: "/admin/alunos" },
        { id: "num-novos-alunos", rotulo: "Novos no mês", valor: r.alunos.novos_mes },
      ]} />
      <Grupo id="resumo-planos" titulo="Planos" cartoes={[
        { id: "num-mes-gratis", rotulo: "Mês grátis", valor: r.planos.mes_gratis, href: "/admin/personais?plano=mes_gratis" },
        ...r.planos.por_plano.map((x) => ({
          id: `num-plano-${x.id}`, rotulo: x.nome, valor: x.quantidade, href: `/admin/personais?plano=${encodeURIComponent(x.id)}`,
        })),
        { id: "num-vencidas", rotulo: "Assinaturas vencidas", valor: r.planos.vencidas, href: "/admin/assinaturas", destaque: r.planos.vencidas > 0 },
      ]} />
      <Grupo id="resumo-financeiro" titulo="Financeiro" cartoes={[
        { id: "num-recebido", rotulo: "Recebido no mês", valor: brl(Number(fin.recebido_mes)), href: "/admin/assinaturas" },
        { id: "num-a-receber", rotulo: "A receber neste mês (previsto)", valor: brl(Number(fin.a_receber)), detalhe: `${plural(fin.a_receber_qtd, "cobrança", "cobranças")} · mensalidades previstas e taxas de troca`, href: "/admin/assinaturas" },
        {
          id: "num-cobrancas-vencidas", rotulo: "Cobranças vencidas", valor: fin.vencidas_qtd,
          detalhe: brl(Number(fin.vencidas_valor)), href: "/admin/assinaturas", destaque: fin.vencidas_qtd > 0,
        },
      ]} />
    </>
  );
}

// Aviso enquanto faltar endereço ou e-mail do encarregado.
async function AvisoEmpresa() {
  await exigirAdmin();
  const supabase = await criarClienteServidor();
  const { data } = await supabase.from("empresa_config").select("endereco, email_encarregado").maybeSingle();
  const incompleta = !data || empresaIncompleta({
    razaoSocial: "", cnpj: "", desenvolvidoPor: "",
    endereco: (data.endereco as string) ?? "", emailEncarregado: (data.email_encarregado as string) ?? "",
  });
  if (!incompleta) return null;
  return (
    <div role="alert" data-testid="aviso-empresa" className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4 text-amber-950">
      <p className="font-semibold">Preencha os dados da empresa antes de lançar</p>
      <p className="mt-1 text-sm">
        O endereço e o e-mail do encarregado aparecem como &quot;[a preencher]&quot; nos Termos e na Política de Privacidade.{" "}
        <Link href="/admin/empresa" className="font-medium underline underline-offset-2">Preencher agora</Link>
      </p>
    </div>
  );
}

export default function PaginaAdminInicio() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-8 px-4 py-8 sm:px-6">
      <div className="space-y-1">
        <h1 className="text-3xl font-bold">Resumo</h1>
        <p className="text-zinc-600">Os números da plataforma agora. Toque num número para ver a lista.</p>
      </div>
      <Suspense fallback={null}>
        <AvisoEmpresa />
      </Suspense>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo />
      </Suspense>
    </main>
  );
}
