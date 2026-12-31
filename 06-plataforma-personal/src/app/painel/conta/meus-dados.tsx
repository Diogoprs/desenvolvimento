"use client";

import Link from "next/link";
import { useActionState } from "react";
import { classeBotao, classeBotaoSecundario, classeCampo, Dica, Erro } from "@/components/ui";
import { ANOS_GUARDA } from "@/lib/conta/encerrar";
import { useHidratado } from "@/lib/hidratado";
import { fazerPedidoEncarregado, type EstadoConta } from "./actions";

export type PedidoEncarregado = {
  id: string;
  texto: string;
  /** DD/MM/AAAA */
  criadoEm: string;
  prazo: string;
  respondido: boolean;
  respondidoEm: string | null;
  resposta: string | null;
};

const CORRIGIR = [
  { href: "#t-dados", rotulo: "Nome (nesta página)" },
  { href: "/painel/perfil", rotulo: "Perfil e página pública" },
  { href: "/painel/cref", rotulo: "CREF" },
  { href: "/painel/fotos", rotulo: "Fotos" },
  { href: "/painel/alunos", rotulo: "Alunos" },
  { href: "/painel/agenda", rotulo: "Agenda" },
  { href: "/painel/treinos", rotulo: "Treinos" },
  { href: "/painel/academias", rotulo: "Academias" },
];

const subtitulo = "text-lg font-semibold";

export default function MeusDados({ pedidos, emailEncarregado }: { pedidos: PedidoEncarregado[]; emailEncarregado: string }) {
  const hidratado = useHidratado();
  const [estado, acao, pendente] = useActionState<EstadoConta, FormData>(fazerPedidoEncarregado, {});

  return (
    <section aria-labelledby="t-meus-dados" className="space-y-5 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
      <div className="space-y-1">
        <h2 id="t-meus-dados" className="text-xl font-semibold">Meus dados (LGPD)</h2>
        <p className="text-zinc-600">
          Seus direitos como titular dos dados, explicados na{" "}
          <Link href="/privacidade#direitos" className="underline underline-offset-2">Política de Privacidade</Link>.
        </p>
      </div>

      <div className="space-y-2">
        <h3 className={subtitulo}>Baixar meus dados</h3>
        <p>Um arquivo com os dados guardados da sua conta: perfil, CREF (sem a foto da carteira), fotos, treinos, academias, alunos, agenda, plano e pagamentos.</p>
        {/* Link comum (não um botão): o navegador baixa o arquivo. */}
        <a href="/painel/conta/meus-dados" download className={`${classeBotaoSecundario} inline-flex items-center`}>
          Baixar meus dados
        </a>
      </div>

      <div className="space-y-2">
        <h3 className={subtitulo}>Corrigir</h3>
        <p>A maior parte você corrige direto no painel:</p>
        <ul className="flex flex-wrap gap-2" aria-label="Onde corrigir">
          {CORRIGIR.map((c) => (
            <li key={c.href}>
              <Link href={c.href} className="inline-flex min-h-11 items-center rounded-lg border border-zinc-300 px-3 hover:bg-zinc-50">
                {c.rotulo}
              </Link>
            </li>
          ))}
        </ul>
        <Dica>O CPF e o e-mail de acesso não mudam por aqui: para corrigir, faça um pedido ao encarregado abaixo.</Dica>
      </div>

      <div className="space-y-2">
        <h3 className={subtitulo}>Retirar consentimento e excluir</h3>
        <p>
          Retirar o consentimento e pedir a exclusão é feito encerrando a conta: o acesso é desligado e a página sai do ar na hora.
          Os dados ficam guardados por {ANOS_GUARDA} anos, com acesso restrito, como pede a lei, e depois são apagados automaticamente.
        </p>
        <a href="#t-encerrar" className="inline-flex min-h-11 items-center font-medium text-red-800 underline underline-offset-2">
          Ir para Encerrar minha conta
        </a>
      </div>

      <div className="space-y-3">
        <h3 className={subtitulo}>Fazer um pedido ao encarregado</h3>
        <p>
          Para qualquer outro pedido sobre os seus dados (acesso, correção, portabilidade, informação sobre compartilhamento, revisão
          de decisão automática). Respondemos em até 15 dias. Também dá para escrever para <strong className="break-all">{emailEncarregado}</strong>.
        </p>
        <form action={acao} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="pedido" className="font-medium">Seu pedido</label>
            <textarea
              id="pedido"
              name="pedido"
              rows={4}
              maxLength={2000}
              className={classeCampo}
              aria-invalid={!!estado.campos?.pedido}
              aria-describedby="dica-pedido"
            />
            <Dica id="dica-pedido">Não escreva senhas. Até 2.000 letras.</Dica>
            <Erro texto={estado.campos?.pedido} />
          </div>
          <Erro texto={estado.erro} />
          <p role="status" className="text-sm font-medium text-emerald-800">{estado.ok ?? ""}</p>
          <button type="submit" disabled={pendente || !hidratado} className={classeBotao}>
            {pendente ? "Enviando..." : "Enviar pedido"}
          </button>
        </form>

        {pedidos.length > 0 && (
          <div className="space-y-2">
            <h4 className="font-semibold">Seus pedidos</h4>
            <ul className="space-y-2">
              {pedidos.map((p) => (
                <li key={p.id} data-testid="meu-pedido" className="space-y-1 rounded-lg border border-zinc-200 p-3">
                  <p className="text-sm text-zinc-600">
                    Enviado em {p.criadoEm} ·{" "}
                    {p.respondido ? (
                      <span className="font-medium text-emerald-800">Respondido em {p.respondidoEm}</span>
                    ) : (
                      <span className="font-medium">Aberto · resposta até {p.prazo}</span>
                    )}
                  </p>
                  <p className="whitespace-pre-wrap break-words">{p.texto}</p>
                  {p.resposta && (
                    <p className="whitespace-pre-wrap break-words rounded bg-zinc-50 p-2">
                      <strong>Resposta:</strong> {p.resposta}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
