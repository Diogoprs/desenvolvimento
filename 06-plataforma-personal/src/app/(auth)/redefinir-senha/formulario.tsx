"use client";

import { useActionState } from "react";
import { classeBotao, classeCampo, Erro } from "@/components/ui";
import { useHidratado } from "@/lib/hidratado";
import { redefinirSenha, type EstadoRedefinir } from "./actions";

export default function FormularioRedefinir() {
  const hidratado = useHidratado();
  const [estado, acao, pendente] = useActionState<EstadoRedefinir, FormData>(redefinirSenha, {});
  return (
    <form action={acao} data-hidratado={String(hidratado)} className="space-y-4">
      <div className="space-y-1">
        <label htmlFor="senha" className="font-medium">Nova senha</label>
        <input id="senha" name="senha" type="password" autoComplete="new-password" className={classeCampo} />
        <Erro texto={estado.campos?.senha} />
      </div>
      <div className="space-y-1">
        <label htmlFor="confirmacao" className="font-medium">Repita a nova senha</label>
        <input id="confirmacao" name="confirmacao" type="password" autoComplete="new-password" className={classeCampo} />
        <Erro texto={estado.campos?.confirmacao} />
      </div>
      <Erro texto={estado.erro} />
      <button type="submit" disabled={pendente || !hidratado} className={classeBotao}>
        {pendente ? "Salvando..." : "Criar nova senha"}
      </button>
    </form>
  );
}
