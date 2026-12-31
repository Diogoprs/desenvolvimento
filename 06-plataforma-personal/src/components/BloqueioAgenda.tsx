import Link from "next/link";
import type { BloqueioAgenda as Dados } from "@/lib/perfil/bloqueio";

// Onde o personal resolve cada item que falta (rótulos de src/lib/perfil/completo.ts).
function destino(rotulo: string): string {
  if (rotulo === "CREF") return "/painel/cref";
  if (rotulo === "Pelo menos 1 tipo de treino") return "/painel/treinos";
  return "/painel/perfil";
}

/** Aviso da Agenda enquanto o cadastro não está aprovado (em análise ou desativado), com o que falta. */
export default function BloqueioAgenda({ situacao, faltando, motivo }: Dados) {
  return (
    <section
      role="status"
      aria-labelledby="t-bloqueio"
      data-testid="bloqueio-agenda"
      className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950"
    >
      <h2 id="t-bloqueio" className="text-lg font-semibold">Disponível depois que o administrador aprovar seu cadastro</h2>
      {situacao === "em_analise" ? (
        <p>
          Seu cadastro está em análise. Enquanto isso, sua página não aparece para ninguém e a Agenda fica bloqueada.
          O resto do painel (perfil, CREF, fotos, treinos, academias e alunos) está liberado para você preencher.
        </p>
      ) : (
        <div className="space-y-1">
          <p>
            Seu cadastro está desativado: a página está fora do ar e a Agenda fica bloqueada. Corrija o que foi pedido e
            envie para análise no <Link href="/painel/perfil" className="underline underline-offset-2">seu perfil</Link>.
          </p>
          {motivo && (
            <p className="text-sm">
              <span className="font-medium">Motivo: </span>
              <span className="break-words">{motivo}</span>
            </p>
          )}
        </div>
      )}
      {faltando.length > 0 && (
        <div className="space-y-1">
          <p className="font-medium">Para agilizar a aprovação, complete o que falta:</p>
          <ul className="list-disc space-y-1 pl-5">
            {faltando.map((f) => (
              <li key={f}>
                <Link href={destino(f)} className="underline underline-offset-2">{f}</Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
