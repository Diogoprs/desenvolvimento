"use client";

import Link from "next/link";
import { useState } from "react";
import { criarClienteNavegador } from "@/lib/supabase/browser";
import { classeBotao, classeCampo, Erro } from "@/components/ui";
import { mensagemDeErro } from "@/lib/erros";
import { esquemaCadastro, mascararCpf } from "@/lib/validacao/cadastro";
import { useHidratado } from "@/lib/hidratado";
import { aceitesAtuais } from "@/lib/legal/documentos";
import BotaoGoogle from "@/components/BotaoGoogle";
import { verificarContaEncerrada } from "./actions";

export default function FormularioCadastro() {
  const hidratado = useHidratado();
  const [cpf, setCpf] = useState("");
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erroGeral, setErroGeral] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [emailEnviado, setEmailEnviado] = useState("");

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErroGeral("");
    const f = new FormData(e.currentTarget);
    const r = esquemaCadastro.safeParse({
      nome: String(f.get("nome") ?? ""),
      email: String(f.get("email") ?? ""),
      senha: String(f.get("senha") ?? ""),
      cpf: String(f.get("cpf") ?? ""),
      aceite: f.get("aceite") === "on",
    });
    if (!r.success) {
      const campos: Record<string, string> = {};
      for (const i of r.error.issues) campos[String(i.path[0])] ??= i.message;
      setErros(campos);
      return;
    }
    setErros({});
    setEnviando(true);
    // E-mail ou CPF de conta encerrada: avisa antes de criar outro login.
    const encerrada = await verificarContaEncerrada(r.data.email, r.data.cpf).catch(() => ({ erro: undefined }));
    if (encerrada.erro) {
      setEnviando(false);
      return setErroGeral(encerrada.erro);
    }
    const base = process.env.NEXT_PUBLIC_SITE_URL ?? window.location.origin;
    const { data, error } = await criarClienteNavegador().auth.signUp({
      email: r.data.email,
      password: r.data.senha,
      options: {
        emailRedirectTo: `${base}/auth/callback`,
        // aceites: versões dos Termos e da Privacidade que a pessoa aceitou (o callback grava).
        data: { nome: r.data.nome, cpf: r.data.cpf, aceite: true, aceites: aceitesAtuais() },
      },
    });
    setEnviando(false);
    if (error) return setErroGeral(mensagemDeErro(error));
    // Com a confirmação de e-mail ligada, um e-mail já usado volta sem identidades.
    if (data.user && data.user.identities?.length === 0) {
      return setErroGeral(mensagemDeErro("User already registered"));
    }
    setEmailEnviado(r.data.email);
  }

  if (emailEnviado) {
    return (
      <div className="space-y-2">
        <h2 className="text-xl font-semibold">Confirme seu e-mail</h2>
        <p>
          Enviamos um link para <strong>{emailEnviado}</strong>. Abra o e-mail e clique no link
          para terminar o cadastro.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
    <form onSubmit={enviar} data-hidratado={String(hidratado)} noValidate className="space-y-4">
      <div className="space-y-1">
        <label htmlFor="nome" className="font-medium">Nome</label>
        <input id="nome" name="nome" autoComplete="name" className={classeCampo} />
        <Erro texto={erros.nome} />
      </div>
      <div className="space-y-1">
        <label htmlFor="email" className="font-medium">E-mail</label>
        <input id="email" name="email" type="email" autoComplete="email" className={classeCampo} />
        <Erro texto={erros.email} />
      </div>
      <div className="space-y-1">
        <label htmlFor="senha" className="font-medium">Senha</label>
        <input id="senha" name="senha" type="password" autoComplete="new-password" className={classeCampo} />
        <Erro texto={erros.senha} />
      </div>
      <div className="space-y-1">
        <label htmlFor="cpf" className="font-medium">CPF</label>
        <input
          id="cpf" name="cpf" inputMode="numeric" value={cpf}
          onChange={(e) => setCpf(mascararCpf(e.target.value))}
          className={classeCampo}
        />
        <Erro texto={erros.cpf} />
      </div>
      <div className="space-y-1">
        <div className="flex items-start gap-2">
          <input id="aceite" name="aceite" type="checkbox" className="mt-1" />
          <label htmlFor="aceite">
            Li e aceito os termos de uso e a política de privacidade
          </label>
        </div>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link href="/termos" target="_blank" className="underline">Ler os Termos de Uso</Link>
          <Link href="/privacidade" target="_blank" className="underline">Ler a Política de Privacidade</Link>
        </p>
        <Erro texto={erros.aceite} />
      </div>
      <Erro texto={erroGeral} />
      <button type="submit" disabled={enviando} className={classeBotao}>
        {enviando ? "Criando..." : "Criar conta"}
      </button>
    </form>
    <p className="text-center text-sm text-zinc-600">ou</p>
    <div className="space-y-2">
      <BotaoGoogle rotulo="Cadastrar com Google" />
      <p className="text-sm text-zinc-600">Com o Google, você informa o CPF e aceita os termos no passo seguinte.</p>
    </div>
    </div>
  );
}
