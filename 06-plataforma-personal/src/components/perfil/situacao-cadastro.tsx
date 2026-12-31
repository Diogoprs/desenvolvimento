import { etiquetaSituacao, type DadosSituacao, type Tom } from "@/lib/perfil/situacao";

// Etiqueta da situação do cadastro, usada no Início e no Perfil.
// Cores com contraste AA no texto; o ícone repete o sentido para quem não distingue as cores.
const ESTILO: Record<Tom, { caixa: string; ponto: string }> = {
  ok: { caixa: "border-emerald-300 bg-emerald-50 text-emerald-950", ponto: "bg-emerald-600" },
  aviso: { caixa: "border-amber-300 bg-amber-50 text-amber-950", ponto: "bg-amber-500" },
  erro: { caixa: "border-red-300 bg-red-50 text-red-950", ponto: "bg-red-600" },
  neutro: { caixa: "border-zinc-300 bg-zinc-50 text-zinc-900", ponto: "bg-zinc-500" },
};

export default function SituacaoCadastro({ dados }: { dados: DadosSituacao }) {
  const e = etiquetaSituacao(dados);
  const estilo = ESTILO[e.tom];
  return (
    <div className={`space-y-1 rounded-xl border p-3 ${estilo.caixa}`} data-tom={e.tom}>
      <p className="flex items-center gap-2 font-semibold">
        <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${estilo.ponto}`} />
        <span data-testid="situacao-cadastro">{e.texto}</span>
      </p>
      <p className="text-sm">{e.explicacao}</p>
      {e.motivo && (
        <p className="text-sm">
          <span className="font-medium">Motivo: </span>
          <span data-testid="situacao-motivo" className="break-words">{e.motivo}</span>
        </p>
      )}
    </div>
  );
}
