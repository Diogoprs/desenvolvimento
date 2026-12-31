import Link from "next/link";
import { classeBotaoSecundario } from "@/components/ui";

/** Aparece quando o personal usou todo o limite do plano. */
export default function AvisoLimite({ item, usado, limite }: { item: string; usado: number; limite: number }) {
  if (usado < limite) return null;
  return (
    <div role="status" className="space-y-2 rounded-xl border border-amber-700 bg-amber-50 p-4">
      <p className="font-medium">
        {item === "alteracoes" ? "Você chegou ao limite de alterações de agenda deste mês." : "Você chegou ao limite do seu plano."}
      </p>
      <Link href="/painel/plano" className={`${classeBotaoSecundario} inline-block`}>Ver planos</Link>
    </div>
  );
}
