"use client";

import Link from "next/link";
import { useId, useState, useTransition } from "react";
import { classeBotao, classeBotaoSecundario, Dica, Erro } from "@/components/ui";
import { desistirDaTroca, desligarRenovacaoAutomatica, ligarRenovacaoAutomatica, renovar } from "@/app/painel/plano/actions";
import { useHidratado } from "@/lib/hidratado";
import { somarUmMes } from "@/lib/planos/ciclo";
import type { DadosRenovacao } from "@/lib/painel/dados";

const brl = (n: number) => `R$ ${n.toFixed(2).replace(".", ",")}`;
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/**
 * Conteúdo da renovação, usado na janela aberta pela faixa do plano e na tela Meu plano:
 * plano e preço, "Renovar por 1 mês" e a caixa "Renovação automática" (liga ou desliga na hora).
 * Não marca data-hidratado: quem a usa já marca (a tela do plano) ou fica oculto até abrir (a janela).
 */
export default function PainelRenovacao({
  dados,
  linkTrocar = false,
  aoMudar,
  aoSair,
}: {
  dados: DadosRenovacao;
  /** Mostra o caminho "Trocar de plano" (na janela). */
  linkTrocar?: boolean;
  /** Chamado depois de ligar ou desligar a renovação automática (atualizar a tela). */
  aoMudar: () => void;
  /** Chamado ao seguir o link "Trocar de plano" (fechar a janela). */
  aoSair?: () => void;
}) {
  const hidratado = useHidratado();
  const idDica = useId();
  const [auto, setAuto] = useState(dados.auto);
  const [troca, setTroca] = useState(dados.trocaEmAberto);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [pendente, comecar] = useTransition();
  const ocupado = !hidratado || pendente;

  function clicarRenovar() {
    setErro("");
    setAviso("");
    comecar(async () => {
      const r = await renovar(); // com sucesso, vai para a fatura do Asaas
      if (r?.erro) setErro(r.erro);
    });
  }

  function desistir() {
    setErro("");
    setAviso("");
    comecar(async () => {
      const r = await desistirDaTroca();
      if (r?.erro) {
        setErro(r.erro);
        return;
      }
      setTroca(null);
      setAviso(r?.aviso ?? "");
      aoMudar();
    });
  }

  function alternar(ligar: boolean) {
    setErro("");
    setAviso("");
    comecar(async () => {
      const r = ligar ? await ligarRenovacaoAutomatica() : await desligarRenovacaoAutomatica();
      if (r?.erro) {
        setErro(r.erro);
        return;
      }
      setAuto(ligar);
      setAviso(r?.aviso ?? "");
      aoMudar();
    });
  }

  let situacao: string;
  if (auto && dados.vigente) situacao = `A renovação é automática: a próxima cobrança vence em ${dm(dados.validoAte)}.`;
  else if (auto && dados.regularizarAte) {
    situacao = `Seu plano venceu em ${dm(dados.validoAte)} e a fatura da renovação automática está em aberto. Pague até ${dm(dados.regularizarAte)} para não perder os limites do plano.`;
  } else if (auto) situacao = "A fatura da renovação automática está em aberto. Pague para o plano voltar.";
  else if (dados.vigente) {
    situacao = `Seu plano vale até ${dm(dados.validoAte)}. Renovando agora, ele passa a valer até ${dm(somarUmMes(dados.validoAte))}.`;
  } else if (dados.regularizarAte) {
    situacao = `Seu plano venceu em ${dm(dados.validoAte)}. Você tem até ${dm(dados.regularizarAte)} para regularizar: renovando até lá, ele vale até ${dm(somarUmMes(dados.validoAte))} e nada fica bloqueado.`;
  } else situacao = `Seu plano venceu em ${dm(dados.validoAte)}. Renovando, o novo mês conta a partir do dia do pagamento.`;

  return (
    <div className="space-y-3">
      <p className="text-lg">
        <span className="font-semibold">{dados.planoNome}</span> · {brl(dados.preco)} por mês
      </p>
      <p className="text-zinc-700">{situacao}</p>

      {troca && !auto && (
        <div className="space-y-2 rounded-lg border border-amber-700 bg-amber-50 p-3" data-testid="troca-em-aberto">
          <p>
            Você começou a descida para o {troca.planoNome} e a taxa de {brl(troca.valor)} está em aberto. Para renovar, pague a taxa ou
            desista da descida (você continua no plano atual).
          </p>
          <button type="button" className={`${classeBotaoSecundario} w-full sm:w-auto`} disabled={ocupado} onClick={desistir}>
            Desistir da descida
          </button>
        </div>
      )}

      {!(auto && dados.vigente) && !(troca && !auto) && (
        <button type="button" className={`${classeBotao} w-full sm:w-auto`} disabled={ocupado} onClick={clicarRenovar}>
          {pendente ? "Aguarde..." : "Renovar por 1 mês"}
        </button>
      )}

      <div className="space-y-1">
        <label className="flex min-h-11 cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            className="size-5 shrink-0 accent-zinc-900"
            checked={auto}
            // Nos 3 dias para regularizar, a automática só liga depois de renovar o mês (REGULARIZAR_ANTES).
            disabled={ocupado || (!auto && !!dados.regularizarAte)}
            onChange={(e) => alternar(e.target.checked)}
            aria-describedby={idDica}
          />
          <span className="font-medium">Renovação automática</span>
        </label>
        <Dica id={idDica}>
          {auto
            ? "A cobrança se repete todo mês, por Pix, cartão ou boleto. Desmarque para pagar um mês de cada vez."
            : dados.regularizarAte
              ? "Renove o mês primeiro; depois você pode ligar a renovação automática."
              : "Desmarcada, você paga um mês de cada vez. Marque para a cobrança se repetir todo mês."}
        </Dica>
      </div>

      {linkTrocar && !dados.regularizarAte && (
        <Link href="/painel/plano" onClick={aoSair} className="inline-flex min-h-11 items-center font-medium underline underline-offset-2">
          Trocar de plano
        </Link>
      )}

      <Erro texto={erro} />
      {aviso && (
        <p role="status" className="text-sm text-green-800">
          {aviso}
        </p>
      )}
    </div>
  );
}
