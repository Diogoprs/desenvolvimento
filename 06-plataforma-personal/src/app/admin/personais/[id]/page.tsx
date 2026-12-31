import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Erro } from "@/components/ui";
import { ROTULO_COBRANCA, ROTULO_CREF, ROTULO_SITUACAO, dataSP, dma, rotuloTipoCobranca } from "@/lib/admin/rotulos";
import { exigirAdmin } from "@/lib/auth";
import { rolarPlanosAgendados } from "@/lib/planos/rolar";
import { mensagemDeErro } from "@/lib/erros";
import type { SituacaoCadastro } from "@/lib/perfil/tipos";
import { brl } from "@/lib/planos/troca";
import { criarClienteServidor } from "@/lib/supabase/server";
import { rotuloCref } from "@/lib/validacao/cref";
import AcoesFicha from "../acoes-situacao";
import DesligarVerificacao from "../desligar-verificacao";

export const metadata = { title: "Ficha do personal | Administração" };

/** Guarda dos dados: encerramento pelo personal e até quando os dados ficam guardados. */
type Guarda = { encerrada_em: string | null; guardar_ate: string | null };

type Ficha = {
  dados: {
    nome: string; email: string | null; cpf_mascarado: string; criado_em: string; slug: string | null;
    whatsapp: string | null; instagram: string | null; bairro: string | null; cidade: string | null; uf: string | null;
    publicado: boolean; no_ar: boolean;
  };
  situacao: { situacao_cadastro: SituacaoCadastro; situacao_motivo: string | null; analise_pedida_em: string | null; faltando: string[] };
  cref: { numero: string | null; uf: string | null; status: string; motivo: string | null; enviado_em: string | null };
  historico: { tipo: "situacao" | "cref" | "segundo_fator"; de: string | null; para: string; motivo: string | null; em: string; por: "admin" | "personal" | "sistema"; por_nome: string | null }[];
  plano: {
    plano_em_vigor: string; em_mes_gratis: boolean; mes_gratis_ate: string; vencida: boolean;
    assinatura: { plano_id: string; preco_contratado: number; valido_ate: string | null; plano_proximo: string | null; ativa: boolean } | null;
  };
  cobrancas: { id: string; tipo: string; plano_id: string; valor: number; vencimento: string; status: string; pago_em: string | null }[];
  alunos: { total: number; ativos: number; lista: { id: string; nome: string; arquivado: boolean; criado_em: string }[] };
  agenda: { proximas_7_dias: number; proxima_aula: string | null; aulas_mes: number; canceladas_mes: number; series_ativas: number };
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const dia = (iso: string) => dma(dataSP(iso));
const COR_SITUACAO: Record<string, string> = {
  em_analise: "bg-amber-100 text-amber-950", ativo: "bg-emerald-100 text-emerald-950", desativado: "bg-red-100 text-red-950",
  encerrado: "bg-zinc-800 text-white",
};
const POR: Record<string, string> = { admin: "pelo administrador", personal: "pelo personal", sistema: "pelo sistema" };

function Secao({ id, titulo, children }: { id: string; titulo: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} data-testid={id} className="space-y-3 rounded-xl border border-zinc-300 p-4">
      <h2 id={id} className="text-xl font-semibold">{titulo}</h2>
      {children}
    </section>
  );
}

function Linha({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="font-medium">{rotulo}</dt>
      <dd className="break-words">{children}</dd>
    </>
  );
}

async function Conteudo({ id }: { id: string }) {
  await exigirAdmin();
  if (!UUID.test(id)) notFound();
  await rolarPlanosAgendados(id); // troca de plano já paga que venceu (0045), antes de ler
  const supabase = await criarClienteServidor();
  const [{ data, error }, { data: planos }, { data: guardaDados }, { data: renov }, { data: fator }] = await Promise.all([
    supabase.rpc("admin_ficha_personal", { p_personal: id }),
    supabase.from("planos").select("id, nome"),
    supabase.rpc("admin_guarda_conta", { p_conta: id }),
    supabase.from("assinaturas").select("renovacao_automatica").eq("personal_id", id).maybeSingle(),
    supabase.from("segundo_fator").select("ligado, ligado_em").eq("conta_id", id).maybeSingle(),
  ]);
  if (error) return <Erro texto={mensagemDeErro(error)} />;
  if (!data) notFound();
  const f = data as Ficha;
  const nomes = new Map((planos ?? []).map((p) => [p.id as string, p.nome as string]));
  const plano = (pid: string) => nomes.get(pid) ?? pid;
  const d = f.dados;
  const sit = f.situacao.situacao_cadastro;
  const guarda = (guardaDados as Guarda | null) ?? { encerrada_em: null, guardar_ate: null };

  return (
    <>
      <div className="space-y-2" data-testid="ficha-cabecalho">
        <h1 className="text-3xl font-bold break-words">{d.nome}</h1>
        <ul className="flex flex-wrap gap-2 text-sm" aria-label="Situação">
          <li data-testid="situacao-cadastro" className={`rounded-full px-3 py-1 font-medium ${COR_SITUACAO[sit] ?? "bg-zinc-100"}`}>
            {ROTULO_SITUACAO[sit] ?? sit}
          </li>
          <li data-testid="situacao-publicacao" className="rounded-full bg-zinc-100 px-3 py-1">{d.no_ar ? "No ar" : "Fora do ar"}</li>
          <li className="rounded-full bg-zinc-100 px-3 py-1">{ROTULO_CREF[f.cref.status] ?? f.cref.status}</li>
        </ul>
        {d.slug ? (
          <p>
            <a href={`/${d.slug}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-medium underline underline-offset-2">
              Abrir a página /{d.slug}<span className="sr-only"> (abre em nova aba)</span>
            </a>
            {!d.no_ar && <span className="text-sm text-zinc-600"> · fora do ar: visitantes veem &quot;página não encontrada&quot;</span>}
          </p>
        ) : <p className="text-sm text-zinc-600">Ainda sem link.</p>}
      </div>

      <Secao id="ficha-situacao" titulo="Situação">
        {f.situacao.situacao_motivo && <p className="break-words"><span className="font-medium">Motivo:</span> {f.situacao.situacao_motivo}</p>}
        {f.situacao.analise_pedida_em && <p className="text-sm text-zinc-600">Análise pedida em {quando(f.situacao.analise_pedida_em)}</p>}
        {guarda.encerrada_em && (
          <p data-testid="conta-encerrada-em">Conta encerrada pelo personal em {quando(guarda.encerrada_em)}. O login está desligado.</p>
        )}
        {guarda.guardar_ate && (
          <p data-testid="guardar-ate" className="rounded-lg bg-zinc-50 p-3 text-sm">
            Dados guardados até {dia(guarda.guardar_ate)}. Depois disso, a rotina de expurgo apaga tudo (perfil, arquivos,
            alunos, agenda, planos e pagamentos), salvo se o cadastro for reativado antes.
          </p>
        )}
        <p data-testid="faltando-admin">
          {f.situacao.faltando.length > 0
            ? <><span className="font-medium">Falta no perfil:</span> {f.situacao.faltando.join(", ")}</>
            : "Perfil completo."}
        </p>
        <AcoesFicha id={id} situacao={sit} />
        <Link href={`/admin/aprovacoes/${id}`} className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-2">
          Ver fotos, CREF e prévia da página
        </Link>
      </Secao>

      <Secao id="ficha-dados" titulo="Dados e CREF">
        <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[11rem_1fr]">
          <Linha rotulo="E-mail">{d.email ?? "Não informado"}</Linha>
          <Linha rotulo="CPF">{d.cpf_mascarado}</Linha>
          <Linha rotulo="WhatsApp">{d.whatsapp ?? "Não informado"}</Linha>
          <Linha rotulo="Instagram">{d.instagram ?? "Não informado"}</Linha>
          <Linha rotulo="Local">{[d.bairro, d.cidade, d.uf].filter(Boolean).join(", ") || "Não informado"}</Linha>
          <Linha rotulo="Cadastro em">{dia(d.criado_em)}</Linha>
          <Linha rotulo="CREF">
            {f.cref.numero ? `${rotuloCref(f.cref.numero, f.cref.uf)} · ` : ""}{ROTULO_CREF[f.cref.status] ?? f.cref.status}
            {f.cref.enviado_em ? ` (enviado em ${dia(f.cref.enviado_em)})` : ""}
          </Linha>
          {f.cref.motivo && <Linha rotulo="Motivo do CREF">{f.cref.motivo}</Linha>}
        </dl>
      </Secao>

      <Secao id="ficha-acesso" titulo="Acesso">
        <p data-testid="segundo-fator-ficha">
          Verificação em duas etapas: {fator?.ligado
            ? `ligada${fator.ligado_em ? ` desde ${dia(fator.ligado_em as string)}` : ""}`
            : "desligada"}
        </p>
        {fator?.ligado && <DesligarVerificacao id={id} />}
      </Secao>

      <Secao id="ficha-historico" titulo="Histórico de decisões">
        {f.historico.length === 0 ? (
          <p className="text-sm text-zinc-600">Nenhuma mudança registrada. O histórico começou a ser gravado em 12/12/2026.</p>
        ) : (
          <ol className="space-y-2">
            {f.historico.map((h, i) => (
              <li key={i} data-testid="item-historico" className="border-l-4 border-zinc-300 pl-3">
                <p>
                  <span className="font-medium">
                    {h.tipo === "cref"
                      ? `CREF: ${ROTULO_CREF[h.para] ?? h.para}`
                      : h.tipo === "segundo_fator"
                        ? "Verificação em duas etapas desligada"
                        : `Cadastro: ${ROTULO_SITUACAO[h.para] ?? h.para}`}
                  </span>{" "}
                  <span className="text-sm text-zinc-600">
                    {quando(h.em)}, {POR[h.por]}{h.por === "admin" && h.por_nome ? ` (${h.por_nome})` : ""}
                  </span>
                </p>
                {h.motivo && <p className="text-sm break-words">Motivo: {h.motivo}</p>}
              </li>
            ))}
          </ol>
        )}
      </Secao>

      <Secao id="ficha-plano" titulo="Plano e pagamentos">
        <p data-testid="plano-em-vigor">
          {f.plano.em_mes_gratis
            ? `Mês grátis com limites do ${plano("plano3")} até ${dma(f.plano.mes_gratis_ate)}`
            : plano(f.plano.plano_em_vigor)}
          {!f.plano.em_mes_gratis && f.plano.assinatura?.valido_ate && f.plano.plano_em_vigor !== "gratis"
            ? ` até ${dma(f.plano.assinatura.valido_ate)}` : ""}
        </p>
        {f.plano.vencida && (
          <p role="status" className="rounded-lg bg-red-50 p-3 text-sm text-red-900">
            Assinatura vencida em {dma(f.plano.assinatura!.valido_ate!)}: os itens acima do limite do Grátis estão ocultos.
          </p>
        )}
        {f.plano.assinatura ? (
          <>
            <p className="text-sm text-zinc-700">
              Assinatura: {plano(f.plano.assinatura.plano_id)} por {brl(Number(f.plano.assinatura.preco_contratado))}/mês
              {f.plano.assinatura.plano_proximo ? ` · muda para ${plano(f.plano.assinatura.plano_proximo)} na renovação` : ""}
            </p>
            {/* assinaturas.renovacao_automatica: coluna gerada (0044), verdadeira com assinatura recorrente no Asaas. */}
            <p data-testid="renovacao-automatica" className="text-sm text-zinc-700">
              Renovação automática: {(renov?.renovacao_automatica ?? f.plano.assinatura.ativa) ? "sim" : "não"}
            </p>
          </>
        ) : <p className="text-sm text-zinc-700">Sem assinatura.</p>}
        <h3 className="font-semibold">Cobranças</h3>
        {f.cobrancas.length === 0 ? <p className="text-sm text-zinc-600">Nenhuma cobrança.</p> : (
          <ul className="divide-y divide-zinc-200">
            {f.cobrancas.map((c) => (
              <li key={c.id} data-testid="item-cobranca" className="flex flex-wrap justify-between gap-x-4 py-2 text-sm">
                <span>
                  {rotuloTipoCobranca(c.tipo)} {plano(c.plano_id)} · vence {dma(c.vencimento)}
                  {c.pago_em ? ` · paga em ${dma(c.pago_em)}` : ""}
                </span>
                <span className="font-medium tabular-nums">{brl(Number(c.valor))} · {ROTULO_COBRANCA[c.status] ?? c.status}</span>
              </li>
            ))}
          </ul>
        )}
      </Secao>

      <Secao id="ficha-alunos" titulo={`Alunos (${f.alunos.ativos} ${f.alunos.ativos === 1 ? "ativo" : "ativos"} de ${f.alunos.total})`}>
        {f.alunos.lista.length === 0 ? <p className="text-sm text-zinc-600">Nenhum aluno cadastrado.</p> : (
          <ul className="divide-y divide-zinc-200">
            {f.alunos.lista.map((a) => (
              <li key={a.id} data-testid="item-aluno-ficha" className="flex flex-wrap justify-between gap-x-4 py-2">
                <span className="break-words">{a.nome}</span>
                <span className="text-sm text-zinc-600">{a.arquivado ? "Arquivado" : "Ativo"} · desde {dia(a.criado_em)}</span>
              </li>
            ))}
          </ul>
        )}
        {f.alunos.total > 0 && (
          <Link href={`/admin/alunos?personal=${id}`} className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-2">
            Ver na lista de alunos
          </Link>
        )}
      </Secao>

      <Secao id="ficha-agenda" titulo="Agenda resumida">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[
            ["Aulas nos próximos 7 dias", f.agenda.proximas_7_dias],
            ["Aulas neste mês", f.agenda.aulas_mes],
            ["Canceladas neste mês", f.agenda.canceladas_mes],
            ["Séries fixas ativas", f.agenda.series_ativas],
          ].map(([r, v]) => (
            <div key={r as string} className="rounded-lg bg-zinc-50 p-3">
              <dt className="text-sm text-zinc-600">{r}</dt>
              <dd className="text-2xl font-bold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-zinc-700">
          {f.agenda.proxima_aula ? `Próxima aula: ${quando(f.agenda.proxima_aula)}` : "Nenhuma aula marcada pela frente."}
        </p>
      </Secao>
    </>
  );
}

async function Resolve({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Conteudo id={id} />;
}

export default function PaginaFichaPersonal({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <Link href="/admin/personais" className="inline-flex min-h-11 items-center text-sm underline">Voltar aos personais</Link>
      <Suspense fallback={<p>Carregando...</p>}>
        <Resolve params={params} />
      </Suspense>
    </main>
  );
}
