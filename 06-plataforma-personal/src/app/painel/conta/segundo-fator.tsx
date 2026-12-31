"use client";

import { useActionState, useState } from "react";
import { classeBotao, classeBotaoSecundario, classeCampo, Dica, Erro } from "@/components/ui";
import {
  confirmarLigar, desligarVerificacao, pedirCodigoLigar, sairDeTodos, type EstadoSegundoFator,
} from "./segundo-fator-actions";

const cartao = "space-y-4 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5";

function Ok({ texto }: { texto?: string }) {
  return <p role="status" className="text-sm font-medium text-emerald-800">{texto ?? ""}</p>;
}

/** Seção de Minha conta: verificação em duas etapas por e-mail e sair de todos os aparelhos. */
export default function SegundoFator({ ligado, ligadoEm, emailMascarado, caixaTeste }: {
  ligado: boolean;
  ligadoEm: string | null;
  emailMascarado: string;
  /** Só no desenvolvimento (DEV_FERRAMENTAS=1): último código enviado para ligar. */
  caixaTeste?: string | null;
}) {
  const [ePedir, pedir, pPedir] = useActionState<EstadoSegundoFator>(pedirCodigoLigar, {});
  const [eConfirmar, confirmar, pConfirmar] = useActionState<EstadoSegundoFator, FormData>(confirmarLigar, {});
  const [eDesligar, desligar, pDesligar] = useActionState<EstadoSegundoFator>(desligarVerificacao, {});
  const [confirmandoDesligar, setConfirmandoDesligar] = useState(false);
  const aguardandoCodigo = !ligado && (ePedir.etapa === "codigo" || eConfirmar.etapa === "codigo");

  return (
    <>
      <section aria-labelledby="t-segundo-fator" data-testid="secao-segundo-fator" className={cartao}>
        <h2 id="t-segundo-fator" className="text-xl font-semibold">Verificação em duas etapas</h2>
        {ligado ? (
          <>
            <p data-testid="segundo-fator-situacao" className="font-medium text-emerald-800">
              Ligada{ligadoEm ? ` desde ${ligadoEm}` : ""}.
            </p>
            <p className="text-zinc-700">
              Ao entrar, depois da senha, pedimos um código de 6 dígitos enviado para {emailMascarado}. Num aparelho
              marcado como confiável, o código não é pedido por 30 dias.
            </p>
            <Ok texto={eConfirmar.ok ?? eDesligar.ok} />
            <Erro texto={eDesligar.erro} />
            {!confirmandoDesligar ? (
              <button type="button" onClick={() => setConfirmandoDesligar(true)} className={classeBotaoSecundario}>
                Desligar verificação
              </button>
            ) : (
              <form action={desligar} className="space-y-2 rounded-lg bg-zinc-50 p-3">
                <p>Sem a verificação, só a senha protege a sua conta. Desligar mesmo assim?</p>
                <div className="flex flex-wrap gap-2">
                  <button type="submit" disabled={pDesligar} className={classeBotao}>
                    {pDesligar ? "Desligando..." : "Confirmar e desligar"}
                  </button>
                  <button type="button" onClick={() => setConfirmandoDesligar(false)} className={classeBotaoSecundario}>Cancelar</button>
                </div>
              </form>
            )}
          </>
        ) : (
          <>
            <p data-testid="segundo-fator-situacao" className="font-medium">Desligada.</p>
            <p className="text-zinc-700">
              <strong>Recomendamos ligar.</strong> Com a verificação ligada, além da senha pedimos um código enviado
              para o seu e-mail ({emailMascarado}) ao entrar. Assim, mesmo quem descobrir a sua senha não entra na sua conta.
            </p>
            <Ok texto={eDesligar.ok} />
            {!aguardandoCodigo ? (
              <form action={pedir} className="space-y-2">
                <Erro texto={ePedir.erro} />
                <button type="submit" disabled={pPedir} className={classeBotao}>
                  {pPedir ? "Enviando..." : "Ligar verificação"}
                </button>
              </form>
            ) : (
              <>
                <Ok texto={ePedir.ok} />
                {caixaTeste && (
                  <aside data-testid="caixa-teste" aria-label="Caixa de teste" className="rounded-lg border border-dashed border-amber-500 bg-amber-50 p-3 text-sm">
                    Caixa de teste (só no desenvolvimento): <span data-testid="codigo-teste" className="font-mono font-bold tracking-widest">{caixaTeste}</span>
                  </aside>
                )}
                <Erro texto={ePedir.erro} />
                <form action={confirmar} className="space-y-3">
                  <div className="space-y-1">
                    <label htmlFor="codigo-ligar" className="font-medium">Código de 6 dígitos</label>
                    <input id="codigo-ligar" name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={7}
                      required className={`${classeCampo} font-mono text-lg tracking-widest`} aria-invalid={!!eConfirmar.erro} />
                    <Dica>O código vale por 10 minutos. A verificação só liga depois de confirmar.</Dica>
                  </div>
                  <Erro texto={eConfirmar.erro} />
                  <div className="flex flex-wrap gap-2">
                    <button type="submit" disabled={pConfirmar} className={classeBotao}>
                      {pConfirmar ? "Conferindo..." : "Confirmar e ligar"}
                    </button>
                  </div>
                </form>
                <form action={pedir}>
                  <button type="submit" disabled={pPedir} className="min-h-11 text-sm font-medium underline underline-offset-2">
                    Enviar novo código
                  </button>
                </form>
              </>
            )}
          </>
        )}
      </section>

      <section aria-labelledby="t-sair-todos" className={cartao}>
        <h2 id="t-sair-todos" className="text-xl font-semibold">Sair de todos os aparelhos</h2>
        <p className="text-zinc-600">
          Encerra a sessão em todos os aparelhos (inclusive este) e deixa de confiar nos aparelhos marcados na
          verificação em duas etapas. Use se perdeu um celular ou entrou num computador de outra pessoa.
        </p>
        <form action={sairDeTodos}>
          <button type="submit" className={classeBotaoSecundario}>Sair de todos os aparelhos</button>
        </form>
      </section>
    </>
  );
}
