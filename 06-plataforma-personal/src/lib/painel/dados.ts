import "server-only";
import { cache } from "react";
import { exigirConta } from "@/lib/auth";
import { rolarPlanosAgendados } from "@/lib/planos/rolar";
import { emRegularizacao, fimRegularizar } from "@/lib/planos/ciclo";
import { dataEmSP, situacaoDoPlano, textoFaixa, type SituacaoPlano } from "@/lib/planos/situacao";
import { criarClienteServidor } from "@/lib/supabase/server";

/** O que a janela de renovação mostra. */
export type DadosRenovacao = {
  /** Plano da próxima renovação (a descida agendada, se houver). */
  planoNome: string;
  /** Preço de 1 mês: o que o personal já tem (preco_proximo da descida, senão preco_contratado). */
  preco: number;
  /** Renovação automática ligada (assinatura recorrente no Asaas). */
  auto: boolean;
  vigente: boolean;
  validoAte: string;
  /** Último dos 3 dias para regularizar (AAAA-MM-DD), se o plano venceu e ainda está neles. */
  regularizarAte: string | null;
  /** Taxa de troca do ciclo em curso em aberto (renovação manual): bloqueia "Renovar" até pagar ou desistir. */
  trocaEmAberto: { planoNome: string; valor: number } | null;
};

export type DadosPainel = {
  id: string;
  slug: string | null;
  publicado: boolean;
  situacao: SituacaoPlano;
  textoFaixa: string;
  /** null para quem nunca teve plano pago (valido_ate nulo). */
  renovacao: DadosRenovacao | null;
};

/**
 * O que o layout do painel mostra em todas as telas: o link do personal e a situação do plano.
 * Mesma fonte da tela /painel/plano (assinaturas.valido_ate, contas.criado_em, tabela planos) e as
 * mesmas regras de ciclo. Com cache(): a barra do topo e a faixa pedem juntas e a consulta vai uma vez.
 */
export const carregarDadosPainel = cache(async (): Promise<DadosPainel> => {
  const { id } = await exigirConta();
  await rolarPlanosAgendados(id); // troca de plano já paga que venceu (0045) antes de ler
  const supabase = await criarClienteServidor();
  const [{ data: personal }, { data: conta }, { data: ass }, { data: planos }] = await Promise.all([
    supabase.from("personais").select("slug, publicado").eq("id", id).maybeSingle(),
    supabase.from("contas").select("criado_em").eq("id", id).maybeSingle(),
    supabase
      .from("assinaturas")
      .select("plano_id, valido_ate, plano_proximo, preco_proximo, preco_contratado, asaas_subscription_id")
      .eq("personal_id", id)
      .maybeSingle(),
    supabase.from("planos").select("id, nome, limite, preco"),
  ]);

  const hoje = dataEmSP();
  const cadastro = conta?.criado_em ? dataEmSP(conta.criado_em as string) : hoje;
  const resumo = ass ? { plano_id: ass.plano_id as string, valido_ate: (ass.valido_ate as string | null) ?? null } : null;
  const situacao = situacaoDoPlano(resumo, cadastro, hoje, { renovacaoAutomatica: !!ass?.asaas_subscription_id });
  const lista = (planos ?? []) as { id: string; nome: string; limite: number; preco: number | string }[];
  const nomeDe = (pid: string) => lista.find((p) => p.id === pid)?.nome ?? pid;
  const limiteGratis = lista.find((p) => p.id === "gratis")?.limite ?? 10;

  let renovacao: DadosRenovacao | null = null;
  if (ass?.valido_ate) {
    const auto = !!ass.asaas_subscription_id;
    const planoRen = (ass.plano_proximo as string | null) ?? (ass.plano_id as string);
    // O preço que o personal já tem.
    const preco = ass.preco_proximo !== null && ass.plano_proximo ? Number(ass.preco_proximo) : Number(ass.preco_contratado);
    const vigente = (ass.valido_ate as string) >= hoje;
    let trocaEmAberto: DadosRenovacao["trocaEmAberto"] = null;
    if (!auto && vigente) {
      const { data: troca } = await supabase
        .from("cobrancas")
        .select("plano_id, valor")
        .eq("personal_id", id)
        .eq("tipo", "troca")
        .eq("ciclo_valido_ate", ass.valido_ate as string)
        .in("status", ["PENDENTE", "VENCIDA"])
        .limit(1)
        .maybeSingle();
      if (troca) trocaEmAberto = { planoNome: nomeDe(troca.plano_id as string), valor: Number(troca.valor) };
    }
    renovacao = {
      planoNome: nomeDe(planoRen),
      preco,
      auto,
      vigente,
      validoAte: ass.valido_ate as string,
      regularizarAte: emRegularizacao(ass.valido_ate as string, hoje) ? fimRegularizar(ass.valido_ate as string) : null,
      trocaEmAberto,
    };
  }

  return {
    id,
    slug: (personal?.slug as string | null) ?? null,
    publicado: !!personal?.publicado,
    situacao,
    textoFaixa: textoFaixa(situacao, { nomeDe, limiteGratis }),
    renovacao,
  };
});

/** Endereço público do site, sem barra no fim. */
export function urlDoSite(): string {
  try {
    return new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "").origin;
  } catch {
    return "http://localhost:3000";
  }
}
