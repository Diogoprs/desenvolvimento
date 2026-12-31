"use client";

import { useState, useTransition } from "react";
import SituacaoCadastro from "@/components/perfil/situacao-cadastro";
import { classeBotao, classeBotaoSecundario, Dica, Erro } from "@/components/ui";
import { useHidratado } from "@/lib/hidratado";
import { desativado, paginaNoAr, type DadosSituacao } from "@/lib/perfil/situacao";
import { despublicarPerfil, enviarParaAnalise, publicarPerfil } from "./actions";

export default function Publicacao({
  faltando, percentual, situacao, temNomeELink, slug, host,
}: {
  faltando: string[];
  percentual: number;
  situacao: DadosSituacao;
  temNomeELink: boolean;
  slug: string | null;
  host: string;
}) {
  const hidratado = useHidratado();
  const [erro, setErro] = useState("");
  const [pendente, comecar] = useTransition();

  function rodar(acao: typeof publicarPerfil) {
    setErro("");
    comecar(async () => {
      const r = await acao();
      if (r.erro) setErro(r.erro);
    });
  }

  const noAr = paginaNoAr(situacao);
  const bloqueado = desativado(situacao);
  const emAnalise = situacao.situacao_cadastro === "em_analise";
  const incompleto = faltando.length > 0;
  // Em análise, a página fica fora do ar e só o administrador aprova: nem Publicar, nem reenviar.
  // Publicar: ativo e fora do ar (desabilitado se incompleto).
  const mostrarPublicar = !bloqueado && !emAnalise && !noAr;
  // Análise: incompleto (ativo e fora do ar) ou desativado.
  const podeEnviarParaAnalise = !emAnalise && !noAr && (incompleto || bloqueado);

  return (
    <section data-hidratado={String(hidratado)} aria-labelledby="titulo-publicacao" className="space-y-4 rounded-xl border border-zinc-300 p-4">
      <h2 id="titulo-publicacao" className="text-xl font-semibold">Publicação</h2>
      <SituacaoCadastro dados={situacao} />
      <div>
        <div className="flex justify-between text-sm">
          <span>Perfil completo</span>
          <span>{percentual}%</span>
        </div>
        <div role="progressbar" aria-valuenow={percentual} aria-valuemin={0} aria-valuemax={100} aria-label="Perfil completo" className="mt-1 h-2 rounded-full bg-zinc-200">
          <div className="h-2 rounded-full bg-zinc-900" style={{ width: `${percentual}%` }} />
        </div>
      </div>

      {noAr && (
        <div className="space-y-2">
          <p className="font-medium text-green-800">Seu perfil está no ar</p>
          {slug && (
            <a href={`/${slug}`} className="break-all underline" target="_blank" rel="noreferrer">
              {host}/{slug}
            </a>
          )}
          <div>
            <button type="button" onClick={() => rodar(despublicarPerfil)} disabled={pendente} className={classeBotaoSecundario}>
              Tirar do ar
            </button>
          </div>
        </div>
      )}

      {!noAr && (
        <div className="space-y-3">
          {incompleto && (
            <div>
              <p className="text-sm font-medium">Falta completar:</p>
              <ul data-testid="lista-faltando" className="mt-1 list-disc space-y-1 pl-5 text-sm">
                {faltando.map((f) => <li key={f}>{f}</li>)}
              </ul>
            </div>
          )}
          {(mostrarPublicar || podeEnviarParaAnalise) && (
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {mostrarPublicar && (
                <button
                  type="button" onClick={() => rodar(publicarPerfil)}
                  disabled={pendente || incompleto}
                  className={`${classeBotao} w-full sm:w-auto`}
                >
                  Publicar
                </button>
              )}
              {podeEnviarParaAnalise && (
                <button
                  type="button" onClick={() => rodar(enviarParaAnalise)}
                  disabled={pendente || !temNomeELink}
                  aria-describedby="dica-analise"
                  className={`${bloqueado ? classeBotao : classeBotaoSecundario} w-full sm:w-auto`}
                >
                  Enviar para análise
                </button>
              )}
            </div>
          )}
          {podeEnviarParaAnalise && (
            <Dica id="dica-analise">
              {!temNomeELink
                ? "Para enviar para análise, preencha pelo menos o nome e o link do perfil."
                : bloqueado
                  ? "Corrigiu o que foi pedido? Envie para análise: sua página continua fora do ar até o administrador aprovar."
                  : "Ainda falta algo? Envie para análise: sua página aparece depois que o administrador aprovar. Enquanto isso, o painel continua liberado, menos a Agenda."}
            </Dica>
          )}
          {emAnalise && (
            <Dica>
              {incompleto
                ? "Pedido enviado. Sua página aparece depois que o administrador aprovar. Enquanto isso, continue completando o perfil, o CREF e o resto do painel."
                : "Pedido enviado e perfil completo. Sua página aparece assim que o administrador aprovar."}
            </Dica>
          )}
        </div>
      )}
      <Erro texto={erro} />
    </section>
  );
}
