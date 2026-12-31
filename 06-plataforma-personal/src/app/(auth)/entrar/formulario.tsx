"use client";

import { useActionState } from "react";
import { entrar, type EstadoEntrada } from "./actions";
import { classeBotao, classeCampo, Erro } from "@/components/ui";
import { useHidratado } from "@/lib/hidratado";

export default function FormularioEntrar({ volta }: { volta: string }) {
  const hidratado = useHidratado();
  const [estado, acao, pendente] = useActionState<EstadoEntrada, FormData>(entrar, {});
  return (
    <form action={acao} data-hidratado={String(hidratado)} className="space-y-4">
      <input type="hidden" name="volta" value={volta} />
      <div className="space-y-1">
        <label htmlFor="email" className="font-medium">E-mail</label>
        <input id="email" name="email" type="email" autoComplete="email" required className={classeCampo} />
      </div>
      <div className="space-y-1">
        <label htmlFor="senha" className="font-medium">Senha</label>
        <input id="senha" name="senha" type="password" autoComplete="current-password" required className={classeCampo} />
      </div>
      <Erro texto={estado.erro} />
      <button type="submit" disabled={pendente} className={classeBotao}>
        {pendente ? "Entrando..." : "Entrar"}
      </button>
    </form>
  );
}
