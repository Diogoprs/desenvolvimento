import AvisoRegularizar from "@/components/AvisoRegularizar";
import { carregarDadosPainel } from "@/lib/painel/dados";

/** Mostra o aviso de regularização só nos 3 dias depois do vencimento sem pagamento. */
export default async function AvisoRegularizarServidor() {
  const { situacao, renovacao } = await carregarDadosPainel();
  if (situacao.tipo !== "regularizar" || !renovacao) return null;
  return <AvisoRegularizar dados={renovacao} ate={situacao.ate} />;
}
