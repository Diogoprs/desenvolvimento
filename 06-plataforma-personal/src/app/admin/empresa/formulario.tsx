"use client";

import { useActionState } from "react";
import { classeBotao, classeCampo, Dica, Erro } from "@/components/ui";
import { useHidratado } from "@/lib/hidratado";
import type { Empresa } from "@/lib/legal/empresa-formato";
import { salvarEmpresa, type EstadoEmpresa } from "./actions";

function Campo({ id, rotulo, valor, erro, dica, ...resto }: {
  id: keyof Empresa; rotulo: string; valor: string; erro?: string; dica?: string;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-medium">{rotulo}</label>
      <input id={id} name={id} defaultValue={valor} className={classeCampo} aria-invalid={!!erro}
        aria-describedby={dica ? `dica-${id}` : undefined} {...resto} />
      {dica && <Dica id={`dica-${id}`}>{dica}</Dica>}
      <Erro texto={erro} />
    </div>
  );
}

export default function FormEmpresa({ empresa }: { empresa: Empresa }) {
  const hidratado = useHidratado();
  const [estado, acao, pendente] = useActionState<EstadoEmpresa, FormData>(salvarEmpresa, {});
  const c = estado.campos ?? {};
  const v: Partial<Empresa> = estado.valores ?? {};
  return (
    <form action={acao} noValidate data-hidratado={String(hidratado)} className="space-y-4 rounded-xl border border-zinc-300 bg-white p-4 sm:p-5">
      <Campo id="razaoSocial" rotulo="Razão social" valor={v.razaoSocial ?? empresa.razaoSocial} erro={c.razaoSocial} maxLength={200} />
      <Campo id="cnpj" rotulo="CNPJ" valor={v.cnpj ?? empresa.cnpj} erro={c.cnpj} inputMode="numeric" maxLength={18} />
      <Campo id="endereco" rotulo="Endereço" valor={v.endereco ?? empresa.endereco} erro={c.endereco} maxLength={300}
        dica="Endereço completo da sede (rua, número, bairro, cidade, UF e CEP). Vazio aparece como [a preencher]." />
      <Campo id="emailEncarregado" rotulo="E-mail do encarregado" valor={v.emailEncarregado ?? empresa.emailEncarregado} erro={c.emailEncarregado}
        type="email" maxLength={200} dica="Contato do encarregado de dados (DPO) para os pedidos da LGPD. Aparece nas páginas legais e no rodapé." />
      <Campo id="desenvolvidoPor" rotulo="Desenvolvido por" valor={v.desenvolvidoPor ?? empresa.desenvolvidoPor} erro={c.desenvolvidoPor} maxLength={200}
        dica={'Aparece no rodapé: "Desenvolvido por ...".'} />
      <Erro texto={estado.erro} />
      {estado.ok && <p role="status" className="text-sm font-medium text-emerald-800">{estado.ok}</p>}
      <button type="submit" disabled={pendente || !hidratado} className={classeBotao}>
        {pendente ? "Salvando..." : "Salvar dados da empresa"}
      </button>
    </form>
  );
}
