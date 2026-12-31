"use client";

import { useActionState } from "react";
import { classeBotao, classeCampo, Erro } from "@/components/ui";
import { useHidratado } from "@/lib/hidratado";
import { MSG } from "@/lib/validacao/cadastro";
import { pedirLinkDeSenha, type EstadoEsqueci } from "./actions";

export default function FormularioEsqueciSenha() {
  const hidratado = useHidratado();
  const [estado, acao, pendente] = useActionState<EstadoEsqueci, FormData>(pedirLinkDeSenha, {});
  return (
    <form action={acao} data-hidratado={String(hidratado)} className="space-y-4">
      <div className="space-y-1">
        <label htmlFor="email" className="font-medium">E-mail da sua conta</label>
        <input id="email" name="email" type="email" autoComplete="email" required className={classeCampo} />
      </div>
      <Erro texto={estado.erro} />
      {estado.enviado && <p role="status" data-testid="resposta-esqueci">{MSG.esqueci}</p>}
      <button type="submit" disabled={pendente || !hidratado} className={classeBotao}>
        {pendente ? "Enviando..." : "Enviar o link"}
      </button>
    </form>
  );
}
