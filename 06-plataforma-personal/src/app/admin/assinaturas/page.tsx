import Link from "next/link";
import { Suspense } from "react";
import { Erro } from "@/components/ui";
import { rotuloTipoCobranca } from "@/lib/admin/rotulos";
import { ROTULO_PENDENCIA, type TipoPendencia } from "@/lib/asaas/pendencias";
import { exigirAdmin } from "@/lib/auth";
import { rolarPlanosAgendados } from "@/lib/planos/rolar";
import { mensagemDeErro } from "@/lib/erros";
import { ferramentasDevLigadas } from "@/lib/dev-ferramentas";
import { brl } from "@/lib/planos/troca";
import { criarClienteServidor } from "@/lib/supabase/server";
import ResolverPendencia from "./resolver-pendencia";
import Simular, { type AlvoSimulacao } from "./simular";

export const metadata = { title: "Assinaturas | Administração" };

type Ass = {
  personal_id: string; nome: string; plano_id: string; preco_contratado: number; valido_ate: string | null;
  plano_proximo: string | null; ativa: boolean;
};
type Cob = {
  id: string; personal_id: string; nome: string; tipo: string; plano_id: string; valor: number;
  vencimento: string; status: string; pago_em: string | null;
  /** Estorno parcial (desistência da troca, 0049): devolvido e pendente com o admin. */
  valor_estornado: number; estorno_parcial_pendente: number | null;
};

const STATUS: Record<string, string> = {
  PAGA: "Paga", PENDENTE: "Pendente", VENCIDA: "Vencida", CANCELADA: "Cancelada", PAGA_FORA_DO_CICLO: "Pago fora do ciclo",
  ESTORNADA: "Estornada", ESTORNO_FALHOU: "Estorno falhou",
};
/** Ação no Asaas que falhou (0054): a rotina diária refaz; o pagamento de conta apagada o admin devolve. */
type Pend = {
  id: number; tipo: TipoPendencia; asaas_id: string; personal_id: string | null; nome: string | null; valor: number | null;
  tentativas: number; ultimo_erro: string | null; criado_em: string;
};
type Busca = Promise<Record<string, string | string[] | undefined>>;

// Mensalidade em aberto de quem já cancelou a cobrança automática: sobra de antes da correção da 16i.
// A taxa de troca PENDENTE continua valendo depois do cancelamento, então não entra aqui.
const ehAntiga = (x: Cob, ativos: Set<string>) =>
  x.tipo === "assinatura" && (x.status === "PENDENTE" || x.status === "VENCIDA") && !ativos.has(x.personal_id);

const dma = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

async function Conteudo({ busca }: { busca: Busca }) {
  await exigirAdmin();
  await rolarPlanosAgendados(); // troca de plano já paga que venceu (0045), antes de listar
  const verTodas = (await busca).cobrancas === "todas";
  const supabase = await criarClienteServidor();
  const [a, c, p, pe] = await Promise.all([
    supabase.rpc("admin_assinaturas"),
    supabase.rpc("admin_cobrancas"),
    supabase.from("planos").select("id, nome"),
    supabase.rpc("admin_pendencias_asaas"),
  ]);
  if (a.error || c.error || pe.error) return <Erro texto={mensagemDeErro(a.error ?? c.error ?? pe.error)} />;
  const pendencias = ((pe.data ?? []) as Pend[]).map((x) => ({ ...x, valor: x.valor == null ? null : Number(x.valor) }));
  const nomes = new Map((p.data ?? []).map((x) => [x.id as string, x.nome as string]));
  const plano = (id: string) => nomes.get(id) ?? id;
  const assinaturas = ((a.data ?? []) as Ass[]).map((x) => ({ ...x, preco_contratado: Number(x.preco_contratado) }));
  const cobrancas = ((c.data ?? []) as Cob[]).map((x) => ({
    ...x,
    valor: Number(x.valor),
    valor_estornado: Number(x.valor_estornado ?? 0),
    estorno_parcial_pendente: x.estorno_parcial_pendente == null ? null : Number(x.estorno_parcial_pendente),
  }));
  const ativos = new Set(assinaturas.filter((x) => x.ativa).map((x) => x.personal_id));
  const antigas = cobrancas.filter((x) => ehAntiga(x, ativos));
  const visiveis = verTodas ? cobrancas : cobrancas.filter((x) => !ehAntiga(x, ativos));
  const fora = cobrancas.filter((x) => x.status === "PAGA_FORA_DO_CICLO");
  // Arrependimento (16e): o Asaas recusou ou não respondeu ao estorno; quando o admin devolver pelo Asaas,
  // o webhook (PAYMENT_REFUNDED) marca ESTORNADA e a cobrança sai daqui. Estorno parcial recusado
  // (diferença de preço ao desistir da troca): o admin devolve só a diferença; o webhook
  // (PAYMENT_PARTIALLY_REFUNDED) registra e a cobrança sai daqui.
  const estornosFalhos = cobrancas.filter((x) => x.status === "ESTORNO_FALHOU" || x.estorno_parcial_pendente !== null);
  const devLigado = ferramentasDevLigadas();

  const alvos: AlvoSimulacao[] = devLigado
    ? [
        ...cobrancas
          .filter((x) => (x.status === "PENDENTE" || x.status === "VENCIDA") && !ehAntiga(x, ativos))
          .map((x) => ({
            valor: `cobranca:${x.id}`,
            rotulo: `${x.nome}: ${rotuloTipoCobranca(x.tipo).toLowerCase()} ${plano(x.plano_id)} de ${brl(x.valor)} (vence em ${dma(x.vencimento)})`,
          })),
        ...assinaturas.map((x) => ({
          valor: `mensalidade:${x.personal_id}`,
          rotulo: `${x.nome}: nova mensalidade ${plano(x.plano_id)} de ${brl(x.preco_contratado)}`,
        })),
      ]
    : [];

  return (
    <>
      {pendencias.length > 0 && (
        <section aria-labelledby="pendencias" data-testid="pendencias-asaas" className="space-y-3 rounded-xl border-2 border-red-700 bg-red-50 p-4">
          <h2 id="pendencias" className="text-xl font-semibold text-red-900">Pendências no Asaas</h2>
          <p className="text-sm text-red-900">
            O Asaas não respondeu ou recusou uma ação. A rotina diária (expurgo) tenta de novo cancelar assinaturas e cobranças e
            voltar o valor da assinatura; se continuar aqui, faça pelo painel do Asaas. <strong>Devolver o pagamento</strong> é
            sempre manual: estorne pelo painel do Asaas; quando ele confirmar, a pendência sai sozinha. Uma cobrança que estava
            para ser cancelada e foi paga sai daqui sozinha e aparece em <strong>Pago fora do ciclo</strong>. As de{" "}
            <strong>Conferir</strong> vêm de um estorno, de uma contestação ou de uma assinatura apagada direto no Asaas, ou de
            um aviso do Asaas que o sistema não conseguiu processar (o último erro diz o motivo): o sistema não muda o plano
            nem corta o acesso sozinho; decida pelo painel do Asaas. Se já resolveu de outro
            jeito, use <strong>Marcar como resolvida</strong> (a nota, quem e quando ficam registrados).
          </p>
          <ul className="space-y-2">
            {pendencias.map((x) => (
              <li key={x.id} className="rounded-lg bg-white p-3">
                <p className="font-medium">
                  {ROTULO_PENDENCIA[x.tipo] ?? x.tipo} · {x.nome ?? (x.personal_id ? "conta apagada" : "sem conta")}
                  {x.valor !== null ? ` · ${brl(x.valor)}` : ""}
                </p>
                <p className="text-sm text-zinc-700">
                  Id no Asaas {x.asaas_id} · desde {dma(x.criado_em.slice(0, 10))} · {x.tentativas}{" "}
                  {x.tentativas === 1 ? "tentativa" : "tentativas"}
                  {x.ultimo_erro ? ` · último erro: ${x.ultimo_erro}` : ""}
                </p>
                <div className="mt-2">
                  <ResolverPendencia id={x.id} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {estornosFalhos.length > 0 && (
        <section aria-labelledby="estornos" data-testid="estornos-falhos" className="space-y-3 rounded-xl border-2 border-red-700 bg-red-50 p-4">
          <h2 id="estornos" className="text-xl font-semibold text-red-900">Estorno do arrependimento falhou — devolver manualmente</h2>
          <p className="text-sm text-red-900">
            O personal desistiu dentro dos 7 dias, mas o Asaas não fez o estorno. Devolva o valor pelo painel do Asaas (estornar a
            cobrança); quando o Asaas confirmar, ela passa a Estornada sozinha. Quando for <strong>estorno parcial</strong>
            (desistência da troca de plano), devolva só a diferença indicada: a cobrança continua paga.
          </p>
          <ul className="space-y-2">
            {estornosFalhos.map((x) => (
              <li key={x.id} className="rounded-lg bg-white p-3">
                <p className="font-medium">
                  {x.nome} ·{" "}
                  {x.estorno_parcial_pendente !== null
                    ? `estorno parcial de ${brl(x.estorno_parcial_pendente)} (cobrança de ${brl(x.valor)})`
                    : brl(x.valor)}
                </p>
                <p className="text-sm text-zinc-700">
                  Cobrança {x.id} · {rotuloTipoCobranca(x.tipo)} {plano(x.plano_id)} · pago em {x.pago_em ? dma(x.pago_em) : "data desconhecida"}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {fora.length > 0 && (
        <section aria-labelledby="fora" data-testid="fora-do-ciclo" className="space-y-3 rounded-xl border-2 border-red-700 bg-red-50 p-4">
          <h2 id="fora" className="text-xl font-semibold text-red-900">Pago fora do ciclo — devolver manualmente</h2>
          <p className="text-sm text-red-900">
            O cliente pagou uma taxa de descida fora do ciclo dela (depois do vencimento, duas vezes ou para um plano que não é mais menor). O plano não mudou: devolva o valor pelo painel do Asaas.
          </p>
          <ul className="space-y-2">
            {fora.map((x) => (
              <li key={x.id} className="rounded-lg bg-white p-3">
                <p className="font-medium">{x.nome} · {brl(x.valor)}</p>
                <p className="text-sm text-zinc-700">
                  Cobrança {x.id} · pago em {x.pago_em ? dma(x.pago_em) : "data desconhecida"}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="assinaturas" className="space-y-3">
        <h2 id="assinaturas" className="text-xl font-semibold">Assinaturas</h2>
        {assinaturas.length === 0 ? (
          <p>Nenhuma assinatura ainda.</p>
        ) : (
          <ul className="space-y-2">
            {assinaturas.map((x) => (
              <li key={x.personal_id} data-testid="item-assinatura" className="rounded-xl border border-zinc-300 p-3">
                <p className="font-medium">{x.nome}</p>
                <p className="text-sm text-zinc-700">
                  {plano(x.plano_id)} · {brl(x.preco_contratado)} por mês ·{" "}
                  {x.valido_ate ? `vale até ${dma(x.valido_ate)}` : "aguardando o primeiro pagamento"}
                  {x.plano_proximo ? ` · depois: ${plano(x.plano_proximo)}` : ""}
                  {x.ativa ? " · renovação automática" : " · renovação manual"}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="cobrancas" className="space-y-3">
        <h2 id="cobrancas" className="text-xl font-semibold">Cobranças</h2>
        <nav aria-label="Quais cobranças mostrar" className="flex flex-wrap gap-2 text-sm">
          <Link
            href="/admin/assinaturas"
            aria-current={verTodas ? undefined : "page"}
            className={`rounded-full border px-3 py-1 ${verTodas ? "border-zinc-300" : "border-zinc-900 bg-zinc-900 text-white"}`}
          >
            Sem as de quem cancelou
          </Link>
          <Link
            href="/admin/assinaturas?cobrancas=todas"
            aria-current={verTodas ? "page" : undefined}
            className={`rounded-full border px-3 py-1 ${verTodas ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300"}`}
          >
            Todas, inclusive de quem cancelou ({antigas.length})
          </Link>
        </nav>
        {!verTodas && antigas.length > 0 && (
          <p data-testid="aviso-antigas" className="text-sm text-zinc-700">
            {antigas.length === 1 ? "1 mensalidade em aberto oculta" : `${antigas.length} mensalidades em aberto ocultas`}: são de quem já cancelou a cobrança automática.
          </p>
        )}
        {visiveis.length === 0 ? (
          <p>Nenhuma cobrança registrada.</p>
        ) : (
          <ul className="space-y-2">
            {visiveis.map((x) => (
              <li key={x.id} data-testid="item-cobranca" className="rounded-xl border border-zinc-300 p-3">
                <p className="font-medium">
                  {x.nome} · {brl(x.valor)} · {STATUS[x.status] ?? x.status}
                  {x.valor_estornado > 0 ? ` · ${brl(x.valor_estornado)} devolvido` : ""}
                  {ehAntiga(x, ativos) ? " · de quem cancelou" : ""}
                </p>
                <p className="text-sm text-zinc-700">
                  {rotuloTipoCobranca(x.tipo)} {plano(x.plano_id)} · vence em {dma(x.vencimento)}
                  {x.pago_em ? ` · pago em ${dma(x.pago_em)}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {devLigado && <Simular alvos={alvos} />}
    </>
  );
}

export default function PaginaAdminAssinaturas(props: { searchParams: Busca }) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <h1 className="text-3xl font-bold">Assinaturas</h1>
      <Suspense fallback={<p>Carregando...</p>}>
        <Conteudo busca={props.searchParams} />
      </Suspense>
    </main>
  );
}
