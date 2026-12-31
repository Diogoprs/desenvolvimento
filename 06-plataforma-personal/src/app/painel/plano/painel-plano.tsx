"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import PainelRenovacao from "@/components/PainelRenovacao";
import { classeBotao, classeBotaoSecundario, classeCampo, Dica, Erro } from "@/components/ui";
import { useHidratado } from "@/lib/hidratado";
import type { DadosRenovacao } from "@/lib/painel/dados";
import { arrepender, assinar, cancelarAssinatura, trocarPlano } from "./actions";

export type LinhaPlano = {
  id: string;
  nome: string;
  limite: number;
  preco: number;
  atual: boolean;
  /** Mostra o botão Assinar/Trocar nesta linha. */
  disponivel: boolean;
  previa: string;
};

/**
 * livre: sem plano pago vigente e sem assinatura no Asaas; ativa: plano pago e vigente (renovação automática
 * ou manual); pendente: assinatura no Asaas com fatura em aberto e plano não vigente.
 */
export type SituacaoAssinatura = "livre" | "ativa" | "pendente";

/** Devolução do arrependimento: feita (ESTORNADA) ou com a equipe (ESTORNO_FALHOU). */
export type Devolucao = { id: string; valor: number; feita: boolean; data: string; /** Diferença de preço (desistência da troca). */ parcial?: boolean };

/**
 * Prazo de 7 dias aberto. contratacao: desfaz a contratação inteira (valorPago = tudo pago no prazo).
 * troca: desistir da descida paga (valorPago = a taxa de descida; desfaz a descida, se ainda agendada).
 */
export type Arrependimento =
  | { tipo: "contratacao"; ate: string; valorPago: number }
  | { tipo: "troca"; ate: string; valorPago: number; planoDescida: string | null; planoAtual: string; precoAtual: number };

const brl = (n: number) => `R$ ${n.toFixed(2).replace(".", ",")}`;

export default function PainelPlano({
  linhas,
  situacao,
  faturaPendente,
  primeiraCobranca,
  renovacaoAutomatica,
  regularizarAte = null,
  renovacao,
  cobrancaAberta,
  validoAte,
  arrependimento,
  devolucoes,
  descidaPaga = null,
  mesPagoNoPlano = null,
}: {
  linhas: LinhaPlano[];
  situacao: SituacaoAssinatura;
  faturaPendente: string | null;
  /** DD/MM em que o mês livre acaba (assinar agora só cobra nessa data); null fora do mês livre. */
  primeiraCobranca: string | null;
  /** Há assinatura recorrente no Asaas. */
  renovacaoAutomatica: boolean;
  /** DD/MM: último dos 3 dias para regularizar; null fora deles. */
  regularizarAte?: string | null;
  /** Bloco de renovação (quem já teve plano pago); null para quem nunca pagou. */
  renovacao: DadosRenovacao | null;
  /** Cobrança avulsa de 1 mês esperando pagamento (renovação manual). */
  cobrancaAberta: { planoNome: string; valor: number; fatura: string } | null;
  /** DD/MM até quando o plano pago vale (null sem plano pago valendo). */
  validoAte: string | null;
  /** Dentro dos 7 dias do arrependimento: último dia (DD/MM) e o valor pago no prazo. */
  arrependimento: Arrependimento | null;
  devolucoes: Devolucao[];
  /** Nome do plano menor da descida paga agendada (taxa de R$ 10 paga): cancelar mantém a descida. */
  descidaPaga?: string | null;
  /** Próximo mês já pago em outro plano (vale a partir de `desde`, DD/MM): cancelar não muda isso. */
  mesPagoNoPlano?: { plano: string; desde: string } | null;
}) {
  const hidratado = useHidratado();
  const router = useRouter();
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const [cnpj, setCnpj] = useState("");
  const [auto, setAuto] = useState(false); // "Renovação automática" vem desmarcada
  const [confirmaCancelar, setConfirmaCancelar] = useState(false);
  const [confirmaDesistir, setConfirmaDesistir] = useState(false);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [pendente, comecar] = useTransition();
  const ativa = situacao === "ativa";

  function executar(acao: () => Promise<{ erro?: string; aviso?: string }>) {
    setErro("");
    setAviso("");
    comecar(async () => {
      const r = await acao();
      if (r?.erro) return setErro(r.erro);
      setConfirmaDesistir(false);
      setConfirmaCancelar(false);
      if (r?.aviso) setAviso(r.aviso);
      router.refresh();
    });
  }

  return (
    <div data-hidratado={hidratado ? "true" : "false"} className="space-y-4">
      {situacao === "pendente" && primeiraCobranca && (
        <section aria-label="Primeira cobrança agendada" className="space-y-2 rounded-xl border border-zinc-300 bg-zinc-50 p-4">
          <h2 className="text-lg font-semibold">Assinatura criada</h2>
          <p>Primeira cobrança em {primeiraCobranca}, quando seu mês livre acaba. Até lá você segue com os limites do mês livre.</p>
          {faturaPendente ? (
            <a className={`${classeBotaoSecundario} inline-flex items-center`} href={faturaPendente}>
              Abrir a fatura
            </a>
          ) : (
            <p>A fatura ainda não está disponível. Atualize a página em instantes.</p>
          )}
        </section>
      )}

      {situacao === "pendente" && !primeiraCobranca && (
        <section aria-label="Pagamento pendente" className="space-y-2 rounded-xl border border-amber-700 bg-amber-50 p-4">
          <h2 className="text-lg font-semibold">Pagamento pendente</h2>
          <p>
            {regularizarAte
              ? `A fatura da renovação ainda não foi paga. Pague até ${regularizarAte} para não perder os limites do plano.`
              : "A fatura da sua assinatura ainda não foi paga. O plano passa a valer quando o pagamento for confirmado."}
          </p>
          {faturaPendente ? (
            <a className={`${classeBotao} inline-flex items-center`} href={faturaPendente}>
              Abrir a fatura
            </a>
          ) : (
            <p>A fatura ainda não está disponível. Atualize a página em instantes.</p>
          )}
        </section>
      )}

      {cobrancaAberta && (
        <section aria-label="Cobrança em aberto" className="space-y-2 rounded-xl border border-amber-700 bg-amber-50 p-4">
          <h2 className="text-lg font-semibold">Cobrança em aberto</h2>
          <p>
            1 mês do {cobrancaAberta.planoNome} por {brl(cobrancaAberta.valor)} aguardando pagamento. O mês passa a valer quando o
            pagamento for confirmado.
          </p>
          <a className={`${classeBotao} inline-flex items-center`} href={cobrancaAberta.fatura}>
            Abrir a fatura
          </a>
        </section>
      )}

      {renovacao && (
        <section aria-labelledby="titulo-renovacao" className="space-y-3 rounded-xl border border-zinc-300 p-4">
          <h2 id="titulo-renovacao" className="text-lg font-semibold">Renovação</h2>
          <PainelRenovacao dados={renovacao} aoMudar={() => router.refresh()} />
        </section>
      )}

      {aviso && (
        <p role="status" data-testid="aviso-plano" className="rounded-xl border border-emerald-700 bg-emerald-50 p-4 font-medium text-emerald-900">
          {aviso}
        </p>
      )}

      {arrependimento?.tipo === "troca" && (
        <section aria-labelledby="titulo-arrependimento" className="space-y-3 rounded-xl border-2 border-zinc-900 p-4">
          <h2 id="titulo-arrependimento" className="text-lg font-semibold">Desistir da descida de plano</h2>
          <p>
            Você pode desistir da descida até <strong>{arrependimento.ate}</strong> (direito de arrependimento em 7 dias, art. 49 do
            Código de Defesa do Consumidor).{" "}
            {arrependimento.planoDescida ? (
              <>
                A descida para o {arrependimento.planoDescida} é desfeita e você continua no <strong>{arrependimento.planoAtual}</strong> por{" "}
                {brl(arrependimento.precoAtual)} por mês
              </>
            ) : (
              <>O mês no plano menor já foi pago (ou a descida já começou): a descida continua, e você pode subir de novo sem taxa</>
            )}
            {arrependimento.valorPago > 0 ? (
              <>
                ; a taxa de descida, <strong>{brl(arrependimento.valorPago)}</strong>, é devolvida pelo mesmo meio de pagamento.
              </>
            ) : (
              "."
            )}
          </p>
          {!confirmaDesistir ? (
            <button type="button" className={classeBotaoSecundario} disabled={!hidratado || pendente} onClick={() => setConfirmaDesistir(true)}>
              Desistir da descida
            </button>
          ) : (
            <div className="space-y-2 rounded-lg bg-zinc-50 p-3">
              <p className="font-medium">Confirma? Para descer de plano de novo, será preciso pagar a taxa de descida outra vez.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={classeBotao} disabled={!hidratado || pendente} onClick={() => executar(arrepender)}>
                  {pendente ? "Aguarde..." : arrependimento.valorPago > 0 ? "Sim, desistir e pedir a devolução" : "Sim, desistir da descida"}
                </button>
                <button type="button" className={classeBotaoSecundario} onClick={() => setConfirmaDesistir(false)}>
                  Voltar
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {arrependimento?.tipo === "contratacao" && (
        <section aria-labelledby="titulo-arrependimento" className="space-y-3 rounded-xl border-2 border-zinc-900 p-4">
          <h2 id="titulo-arrependimento" className="text-lg font-semibold">Desistir da contratação</h2>
          <p>
            Você pode desistir até <strong>{arrependimento.ate}</strong> (direito de arrependimento em 7 dias, art. 49 do Código de
            Defesa do Consumidor).{" "}
            {arrependimento.valorPago > 0 ? (
              <>
                A assinatura é cancelada e o valor pago nesse período, <strong>{brl(arrependimento.valorPago)}</strong>, é devolvido
                pelo mesmo meio de pagamento.
              </>
            ) : (
              "Nada foi cobrado ainda: desistir só cancela a assinatura."
            )}{" "}
            Seu plano volta à regra sem assinatura (mês livre, se ainda estiver nele, ou os limites do plano Grátis), sem apagar nada.
          </p>
          {!confirmaDesistir ? (
            <button type="button" className={classeBotaoSecundario} disabled={!hidratado || pendente} onClick={() => setConfirmaDesistir(true)}>
              Desistir da contratação
            </button>
          ) : (
            <div className="space-y-2 rounded-lg bg-zinc-50 p-3">
              <p className="font-medium">
                Confirma a desistência? Não dá para desfazer: para voltar a um plano pago, é preciso contratar de novo.
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={classeBotao} disabled={!hidratado || pendente} onClick={() => executar(arrepender)}>
                  {pendente ? "Aguarde..." : arrependimento.valorPago > 0 ? "Sim, desistir e pedir a devolução" : "Sim, desistir"}
                </button>
                <button type="button" className={classeBotaoSecundario} onClick={() => setConfirmaDesistir(false)}>
                  Voltar
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {renovacaoAutomatica && (
        <section aria-labelledby="titulo-cancelar" className="space-y-3 rounded-xl border border-zinc-300 p-4">
          <h2 id="titulo-cancelar" className="text-lg font-semibold">Cancelar a assinatura</h2>
          <p data-testid="texto-cancelar">
            {ativa ? (
              <>
                Sem multa e quando quiser.{" "}
                {validoAte ? (
                  <>
                    Seu plano segue valendo até <strong>{validoAte}</strong>, o fim do período já pago;
                  </>
                ) : (
                  "Seu plano segue valendo até o fim do período já pago;"
                )}{" "}
                não há nova cobrança e, depois, valem os limites do plano Grátis, sem apagar nada.
              </>
            ) : (
              "Sem multa: nada foi pago ainda, então nada é cobrado."
            )}
          </p>
          {!confirmaCancelar ? (
            <button type="button" className={classeBotaoSecundario} disabled={!hidratado || pendente} onClick={() => setConfirmaCancelar(true)}>
              Cancelar assinatura
            </button>
          ) : (
            <div className="space-y-2 rounded-lg bg-zinc-50 p-3">
              <p>
                {ativa
                  ? mesPagoNoPlano
                    ? `Nada muda no que já foi pago: o plano atual segue até a troca e, a partir de ${mesPagoNoPlano.desde}, vale o mês já pago no ${mesPagoNoPlano.plano}${validoAte ? ` (até ${validoAte})` : ""}. Depois disso, a renovação é manual: sem renovar, você volta ao plano grátis.`
                    : descidaPaga
                    ? `O plano atual continua valendo até o fim do período já pago. A descida paga continua agendada: a próxima renovação, agora manual, já é no ${descidaPaga}. Sem renovar, você volta ao plano grátis.`
                    : "O plano atual continua valendo até o fim do período já pago. Depois, você volta ao plano grátis."
                  : regularizarAte
                    ? `A fatura em aberto é cancelada e a renovação passa a ser manual: renove o mês até ${regularizarAte} para não perder os limites do plano.`
                    : "A fatura em aberto é cancelada e você pode escolher outro plano."}
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={classeBotao} disabled={!hidratado || pendente} onClick={() => executar(cancelarAssinatura)}>
                  Sim, cancelar
                </button>
                <button type="button" className={classeBotaoSecundario} onClick={() => setConfirmaCancelar(false)}>
                  Manter assinatura
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {!renovacaoAutomatica && ativa && (
        <section aria-labelledby="titulo-cancelar-manual" className="space-y-2 rounded-xl border border-zinc-300 p-4">
          <h2 id="titulo-cancelar-manual" className="text-lg font-semibold">Cancelar a assinatura</h2>
          <p data-testid="texto-cancelar">
            Sua renovação é manual: não há cobrança automática para cancelar.{" "}
            {validoAte ? (
              <>
                O plano vale até <strong>{validoAte}</strong>;
              </>
            ) : (
              "O plano vale até o fim do período já pago;"
            )}{" "}
            se você não renovar, valem os limites do plano Grátis, sem multa e sem apagar nada.
          </p>
        </section>
      )}

      {devolucoes.length > 0 && (
        <section aria-labelledby="titulo-devolucoes" className="space-y-2 rounded-xl border border-zinc-300 p-4">
          <h2 id="titulo-devolucoes" className="text-lg font-semibold">Devoluções</h2>
          <ul className="space-y-1">
            {devolucoes.map((d) => (
              <li key={d.id} data-testid="devolucao">
                {brl(d.valor)}
                {d.parcial ? " (diferença da mensalidade)" : ""} ·{" "}
                {d.feita
                  ? `devolução pedida ao Asaas em ${d.data}, pelo mesmo meio de pagamento`
                  : `devolução em andamento com a nossa equipe (desde ${d.data})`}
              </li>
            ))}
          </ul>
        </section>
      )}

      <ul className="space-y-3">
        {linhas.map((p) => {
          const aberto = escolhido === p.id;
          return (
            <li key={p.id} data-plano={p.id} className="space-y-2 rounded-xl border border-zinc-300 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-lg font-semibold">
                    {p.nome}
                    {p.atual && <span className="ml-2 rounded bg-zinc-900 px-2 py-0.5 text-sm font-normal text-white">Seu plano</span>}
                  </h3>
                  <p className="text-zinc-700">
                    Até {p.limite} itens em cada área · {p.preco > 0 ? `${brl(p.preco)} por mês` : "grátis"}
                  </p>
                </div>
                {p.disponivel && (
                  <button
                    type="button"
                    className={ativa ? classeBotaoSecundario : classeBotao}
                    disabled={!hidratado || pendente}
                    aria-expanded={aberto}
                    onClick={() => { setEscolhido(aberto ? null : p.id); setErro(""); }}
                  >
                    {ativa ? "Trocar" : "Assinar"}
                  </button>
                )}
              </div>

              {p.disponivel && aberto && (
                <div className="space-y-2 border-t border-zinc-200 pt-2">
                  {ativa ? (
                    <p role="status">{p.previa}</p>
                  ) : (
                    <>
                      <label className="block space-y-1">
                        <span className="font-medium">CNPJ para a cobrança (opcional)</span>
                        <input
                          className={classeCampo}
                          inputMode="numeric"
                          value={cnpj}
                          onChange={(e) => setCnpj(e.target.value)}
                          aria-describedby="dica-cnpj"
                        />
                      </label>
                      <Dica id="dica-cnpj">Sem CNPJ, a cobrança sai no seu CPF. Você escolhe Pix, cartão ou boleto na fatura.</Dica>
                      <label className="flex min-h-11 cursor-pointer items-center gap-3">
                        <input
                          type="checkbox"
                          className="size-5 shrink-0 accent-zinc-900"
                          checked={auto}
                          onChange={(e) => setAuto(e.target.checked)}
                          aria-describedby="dica-auto"
                        />
                        <span className="font-medium">Renovação automática</span>
                      </label>
                      <Dica id="dica-auto">
                        {auto
                          ? "A cobrança se repete todo mês na mesma data. Dá para desligar quando quiser."
                          : "Desmarcada, você paga só este mês e renova quando quiser. O mês conta a partir do dia do pagamento."}
                      </Dica>
                      {primeiraCobranca && (
                        <p role="status" data-testid="primeira-cobranca">
                          Primeira cobrança em {primeiraCobranca}, quando seu mês livre acaba.
                        </p>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    className={classeBotao}
                    disabled={!hidratado || pendente}
                    onClick={() => executar(() => (ativa ? trocarPlano(p.id) : assinar(p.id, cnpj, auto)))}
                  >
                    {pendente ? "Aguarde..." : ativa ? "Confirmar troca" : "Continuar para o pagamento"}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <Erro texto={erro} />
    </div>
  );
}
