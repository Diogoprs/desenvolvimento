import Link from "next/link";
import { Suspense } from "react";
import { cobrancaPendenteDaAssinatura } from "@/lib/asaas/cliente";
import { exigirConta } from "@/lib/auth";
import { carregarDadosPainel } from "@/lib/painel/dados";
import { emPeriodoExperiencia, emRegularizacao, fimRegularizar, planoEfetivo, somarUmMes, ultimoDiaExperiencia } from "@/lib/planos/ciclo";
import { dataEmSP } from "@/lib/planos/situacao";
import { brl, decidirTroca, textoPreviaTroca } from "@/lib/planos/troca";
import { fimDoArrependimento, podeArrepender } from "@/lib/asaas/arrependimento";
import { criarClienteServidor } from "@/lib/supabase/server";
import PainelPlano, { type Arrependimento, type Devolucao, type LinhaPlano, type SituacaoAssinatura } from "./painel-plano";

export const metadata = { title: "Meu plano | Treinador e Treinados" };

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const dma = (iso: string) => `${dm(iso)}/${iso.slice(0, 4)}`;

async function Conteudo() {
  const { id } = await exigirConta();
  const supabase = await criarClienteServidor();
  const hoje = dataEmSP();

  // Primeiro o painel: ele grava a troca de plano já paga que venceu, antes das leituras abaixo.
  const { renovacao } = await carregarDadosPainel();
  const [{ data: planos }, { data: ass }, { data: conta }, { data: aberta }, { data: estornos }] = await Promise.all([
    supabase.from("planos").select("id, nome, limite, preco, ordem").eq("ativo", true).order("ordem"),
    supabase
      .from("assinaturas")
      .select(
        "plano_id, preco_contratado, valido_ate, plano_proximo, plano_proximo_desde, asaas_subscription_id, fatura_pendente_url, arrependimento_desde, troca_arrependimento_desde, troca_plano_anterior, troca_preco_anterior, troca_cobranca",
      )
      .eq("personal_id", id)
      .maybeSingle(),
    supabase.from("contas").select("criado_em").eq("id", id).single(),
    supabase
      .from("cobrancas")
      .select("plano_id, valor, fatura_url")
      .eq("personal_id", id)
      .eq("tipo", "renovacao")
      .in("status", ["PENDENTE", "VENCIDA"])
      .maybeSingle(),
    // Devoluções (arrependimento) dos últimos 90 dias, inclusive a diferença devolvida ao desistir da troca
    // (estorno parcial: a cobrança segue PAGA).
    supabase
      .from("cobrancas")
      .select("id, valor, status, estorno_em, valor_estornado, estorno_parcial_pendente")
      .eq("personal_id", id)
      .or("status.in.(ESTORNADA,ESTORNO_FALHOU),valor_estornado.gt.0,estorno_parcial_pendente.not.is.null")
      .gte("estorno_em", new Date(Date.parse(hoje) - 90 * 86_400_000).toISOString())
      .order("estorno_em", { ascending: false }),
  ]);

  const lista = (planos ?? []).map((p) => ({ id: p.id as string, nome: p.nome as string, limite: p.limite as number, preco: Number(p.preco) }));
  const nomeDe = (pid: string) => lista.find((p) => p.id === pid)?.nome ?? pid;
  const limiteGratis = lista.find((p) => p.id === "gratis")?.limite ?? 10;

  const cadastro = conta?.criado_em ? dataEmSP(conta.criado_em) : hoje;
  const experiencia = emPeriodoExperiencia(cadastro, hoje);
  const resumo = ass ? { plano_id: ass.plano_id as string, valido_ate: (ass.valido_ate as string | null) ?? null } : null;
  const efetivo = planoEfetivo(resumo, cadastro, hoje);
  const vigente = !!resumo?.valido_ate && resumo.valido_ate >= hoje;
  // Vencido sem pagamento: 3 dias para regularizar, com o plano ainda valendo; depois, vencido.
  const regularizar = !experiencia && emRegularizacao(resumo?.valido_ate, hoje) ? fimRegularizar(resumo!.valido_ate!) : null;
  const vencido = !!resumo?.valido_ate && resumo.valido_ate < hoje && !experiencia && !regularizar;
  const experienciaAcabou = !experiencia && !resumo?.valido_ate;
  // Renovação automática = assinatura recorrente no Asaas. Sem ela (renovação manual), o plano pago e
  // vigente também é "ativa": dá para trocar de plano e renovar um mês de cada vez.
  const renovacaoAutomatica = !!ass?.asaas_subscription_id;
  // Nos 3 dias para regularizar o plano ainda vale. Na manual, não é "livre": sem a lista de
  // Assinar de qualquer plano (renovar um plano menor seria uma descida sem taxa e na hora); só se renova o
  // plano da renovação (bloco Renovação). Na automática segue "pendente" (pagar a fatura em aberto). Trocar
  // não aparece nesses dias: primeiro regulariza.
  const emVigor = vigente || !!regularizar;
  const situacao: SituacaoAssinatura = renovacaoAutomatica ? (vigente ? "ativa" : "pendente") : emVigor ? "ativa" : "livre";
  const cobrancaAberta =
    !renovacaoAutomatica && aberta?.fatura_url
      ? { planoNome: nomeDe(aberta.plano_id as string), valor: Number(aberta.valor), fatura: aberta.fatura_url as string }
      : null;
  // Assinar no mês livre: a primeira cobrança vence no dia em que o mês livre acaba.
  const primeiraCobranca = experiencia && !vigente ? dm(somarUmMes(cadastro)) : null;
  const precoAtual = ass ? Number(ass.preco_contratado) : 0;
  const planoProximo = (ass?.plano_proximo as string | null) ?? null;
  // Próximo mês já pago em outro plano (renovação manual antecipada), ou descida paga agendada para o
  // próximo ciclo (taxa de R$ 10; plano_proximo_desde depois do valido_ate): vale a partir desta data.
  const proximoDesde = (ass?.plano_proximo_desde as string | null) ?? null;
  const mesPago = !!proximoDesde && !!resumo?.valido_ate && proximoDesde <= resumo.valido_ate;

  // Fatura que o personal ainda precisa pagar: a guardada ao assinar; senão pergunta ao Asaas.
  // Uma falha do Asaas não derruba a tela: só fica sem o link.
  let faturaPendente: string | null = null;
  if (situacao === "pendente") {
    faturaPendente = (ass?.fatura_pendente_url as string | null) ?? null;
    if (!faturaPendente) {
      try {
        const sub = ass!.asaas_subscription_id as string;
        // Sem fatura em aberto, procura a mensalidade atrasada (OVERDUE).
        faturaPendente =
          (await cobrancaPendenteDaAssinatura(sub))?.invoiceUrl ??
          (await cobrancaPendenteDaAssinatura(sub, undefined, "OVERDUE"))?.invoiceUrl ??
          null;
      } catch {
        faturaPendente = null;
      }
    }
  }

  // Arrependimento em 7 dias (CDC art. 49): o valor pago no prazo é o que será devolvido.
  const desde = (ass?.arrependimento_desde as string | null) ?? null;
  // Com o prazo da contratação aberto, desfaz tudo; senão, com o prazo de uma troca paga, desfaz só a troca.
  const trocaDesde = (ass?.troca_arrependimento_desde as string | null) ?? null;
  let arrependimento: Arrependimento | null = null;
  if (podeArrepender(desde, hoje)) {
    const { data: pagas } = await supabase
      .from("cobrancas")
      .select("valor")
      .eq("personal_id", id)
      .in("status", ["PAGA", "PAGA_FORA_DO_CICLO"])
      .gte("pago_em", desde as string);
    const centavos = (pagas ?? []).reduce((t, c) => t + Math.round(Number(c.valor) * 100), 0);
    arrependimento = { tipo: "contratacao", ate: dm(fimDoArrependimento(desde as string)), valorPago: centavos / 100 };
  } else if (podeArrepender(trocaDesde, hoje) && ass?.troca_plano_anterior && ass.troca_preco_anterior != null && ass.troca_cobranca) {
    const { data: taxa } = await supabase
      .from("cobrancas")
      .select("valor")
      .eq("personal_id", id)
      .eq("id", ass.troca_cobranca as string)
      .in("status", ["PAGA", "PAGA_FORA_DO_CICLO"])
      .maybeSingle();
    arrependimento = {
      tipo: "troca",
      ate: dm(fimDoArrependimento(trocaDesde as string)),
      valorPago: taxa ? Number(taxa.valor) : 0,
      // Descida paga: desistir devolve a taxa e desfaz a descida, se ela ainda não começou.
      // Com o mês no plano menor já pago (desde <= valido_ate), a descida não é mais desfeita (só a taxa volta).
      planoDescida: planoProximo && proximoDesde && resumo?.valido_ate && proximoDesde > resumo.valido_ate ? nomeDe(planoProximo) : null,
      planoAtual: nomeDe(ass.plano_id as string),
      precoAtual,
    };
  }
  const devolucoes: Devolucao[] = (estornos ?? []).map((c) => {
    const total = c.status === "ESTORNADA" || c.status === "ESTORNO_FALHOU";
    return {
      id: c.id as string,
      valor: total ? Number(c.valor) : Number(c.estorno_parcial_pendente ?? c.valor_estornado),
      feita: total ? c.status === "ESTORNADA" : c.estorno_parcial_pendente == null,
      parcial: !total,
      data: dm(dataEmSP(c.estorno_em as string)),
    };
  });

  const linhas: LinhaPlano[] = lista.map((p) => {
    const pago = p.id !== "gratis";
    let previa = "";
    let disponivel = pago && situacao === "livre";
    if (situacao === "ativa" && pago && resumo?.valido_ate && !mesPago && !regularizar) {
      if (p.id === resumo.plano_id) {
        disponivel = !!planoProximo; // fica no plano atual, desfazendo a descida agendada
        previa = `A descida agendada é desfeita, sem taxa: você segue no ${p.nome} por ${brl(precoAtual)} por mês. A taxa de descida já paga não é devolvida.`;
      } else if (p.id === planoProximo) {
        disponivel = false; // esta descida já está agendada
      } else {
        disponivel = true;
        const d = decidirTroca({ precoAtual, precoNovo: p.preco });
        previa = textoPreviaTroca(d, p.preco, resumo.valido_ate, p.limite);
      }
    }
    return { ...p, atual: p.id === efetivo, disponivel, previa };
  });

  return (
    <div className="space-y-6">
      <section className="space-y-1 rounded-xl border border-zinc-300 p-4" aria-label="Plano em vigor">
        <h2 className="text-xl font-semibold">Seu plano: {nomeDe(efetivo)}</h2>
        {vigente && resumo?.valido_ate && <p>Válido até {dma(resumo.valido_ate)}.</p>}
        {experiencia && (
          <p>Período de experiência até {dm(ultimoDiaExperiencia(cadastro))}. Nele você tem os limites do {nomeDe("plano3")}.</p>
        )}
        {planoProximo && !proximoDesde && <p>Na próxima renovação você passa para o {nomeDe(planoProximo)}.</p>}
        {planoProximo && proximoDesde && !mesPago && (
          <p data-testid="descida-agendada">
            Descida paga: a partir de {dm(proximoDesde)} você passa para o {nomeDe(planoProximo)}. Até lá, segue no plano atual.
          </p>
        )}
        {planoProximo && proximoDesde && mesPago && (
          <p>
            O próximo mês já está pago: a partir de {dm(proximoDesde)} você passa para o {nomeDe(planoProximo)}. Até lá, troca de plano
            não está disponível.
          </p>
        )}
        {vigente && !renovacaoAutomatica && <p>Renovação manual: renove antes do vencimento para não perder os limites do plano.</p>}
      </section>

      {regularizar && resumo?.valido_ate && (
        <div role="status" data-testid="aviso-regularizar-plano" className="rounded-xl border border-amber-700 bg-amber-50 p-4 font-medium">
          Seu plano venceu em {dm(resumo.valido_ate)}. Você tem até {dm(regularizar)} para regularizar: até lá ele continua valendo.
          Depois, os itens acima de {limiteGratis} ficam bloqueados até o pagamento.
        </div>
      )}
      {vencido && (
        <div role="status" className="rounded-xl border border-amber-700 bg-amber-50 p-4 font-medium">
          Seu plano venceu. Os itens acima de {limiteGratis} estão bloqueados até o pagamento.
        </div>
      )}
      {experienciaAcabou && (
        <div role="status" className="rounded-xl border border-amber-700 bg-amber-50 p-4 font-medium">
          Seu período de experiência acabou. Os itens acima de {limiteGratis} estão bloqueados até você assinar.
        </div>
      )}

      <PainelPlano
        linhas={linhas}
        situacao={situacao}
        faturaPendente={faturaPendente}
        primeiraCobranca={primeiraCobranca}
        renovacaoAutomatica={renovacaoAutomatica}
        regularizarAte={regularizar ? dm(regularizar) : null}
        renovacao={situacao === "pendente" ? null : renovacao}
        cobrancaAberta={cobrancaAberta}
        validoAte={vigente && resumo?.valido_ate ? dm(resumo.valido_ate) : null}
        arrependimento={arrependimento}
        devolucoes={devolucoes}
        descidaPaga={planoProximo && proximoDesde && !mesPago ? nomeDe(planoProximo) : null}
        mesPagoNoPlano={planoProximo && proximoDesde && mesPago ? { plano: nomeDe(planoProximo), desde: dm(proximoDesde) } : null}
      />
    </div>
  );
}

export default function PaginaPlano() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <div>
        <Link href="/painel" className="text-sm underline">Voltar ao painel</Link>
        <h1 className="mt-2 text-3xl font-bold">Meu plano</h1>
        <p className="mt-1 text-zinc-600">Os limites de cada plano e o que você paga por mês.</p>
      </div>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo />
      </Suspense>
    </main>
  );
}
