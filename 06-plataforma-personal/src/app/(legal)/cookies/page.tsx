// AVISO INTERNO (não aparece na página): este texto é um ponto de partida e
// PRECISA DE REVISÃO DE UM ADVOGADO antes do lançamento. Se entrar algum cookie ou script
// não essencial, liste-o aqui, suba a versão em documentos.ts e ligue-o só com podeUsarCookiesNaoEssenciais().
import { PreferenciasCookies } from "@/components/legal/cookies-cliente";
import { DocumentoLegal, Secao } from "@/components/legal/DocumentoLegal";

export const metadata = { title: "Política de Cookies | Treinador e Treinados" };

const th = "border-b border-zinc-300 bg-zinc-50 p-2 align-top font-semibold";
const td = "border-b border-zinc-200 p-2 align-top";

export default function PaginaCookies() {
  return (
    <DocumentoLegal
      id="cookies"
      introducao={
        <p>
          Cookies são pequenos arquivos que o site guarda no seu navegador. Esta Política lista os cookies da
          plataforma <strong>Treinador e Treinados</strong> e explica como escolher.
        </p>
      }
    >
      <Secao id="quais" titulo="1. Cookies que usamos">
        <p>Hoje usamos <strong>somente cookies necessários</strong>, sem os quais o site não funciona:</p>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr>
                <th scope="col" className={th}>Cookie</th>
                <th scope="col" className={th}>Para quê</th>
                <th scope="col" className={th}>Tipo</th>
                <th scope="col" className={th}>Duração</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className={td}><code>sb-…-auth-token</code></td>
                <td className={td}>Sessão de login (Supabase): mantém você conectado ao painel.</td>
                <td className={td}>Necessário</td>
                <td className={td}>Enquanto a sessão estiver ativa; some ao sair.</td>
              </tr>
              <tr>
                <td className={td}><code>sb-…-auth-token-code-verifier</code></td>
                <td className={td}>Segurança do link de confirmação de e-mail e do login com Google.</td>
                <td className={td}>Necessário</td>
                <td className={td}>Alguns minutos, até concluir o login.</td>
              </tr>
              <tr>
                <td className={td}><code>tt_aparelho</code></td>
                <td className={td}>
                  Só se você marcar &quot;Confiar neste aparelho&quot; na verificação em duas etapas: lembra este navegador
                  para não pedir o código a cada entrada. Guarda um código aleatório (o nosso banco guarda só um resumo
                  criptográfico dele) e não pode ser lido por scripts da página (httpOnly).
                </td>
                <td className={td}>Necessário</td>
                <td className={td}>30 dias; deixa de valer antes se você trocar a senha ou sair de todos os aparelhos.</td>
              </tr>
              <tr>
                <td className={td}><code>cookies_escolha</code></td>
                <td className={td}>Guarda a sua escolha no aviso de cookies, para não perguntar de novo.</td>
                <td className={td}>Necessário</td>
                <td className={td}>1 ano.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p>Não usamos cookies de publicidade nem de rastreamento.</p>
      </Secao>

      <Secao id="nao-essenciais" titulo="2. Cookies não essenciais">
        <p>
          Se um dia usarmos cookies não essenciais (por exemplo, para medir o uso do site), eles vão aparecer nesta
          lista e <strong>só serão gravados depois que você clicar em &quot;Aceitar&quot;</strong>. Se você escolher
          &quot;Recusar não essenciais&quot;, só os cookies necessários serão usados.
        </p>
      </Secao>

      <Secao id="escolha" titulo="3. Sua escolha">
        <p>Você pode mudar a sua escolha a qualquer momento:</p>
        <PreferenciasCookies />
        <p>
          Também é possível apagar ou bloquear cookies nas configurações do navegador. Se bloquear os necessários,
          não será possível entrar no painel.
        </p>
      </Secao>
    </DocumentoLegal>
  );
}
