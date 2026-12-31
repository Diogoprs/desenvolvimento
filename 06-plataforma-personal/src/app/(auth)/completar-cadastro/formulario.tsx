"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { completarCadastro, type EstadoForm } from "../cadastro/actions";
import { classeBotao, classeCampo, Erro } from "@/components/ui";
import { mascararCpf } from "@/lib/validacao/cadastro";
import { useHidratado } from "@/lib/hidratado";

export default function FormularioCompletar({ nome, erro }: { nome: string; erro?: string }) {
  const hidratado = useHidratado();
  const [estado, acao, pendente] = useActionState<EstadoForm, FormData>(completarCadastro, {});
  const [cpf, setCpf] = useState("");
  const campos = estado.campos ?? {};
  return (
    <form action={acao} data-hidratado={String(hidratado)} className="space-y-4">
      <div className="space-y-1">
        <label htmlFor="nome" className="font-medium">Nome</label>
        <input id="nome" name="nome" defaultValue={nome} autoComplete="name" className={classeCampo} />
        <Erro texto={campos.nome} />
      </div>
      <div className="space-y-1">
        <label htmlFor="cpf" className="font-medium">CPF</label>
        <input
          id="cpf" name="cpf" inputMode="numeric" value={cpf}
          onChange={(e) => setCpf(mascararCpf(e.target.value))}
          className={classeCampo}
        />
        <Erro texto={campos.cpf} />
      </div>
      <div className="space-y-1">
        <div className="flex items-start gap-2">
          <input id="aceite" name="aceite" type="checkbox" className="mt-1" />
          <label htmlFor="aceite">Li e aceito os termos de uso e a política de privacidade</label>
        </div>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link href="/termos" target="_blank" className="underline">Ler os Termos de Uso</Link>
          <Link href="/privacidade" target="_blank" className="underline">Ler a Política de Privacidade</Link>
        </p>
        <Erro texto={campos.aceite} />
      </div>
      <Erro texto={estado.erro ?? erro} />
      <button type="submit" disabled={pendente} className={classeBotao}>
        {pendente ? "Salvando..." : "Concluir cadastro"}
      </button>
    </form>
  );
}
