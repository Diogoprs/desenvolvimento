// AVISO INTERNO (não aparece na página): este texto é um ponto de partida e
// PRECISA DE REVISÃO DE UM ADVOGADO antes do lançamento. Endereço e e-mail do encarregado
// vêm de empresa_config (editável em /admin/empresa) e aparecem como "[a preencher]" enquanto vazios.
// A regra de retenção de 5 anos (conta encerrada ou desativada) foi implementada na "Encerrar
// minha conta" não apaga nada na hora e o expurgo apaga depois de 5 anos. "Baixar meus dados", "Corrigir",
// "Retirar consentimento e excluir" e o pedido ao encarregado (fila do admin, prazo de 15 dias) ficam em
// Minha conta > Meus dados.
import Link from "next/link";
import DadosControlador, { EmailEncarregado } from "@/components/legal/DadosControlador";
import { DocumentoLegal, Lista, Secao } from "@/components/legal/DocumentoLegal";

export const metadata = { title: "Política de Privacidade | Treinador e Treinados" };

const tabela = "w-full border-collapse text-left text-sm";
const th = "border-b border-zinc-300 bg-zinc-50 p-2 align-top font-semibold";
const td = "border-b border-zinc-200 p-2 align-top";

export default function PaginaPrivacidade() {
  return (
    <DocumentoLegal
      id="privacidade"
      introducao={
        <p>
          Esta Política explica quais dados pessoais a plataforma <strong>Treinador e Treinados</strong> trata, para
          quê, com quem compartilha, por quanto tempo guarda e como você exerce seus direitos, conforme a Lei
          Geral de Proteção de Dados Pessoais (LGPD, Lei nº 13.709/2018) e o Marco Civil da Internet (Lei nº
          12.965/2014).
        </p>
      }
    >
      <Secao id="controlador" titulo="1. Quem é o controlador e o encarregado">
        <p>
          O controlador dos dados dos personais é a empresa abaixo. O encarregado pelo tratamento de dados
          pessoais (DPO) é o canal de comunicação com você e com a Autoridade Nacional de Proteção de Dados (ANPD).
        </p>
        <DadosControlador />
      </Secao>

      <Secao id="dados" titulo="2. Dados que tratamos, finalidade e base legal">
        <div className="overflow-x-auto">
          <table className={tabela}>
            <thead>
              <tr>
                <th scope="col" className={th}>Dados</th>
                <th scope="col" className={th}>Para quê</th>
                <th scope="col" className={th}>Base legal (LGPD)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className={td}><strong>Conta:</strong> nome, e-mail, senha (guardada pelo provedor de autenticação de forma cifrada; nós não vemos a senha) ou, no login com Google, nome, e-mail e identificador da conta Google.</td>
                <td className={td}>Criar e manter a conta, permitir o acesso, enviar e-mails de confirmação e de troca de senha.</td>
                <td className={td}>Execução de contrato (art. 7º, V).</td>
              </tr>
              <tr>
                <td className={td}><strong>CPF</strong> (obrigatório).</td>
                <td className={td}>Garantir uma conta por pessoa, prevenir fraude e identificar o titular da assinatura no parceiro de pagamentos. O CPF nunca aparece na página pública.</td>
                <td className={td}>Execução de contrato (art. 7º, V); legítimo interesse na prevenção de fraude (art. 7º, IX); obrigação legal na emissão de cobranças (art. 7º, II).</td>
              </tr>
              <tr>
                <td className={td}><strong>Perfil:</strong> nome de exibição, foto, link, WhatsApp, Instagram, CEP (com cidade, bairro, UF e coordenadas aproximadas), especialidades, textos, formas de atendimento, região, preço e duração da aula, regra de cancelamento, fotos do portfólio, tipos de treino, treinos prontos e academias.</td>
                <td className={td}>Montar a sua página pública (vitrine), que qualquer pessoa pode ver depois de publicada, e, numa próxima fase, mostrar personais próximos pelo CEP.</td>
                <td className={td}>Execução de contrato (art. 7º, V). Você escolhe o que publica.</td>
              </tr>
              <tr>
                <td className={td}><strong>CREF:</strong> número, UF e <strong>foto da carteira</strong>.</td>
                <td className={td}>Conferência documental pelo administrador para exibir o selo &quot;CREF verificado&quot;. A foto fica em local privado, visível só para você e para o administrador.</td>
                <td className={td}>Execução de contrato (art. 7º, V) e legítimo interesse na segurança dos usuários (art. 7º, IX).</td>
              </tr>
              <tr>
                <td className={td}><strong>Alunos cadastrados por você:</strong> nome, WhatsApp e observação.</td>
                <td className={td}>Organizar seus alunos e sua agenda. Só você vê; nunca aparecem na página pública.</td>
                <td className={td}>Definida por você, como controlador desses dados (veja o item 3).</td>
              </tr>
              <tr>
                <td className={td}><strong>Agenda:</strong> horários de atendimento, bloqueios, aulas, aulas fixas, alunos de cada aula, local, situação e motivo de cancelamento.</td>
                <td className={td}>Fazer a agenda funcionar e contar os limites do plano.</td>
                <td className={td}>Execução de contrato (art. 7º, V).</td>
              </tr>
              <tr>
                <td className={td}><strong>Plano e pagamentos:</strong> plano, datas do ciclo, histórico de planos, assinatura, cobranças, valores, situação dos pagamentos, identificadores do Asaas e CPF ou CNPJ da cobrança. Os dados do cartão são digitados na fatura do Asaas e não passam pela Plataforma.</td>
                <td className={td}>Cobrar a assinatura, aplicar o plano pago, trocar de plano, cancelar e devolver valores, e avisar por e-mail sobre a renovação (lembretes antes do vencimento e o prazo para regularizar).</td>
                <td className={td}>Execução de contrato (art. 7º, V); obrigação legal e regulatória, inclusive fiscal (art. 7º, II).</td>
              </tr>
              <tr>
                <td className={td}><strong>Registros de acesso:</strong> endereço IP, navegador e sistema (user agent), data e hora de cada entrada na conta (login), de cada saída e de cada troca de senha.</td>
                <td className={td}>Segurança e cumprimento da lei.</td>
                <td className={td}>Obrigação legal (art. 7º, II; Marco Civil da Internet, art. 15).</td>
              </tr>
              <tr>
                <td className={td}><strong>Verificação em duas etapas</strong> (se ligada): se está ligada e desde quando; resumo criptográfico (hash) de cada código enviado por e-mail, nunca o código; marca das sessões já verificadas; resumo criptográfico dos aparelhos marcados como confiáveis, com a validade; data e hora de cada código enviado e de cada código errado.</td>
                <td className={td}>Proteger o acesso à conta com um segundo passo, lembrar os aparelhos em que você confia e limitar envios e tentativas (no máximo 5 códigos por hora e 15 erros em 24 horas) para barrar abusos.</td>
                <td className={td}>Execução de contrato (art. 7º, V) e legítimo interesse na segurança da conta (art. 7º, IX).</td>
              </tr>
              <tr>
                <td className={td}><strong>Aceites e preferências:</strong> documento, versão e data de cada aceite; escolha do aviso de cookies.</td>
                <td className={td}>Comprovar o que você aceitou e respeitar sua escolha de cookies.</td>
                <td className={td}>Cumprimento de obrigação legal e exercício regular de direitos (art. 7º, II e VI).</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p>
          Hoje usamos apenas cookies necessários. Se um dia usarmos cookies não essenciais (como métricas), a base
          será o seu consentimento (art. 7º, I), que você pode recusar ou retirar. Veja a{" "}
          <Link href="/cookies" className="underline underline-offset-2">Política de Cookies</Link>.
        </p>
      </Secao>

      <Secao id="alunos" titulo="3. Dados dos seus alunos: você é o controlador">
        <p>
          Os alunos que você cadastra não têm conta na Plataforma. Em relação aos dados deles, <strong>você é o
          controlador</strong> (decide quais dados guardar e para quê) e a Plataforma age como{" "}
          <strong>operadora</strong>, tratando esses dados só para prestar o serviço a você e conforme suas
          instruções. Por isso, cabe a você:
        </p>
        <Lista>
          <li>ter uma base legal para guardar os dados (por exemplo, a execução do contrato de aulas com o aluno);</li>
          <li>informar seus alunos de que os dados ficam guardados na Plataforma;</li>
          <li>guardar só o necessário e atender os pedidos de acesso e de correção dos seus alunos (você corrige os dados no painel);</li>
          <li>quando um aluno pedir a exclusão ou deixar de treinar com você, <strong>arquivar</strong> o cadastro dele no painel. O aluno arquivado sai da sua lista de ativos e não recebe aulas novas; os dados ficam guardados, com acesso restrito, pelo prazo de 5 (cinco) anos a partir do arquivamento (item 5) e depois são apagados automaticamente. Um pedido de exclusão antes desse prazo pode ser feito ao encarregado, <EmailEncarregado />, que analisa se a guarda ainda é necessária;</li>
          <li>não registrar no campo de observação dados de saúde ou outros dados sensíveis sem uma base legal do art. 11 da LGPD (como o consentimento específico e destacado do aluno). A Plataforma não pede dados sensíveis.</li>
        </Lista>
        <p>Se um aluno nos procurar, vamos orientá-lo a falar com você e ajudar você a responder.</p>
      </Secao>

      <Secao id="compartilhamento" titulo="4. Com quem compartilhamos">
        <p>
          Não vendemos dados pessoais. Compartilhamos só o necessário com os serviços que fazem a Plataforma
          funcionar (banco de dados, autenticação e arquivos, pagamentos, login com Google, consulta de CEP,
          hospedagem e envio de e-mails). A lista, com o que cada um recebe e o país, está em{" "}
          <Link href="/servicos-externos" className="underline underline-offset-2">Serviços Externos</Link>. Alguns
          deles podem guardar dados fora do Brasil; nesses casos, a transferência segue o art. 33 da LGPD, com
          cláusulas contratuais e garantias de proteção oferecidas por esses fornecedores.
        </p>
        <p>
          Também podemos compartilhar dados quando a lei exigir ou por ordem de autoridade judicial ou
          administrativa competente.
        </p>
        <p>
          <strong>O que fica público:</strong> só o que aparece na sua página depois de publicada (nome, foto,
          cidade e bairro, especialidades, textos, preço, fotos, tipos de treino, treinos prontos, academias,
          WhatsApp, Instagram e o selo do CREF, se verificado). CPF, e-mail, foto da carteira do CREF, alunos,
          agenda e pagamentos nunca são públicos.
        </p>
      </Secao>

      <Secao id="retencao" titulo="5. Por quanto tempo guardamos">
        <Lista>
          <li><strong>Conta ativa:</strong> os dados ficam guardados enquanto a conta estiver ativa. Você pode corrigir ou apagar itens (fotos, treinos, academias, aulas) a qualquer momento no painel. Alunos não são apagados: são <strong>arquivados</strong>, e o aluno arquivado fica guardado por 5 (cinco) anos a partir do arquivamento e depois é apagado automaticamente.</li>
          <li>
            <strong>Conta encerrada ou desativada:</strong> quando você encerra a conta (pedido de exclusão) ou um
            administrador a desativa, nada é apagado na hora. O acesso é desligado (no encerramento) e a página sai
            do ar. Todos os dados (conta e perfil, CREF e foto da carteira, fotos, alunos cadastrados, agenda,
            histórico de planos, assinaturas e pagamentos) ficam guardados, com acesso restrito, por{" "}
            <strong>5 (cinco) anos</strong> contados da data do encerramento ou da desativação e, depois disso, são{" "}
            <strong>apagados automaticamente</strong>. Se uma conta desativada for reativada, a contagem para.
          </li>
          <li><strong>Registros de acesso à aplicação</strong> (IP, navegador, data e hora de cada entrada, saída e troca de senha): 6 (seis) meses, em ambiente controlado e sigiloso, sem acesso pelo navegador, como exige o art. 15 do Marco Civil da Internet (ou por mais tempo, se uma autoridade pedir).</li>
          <li><strong>Verificação em duas etapas:</strong> o código vale 10 (dez) minutos e o resumo dele é apagado quando um novo código é enviado ou quando você desliga a verificação; a marca de sessão verificada some quando a sessão termina; um aparelho confiável vale 30 (trinta) dias e sai antes se você trocar a senha ou sair de todos os aparelhos; os registros de envios e de erros são apagados depois de 24 (vinte e quatro) horas, na verificação seguinte. Com a conta encerrada, o que restar segue a regra de guarda acima.</li>
        </Lista>
        <p>
          A guarda depois do encerramento ou da desativação tem como bases legais o cumprimento de obrigação legal
          ou regulatória (por exemplo, fiscal e de defesa do consumidor) e o exercício regular de direitos em
          processo judicial, administrativo ou arbitral (LGPD, art. 7º, II e VI), e é permitida pelo art. 16 da LGPD,
          que autoriza a conservação dos dados após o fim do tratamento para essas finalidades. Nesse período os
          dados não são usados para nenhuma outra finalidade.
        </p>
      </Secao>

      <Secao id="direitos" titulo="6. Seus direitos (arts. 18 e 20 da LGPD)">
        <p>Você pode pedir, a qualquer momento e sem custo:</p>
        <Lista>
          <li>a confirmação de que tratamos seus dados e o acesso a eles;</li>
          <li>a correção de dados incompletos, inexatos ou desatualizados (a maior parte você corrige no próprio painel, em Perfil, CREF e Minha conta);</li>
          <li>a anonimização, o bloqueio ou a eliminação de dados desnecessários, excessivos ou tratados em desconformidade com a lei;</li>
          <li>a portabilidade dos seus dados a outro fornecedor;</li>
          <li>a eliminação dos dados tratados com base no seu consentimento, e a informação sobre a possibilidade de não consentir e suas consequências;</li>
          <li>a informação sobre com quem compartilhamos seus dados;</li>
          <li>a revogação do consentimento;</li>
          <li>a revisão de decisões tomadas só com base em tratamento automatizado (art. 20).</li>
        </Lista>
        <p>
          <strong>Pedido de exclusão:</strong> o pedido de exclusão da conta (em Minha conta, &quot;Encerrar minha
          conta&quot;) significa o <strong>encerramento da conta</strong>: o acesso é desligado e a página sai do ar
          na hora, e os dados ficam guardados pelo prazo de 5 anos descrito no item 5, só para as finalidades
          legais ali previstas, e são apagados automaticamente ao fim desse prazo.
        </p>
        <p>
          <strong>Como exercer:</strong> pelas opções do painel ou pelo e-mail do encarregado, <EmailEncarregado />.
          Podemos pedir uma confirmação de identidade para proteger seus dados. Respondemos em até 15 (quinze) dias.
          Se não ficar satisfeito, você também pode peticionar à ANPD (www.gov.br/anpd).
        </p>
      </Secao>

      <Secao id="seguranca" titulo="7. Segurança">
        <p>
          Adotamos medidas técnicas e administrativas para proteger os dados (LGPD, arts. 46 a 48), descritas na{" "}
          <Link href="/seguranca" className="underline underline-offset-2">Política de Segurança e Resposta a Incidentes</Link>.
        </p>
      </Secao>

      <Secao id="criancas" titulo="8. Menores de idade">
        <p>
          A conta de personal é para maiores de 18 anos. Se você cadastrar alunos menores de idade, trate os dados
          deles no melhor interesse da criança ou do adolescente e com o consentimento de um dos pais ou
          responsável, quando necessário (LGPD, art. 14).
        </p>
      </Secao>

      <Secao id="mudancas" titulo="9. Mudanças nesta Política">
        <p>
          Cada versão tem número e data. Quando uma versão nova muda algo importante, quem já tem conta vê, no
          próximo acesso ao painel, um resumo do que mudou e precisa aceitar para continuar usando o painel.
        </p>
      </Secao>
    </DocumentoLegal>
  );
}
