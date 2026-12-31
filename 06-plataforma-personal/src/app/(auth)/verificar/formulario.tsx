"use client";

import { useActionState } from "react";
import { classeBotao, classeBotaoSecundario, classeCampo, Dica, Erro } from "@/components/ui";
import { useHidratado } from "@/lib/hidratado";
import { confirmarCodigo, reenviarCodigo, sairDaVerificacao, type EstadoVerificar } from "./actions";

export default function FormularioVerificar({ volta }: { volta: string }) {
  const hidratado = useHidratado();
  const [estado, acao, pendente] = useActionState<EstadoVerificar, FormData>(confirmarCodigo, {});
  const [envio, reenviar, enviando] = useActionState<EstadoVerificar>(reenviarCodigo, {});
  return (
    <div data-hidratado={String(hidratado)} className="space-y-6">
      <form action={acao} className="space-y-4">
        <input type="hidden" name="volta" value={volta} />
        <div className="space-y-1">
          <label htmlFor="codigo" className="font-medium">Código de 6 dígitos</label>
          <input
            id="codigo" name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={7}
            required className={`${classeCampo} font-mono text-lg tracking-widest`} aria-invalid={!!estado.erro}
          />
        </div>
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" name="confiar" className="size-5" />
          <span>Confiar neste aparelho por 30 dias</span>
        </label>
        <Dica>Neste aparelho, o código não será pedido por 30 dias. Não marque em computador público ou de outra pessoa.</Dica>
        <Erro texto={estado.erro} />
        <button type="submit" disabled={pendente || !hidratado} className={classeBotao}>
          {pendente ? "Conferindo..." : "Confirmar"}
        </button>
      </form>

      <form action={reenviar} className="space-y-2">
        <p className="text-sm text-zinc-700">Não recebeu? Confira a caixa de spam. Você pode pedir outro código depois de 60 segundos.</p>
        <Erro texto={envio.erro} />
        {envio.ok && <p role="status" className="text-sm font-medium text-emerald-800">{envio.ok}</p>}
        <button type="submit" disabled={enviando || !hidratado} className={classeBotaoSecundario}>
          {enviando ? "Enviando..." : "Enviar novo código"}
        </button>
      </form>

      <form action={sairDaVerificacao}>
        <button type="submit" disabled={!hidratado} className="min-h-11 text-sm font-medium underline underline-offset-2">
          Sair e entrar com outra conta
        </button>
      </form>
    </div>
  );
}
