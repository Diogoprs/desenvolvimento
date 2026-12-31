// AVISO INTERNO (não aparece na página): este texto é um ponto de partida e
// PRECISA DE REVISÃO DE UM ADVOGADO (e de quem cuida da operação) antes do lançamento.
// O e-mail do encarregado vem de empresa_config e aparece como "[a preencher]" enquanto vazio.
import Link from "next/link";
import { EmailEncarregado } from "@/components/legal/DadosControlador";
import { DocumentoLegal, Lista, Secao } from "@/components/legal/DocumentoLegal";

export const metadata = { title: "Política de Segurança | Treinador e Treinados" };

export default function PaginaSeguranca() {
  return (
    <DocumentoLegal
      id="seguranca"
      introducao={
        <p>
          Esta Política descreve como protegemos os dados tratados na plataforma <strong>Treinador e Treinados</strong>{" "}
          e o que fazemos se acontecer um incidente de segurança, conforme os arts. 46 a 48 da LGPD (Lei nº
          13.709/2018).
        </p>
      }
    >
      <Secao id="medidas" titulo="1. Medidas de proteção">
        <Lista>
          <li><strong>Criptografia em trânsito:</strong> toda comunicação entre o seu aparelho e a Plataforma, e entre a Plataforma e os serviços externos, usa conexão segura (HTTPS/TLS).</li>
          <li><strong>Controle de acesso no banco de dados:</strong> todas as tabelas usam segurança por linha (RLS). Cada personal só lê e altera os próprios dados; visitantes só veem o que está publicado. Regras importantes, como os limites do plano, são garantidas no próprio banco.</li>
          <li><strong>Acesso mínimo:</strong> as chaves de administração e de pagamento ficam só no servidor, nunca no navegador. Apenas administradores autorizados acessam o painel administrativo, e só o necessário para a tarefa (por exemplo, conferir o CREF).</li>
          <li><strong>Senhas:</strong> são guardadas pelo provedor de autenticação, de forma cifrada (hash). Nós não temos acesso à sua senha. Trocar a senha encerra as outras sessões abertas.</li>
          <li><strong>Verificação em duas etapas:</strong> opcional e recomendada, você liga em Minha conta. Ligada, cada entrada num aparelho novo pede também um código de 6 dígitos enviado ao seu e-mail, válido por 10 minutos. Guardamos só um resumo criptográfico (hash) do código e dos aparelhos que você marcar como confiáveis (por 30 dias), nunca o código. Envios e tentativas são limitados (5 códigos por hora e 15 erros em 24 horas), e o próprio banco de dados recusa leituras e gravações de uma sessão que ainda não digitou o código.</li>
          <li><strong>Fotos da carteira do CREF:</strong> ficam em local privado do armazenamento de arquivos, visível só para o próprio personal e para o administrador.</li>
          <li><strong>Dados que nunca são públicos:</strong> CPF, e-mail, alunos, agenda e pagamentos não aparecem na página pública nem em consultas anônimas.</li>
          <li><strong>Pagamentos:</strong> os dados do cartão são digitados na fatura do Asaas e não passam pela Plataforma. As notificações de pagamento são conferidas por um código secreto.</li>
          <li><strong>Fornecedores:</strong> usamos serviços com práticas reconhecidas de segurança (veja <Link href="/servicos-externos" className="underline underline-offset-2">Serviços Externos</Link>).</li>
        </Lista>
      </Secao>

      <Secao id="voce" titulo="2. O que você pode fazer">
        <Lista>
          <li>Use uma senha forte, que você não usa em outros sites, e não a compartilhe.</li>
          <li>Saia da conta em aparelhos compartilhados.</li>
          <li>Desconfie de e-mails ou mensagens que pedem sua senha: nós nunca pedimos.</li>
        </Lista>
      </Secao>

      <Secao id="reportar" titulo="3. Como reportar um problema de segurança">
        <p>
          Se você perceber acesso indevido à sua conta, uma falha de segurança ou dados expostos, escreva para o
          encarregado, <EmailEncarregado />, com o máximo de detalhes (o que aconteceu, quando, em qual tela). Não
          tente explorar a falha nem acessar dados de outras pessoas. Respondemos o mais rápido possível.
        </p>
      </Secao>

      <Secao id="incidentes" titulo="4. Resposta a incidentes">
        <p>Quando soubermos de um incidente de segurança com dados pessoais:</p>
        <Lista>
          <li>contemos o problema e investigamos o que aconteceu, quais dados e quais pessoas foram afetados;</li>
          <li>avaliamos o risco para os titulares;</li>
          <li>se o incidente puder causar risco ou dano relevante, <strong>comunicamos a Autoridade Nacional de Proteção de Dados (ANPD) e os titulares afetados em até 3 (três) dias úteis</strong> depois de sabermos do incidente, como prevê o art. 48 da LGPD e o Regulamento de Comunicação de Incidente de Segurança da ANPD (Resolução CD/ANPD nº 15/2024). A comunicação informa o que aconteceu, os dados envolvidos, os riscos, as medidas tomadas e o que o titular pode fazer;</li>
          <li>registramos o incidente e as medidas tomadas, e corrigimos a causa para evitar que se repita.</li>
        </Lista>
      </Secao>
    </DocumentoLegal>
  );
}
