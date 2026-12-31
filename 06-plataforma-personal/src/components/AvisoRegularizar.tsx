"use client";

import { JanelaRenovacao } from "@/components/FaixaRenovacao";
import { classeBotao } from "@/components/ui";
import type { DadosRenovacao } from "@/lib/painel/dados";

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/**
 * Aviso dos 3 dias para regularizar, no Início e no Perfil: o plano venceu sem pagamento e
 * continua valendo até `ate`. O botão abre a mesma janela de renovação da faixa do plano.
 */
export default function AvisoRegularizar({ dados, ate }: { dados: DadosRenovacao; ate: string }) {
  return (
    <section
      aria-labelledby="titulo-aviso-regularizar"
      data-testid="aviso-regularizar"
      className="space-y-3 rounded-2xl border-2 border-amber-700 bg-amber-50 p-4 text-amber-950 sm:p-5"
    >
      <h2 id="titulo-aviso-regularizar" className="text-lg font-semibold">
        Seu plano venceu: regularize até {dm(ate)}
      </h2>
      <p>
        O pagamento do {dados.planoNome} ({dm(dados.validoAte)}) não foi confirmado. Até {dm(ate)} tudo continua funcionando; depois,
        os itens acima do limite do plano Grátis ficam bloqueados (nada é apagado).
      </p>
      <JanelaRenovacao tom="regularizar" dados={dados} classeBotao={`${classeBotao} w-full sm:w-auto`}>
        {dados.auto ? "Pagar agora" : "Renovar agora"}
      </JanelaRenovacao>
    </section>
  );
}
