"use client";

import { useActionState, useState } from "react";
import { classeBotao, classeBotaoSecundario, classeCampo, Dica, Erro } from "@/components/ui";
import { ANOS_GUARDA, PALAVRA_ENCERRAR } from "@/lib/conta/encerrar";
import { useHidratado } from "@/lib/hidratado";
import { encerrarConta, sair, salvarNome, trocarSenha, type EstadoConta } from "./actions";

const cartao = "space-y-4 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5";

const AVISO_GOOGLE =
  "Sua conta entra com o Google. Por segurança, isto só vale até 10 minutos depois de entrar: se já passou, saia e entre de novo com o Google.";

function Ok({ texto }: { texto?: string }) {
  return (
    <p role="status" className="text-sm font-medium text-emerald-800">
      {texto ?? ""}
    </p>
  );
}

export default function FormulariosConta({
  nome,
  email,
  cpfOculto,
  temSenha,
  antesDeEncerrar,
  depoisDaSenha,
}: {
  nome: string;
  email: string;
  cpfOculto: string;
  /** A conta entra com e-mail e senha (pede a senha atual). Conta só do Google: pede uma entrada recente. */
  temSenha: boolean;
  /** Seção Meus dados (LGPD), logo antes de Encerrar minha conta. */
  antesDeEncerrar?: React.ReactNode;
  /** Verificação em duas etapas e Sair de todos os aparelhos, logo depois de Trocar senha. */
  depoisDaSenha?: React.ReactNode;
}) {
  const hidratado = useHidratado();
  const [eNome, acaoNome, pNome] = useActionState<EstadoConta, FormData>(salvarNome, {});
  const [eSenha, acaoSenha, pSenha] = useActionState<EstadoConta, FormData>(trocarSenha, {});
  const [eEncerrar, acaoEncerrar, pEncerrar] = useActionState<EstadoConta, FormData>(encerrarConta, {});
  const [confirmacao, setConfirmacao] = useState("");
  const confirmado = confirmacao.trim() === PALAVRA_ENCERRAR;

  return (
    <div data-hidratado={String(hidratado)} className="space-y-5">
      <section aria-labelledby="t-dados" className={cartao}>
        <h2 id="t-dados" className="text-xl font-semibold">Seus dados</h2>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-sm text-zinc-600">E-mail de acesso</dt>
            <dd className="font-medium break-all">{email}</dd>
          </div>
          <div>
            <dt className="text-sm text-zinc-600">CPF</dt>
            <dd className="font-medium tabular-nums" data-testid="cpf-mascarado">{cpfOculto}</dd>
          </div>
        </dl>
        <Dica>O CPF não pode ser trocado: ele garante uma conta por pessoa.</Dica>
        <form action={acaoNome} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="nome" className="font-medium">Nome</label>
            <input id="nome" name="nome" defaultValue={nome} autoComplete="name" maxLength={120} className={classeCampo}
              aria-invalid={!!eNome.campos?.nome} />
            <Erro texto={eNome.campos?.nome} />
          </div>
          <Erro texto={eNome.erro} />
          <Ok texto={eNome.ok} />
          <button type="submit" disabled={pNome || !hidratado} className={classeBotao}>
            {pNome ? "Salvando..." : "Salvar nome"}
          </button>
        </form>
      </section>

      <section aria-labelledby="t-senha" className={cartao}>
        <h2 id="t-senha" className="text-xl font-semibold">Trocar senha</h2>
        <form action={acaoSenha} className="space-y-3">
          {temSenha ? (
            <div className="space-y-1">
              <label htmlFor="senha-atual" className="font-medium">Senha atual</label>
              <input id="senha-atual" name="senhaAtual" type="password" autoComplete="current-password" className={classeCampo}
                aria-invalid={!!eSenha.campos?.senhaAtual} />
              <Erro texto={eSenha.campos?.senhaAtual} />
            </div>
          ) : (
            <Dica>{AVISO_GOOGLE}</Dica>
          )}
          <div className="space-y-1">
            <label htmlFor="senha" className="font-medium">Nova senha</label>
            <input id="senha" name="senha" type="password" autoComplete="new-password" className={classeCampo}
              aria-invalid={!!eSenha.campos?.senha} aria-describedby="dica-senha" />
            <Dica id="dica-senha">Pelo menos 8 caracteres. As outras sessões abertas são encerradas.</Dica>
            <Erro texto={eSenha.campos?.senha} />
          </div>
          <div className="space-y-1">
            <label htmlFor="confirmacao-senha" className="font-medium">Repita a nova senha</label>
            <input id="confirmacao-senha" name="confirmacao" type="password" autoComplete="new-password" className={classeCampo}
              aria-invalid={!!eSenha.campos?.confirmacao} />
            <Erro texto={eSenha.campos?.confirmacao} />
          </div>
          <Erro texto={eSenha.erro} />
          <Ok texto={eSenha.ok} />
          <button type="submit" disabled={pSenha || !hidratado} className={classeBotao}>
            {pSenha ? "Salvando..." : "Trocar senha"}
          </button>
        </form>
      </section>

      {depoisDaSenha}

      <section aria-labelledby="t-sair" className={cartao}>
        <h2 id="t-sair" className="text-xl font-semibold">Sair</h2>
        <p className="text-zinc-600">Encerra a sessão neste aparelho.</p>
        <form action={sair}>
          <button type="submit" disabled={!hidratado} className={classeBotaoSecundario}>Sair da conta</button>
        </form>
      </section>

      {antesDeEncerrar}

      <section aria-labelledby="t-encerrar" className="space-y-4 rounded-2xl border-2 border-red-700 bg-white p-4 sm:p-5">
        <h2 id="t-encerrar" className="text-xl font-semibold text-red-800">Encerrar minha conta</h2>
        <p>
          Desliga seu acesso, tira sua página pública do ar e cancela a assinatura, se você tiver uma. Depois de
          encerrar, você não consegue mais entrar.
        </p>
        <p data-testid="aviso-guarda">
          <strong>Seus dados não são apagados na hora.</strong> Perfil, CREF e fotos, alunos, agenda, planos e
          pagamentos ficam guardados por {ANOS_GUARDA} anos, com acesso restrito, como pede a lei, e depois são
          apagados automaticamente. Nesse prazo, o suporte pode reativar a conta se você pedir.
        </p>
        <form action={acaoEncerrar} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="confirmacao-encerrar" className="font-medium">
              Para confirmar, digite {PALAVRA_ENCERRAR}
            </label>
            <input id="confirmacao-encerrar" name="confirmacao" value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)}
              autoComplete="off" autoCapitalize="characters" spellCheck={false} className={classeCampo}
              aria-invalid={!!eEncerrar.campos?.confirmacao} />
            <Erro texto={eEncerrar.campos?.confirmacao} />
          </div>
          {temSenha ? (
            <div className="space-y-1">
              <label htmlFor="senha-atual-encerrar" className="font-medium">Sua senha atual</label>
              <input id="senha-atual-encerrar" name="senhaAtual" type="password" autoComplete="current-password" className={classeCampo}
                aria-invalid={!!eEncerrar.campos?.senhaAtual} />
              <Erro texto={eEncerrar.campos?.senhaAtual} />
            </div>
          ) : (
            <Dica>{AVISO_GOOGLE}</Dica>
          )}
          <Erro texto={eEncerrar.erro} />
          <button
            type="submit"
            disabled={!confirmado || pEncerrar || !hidratado}
            className="min-h-11 rounded-lg bg-red-700 px-6 py-3 font-medium text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
          >
            {pEncerrar ? "Encerrando..." : "Encerrar minha conta"}
          </button>
        </form>
      </section>
    </div>
  );
}
