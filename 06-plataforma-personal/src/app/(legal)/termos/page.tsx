// AVISO INTERNO (não aparece na página): este texto é um ponto de partida e
// PRECISA DE REVISÃO DE UM ADVOGADO antes do lançamento. Endereço e e-mail do encarregado
// vêm de empresa_config (editável em /admin/empresa) e aparecem como "[a preencher]" enquanto vazios.
// A regra de retenção de 5 anos descrita aqui foi implementada na Task 16f (encerrar conta e expurgo).
import Link from "next/link";
import DadosControlador, { EmailEncarregado } from "@/components/legal/DadosControlador";
import { DocumentoLegal, Lista, Secao } from "@/components/legal/DocumentoLegal";

export const metadata = { title: "Termos de Uso | Treinador e Treinados" };

export default function PaginaTermos() {
  return (
    <DocumentoLegal
      id="termos"
      introducao={
        <>
          <p>
            Estes Termos de Uso regem o uso da plataforma <strong>Treinador e Treinados</strong> (a
            &quot;Plataforma&quot;) por personal trainers (o &quot;Personal&quot; ou &quot;você&quot;). Ao criar sua conta e
            marcar a caixa &quot;Li e aceito&quot;, você declara que leu e concorda com estes Termos e com a{" "}
            <Link href="/privacidade" className="underline underline-offset-2">Política de Privacidade</Link>.
          </p>
          <p>A Plataforma é oferecida por:</p>
          <DadosControlador />
        </>
      }
    >
      <Secao id="o-que-e" titulo="1. O que a Plataforma faz">
        <p>
          A Plataforma é uma ferramenta de <strong>vitrine e de organização</strong> para o Personal. Com ela você
          pode:
        </p>
        <Lista>
          <li>montar uma página pública própria (o seu link), com foto, história, especialidades, fotos do portfólio, tipos de treino, treinos prontos, academias, preço da aula e botões de WhatsApp e Instagram;</li>
          <li>cadastrar os seus alunos (nome, WhatsApp e observação), que só você vê;</li>
          <li>organizar a sua agenda: horários de atendimento, bloqueios, aulas avulsas, aulas fixas semanais e aulas em grupo;</li>
          <li>publicar treinos prontos que qualquer pessoa pode abrir;</li>
          <li>contratar um plano pago para aumentar os limites de uso.</li>
        </Lista>
      </Secao>

      <Secao id="intermediaria" titulo="2. A Plataforma não presta serviço de educação física">
        <p>
          A Plataforma é <strong>intermediária</strong>: ela oferece a vitrine e a agenda, mas não presta, não
          supervisiona e não garante o serviço de educação física. Por isso, são de responsabilidade exclusiva do
          Personal:
        </p>
        <Lista>
          <li>as aulas e o atendimento aos alunos, inclusive preço, local, horários, cancelamentos e cobrança das aulas, que são combinados diretamente entre o Personal e o aluno;</li>
          <li>a segurança e a saúde dos alunos durante os treinos, a avaliação de cada aluno antes de prescrever exercícios e o conteúdo dos treinos prontos publicados;</li>
          <li>a habilitação profissional: o exercício da profissão exige registro no Conselho Regional de Educação Física (CREF), nos termos da Lei nº 9.696/1998. Você declara que tem registro válido e que vai mantê-lo enquanto usar a Plataforma;</li>
          <li>a veracidade de tudo o que publica no perfil (formação, especialidades, fotos, preços e textos).</li>
        </Lista>
        <p>
          Os treinos prontos exibem o aviso &quot;consulte um profissional antes de começar&quot;. Quem segue um treino
          por conta própria o faz sob sua responsabilidade e a do Personal que o publicou.
        </p>
      </Secao>

      <Secao id="cref" titulo="3. Conferência do CREF e selo de verificado">
        <p>
          Você informa o número do CREF e envia uma foto da carteira. Um administrador compara esses dados com a
          consulta pública de registrados do sistema CONFEF/CREF e marca o pedido como verificado ou recusado
          (com motivo). Só o verificado mostra o selo &quot;CREF verificado&quot;.
        </p>
        <p>
          Essa conferência é uma <strong>checagem documental</strong>, feita em determinado momento, e{" "}
          <strong>não é uma garantia</strong> de que o registro continua válido, de que o profissional é
          qualificado para determinado treino nem da qualidade das aulas. A situação do registro pode mudar
          depois da conferência, e cabe ao Personal manter o registro regular.
        </p>
      </Secao>

      <Secao id="conta" titulo="4. Conta, cadastro e segurança do acesso">
        <Lista>
          <li>É permitida <strong>uma conta por pessoa</strong>. O e-mail e o CPF são únicos na Plataforma; o CPF tem os dígitos verificadores conferidos e é obrigatório para usar o painel, inclusive para quem entra com a conta Google.</li>
          <li>Você deve informar dados verdadeiros e mantê-los atualizados.</li>
          <li>Você é responsável por guardar sua senha e por tudo o que for feito com o seu acesso. Avise-nos pelo e-mail do encarregado (<EmailEncarregado />) se suspeitar de uso indevido.</li>
          <li>A sua página pública só vai ao ar depois que o perfil estiver completo e você clicar em &quot;Publicar&quot;, ou depois que um administrador aprovar o cadastro enviado para análise.</li>
        </Lista>
      </Secao>

      <Secao id="planos" titulo="5. Planos, limites e primeiro mês livre">
        <p>
          A Plataforma tem um plano Grátis e planos pagos com limites maiores. O limite vale separadamente para
          fotos do portfólio, alunos ativos, tipos de treino, treinos prontos (inclusive rascunhos), academias e
          alterações de agenda por ciclo mensal. Os planos, os limites e os preços vigentes aparecem em{" "}
          <strong>Meu plano</strong>, no painel, antes da contratação.
        </p>
        <Lista>
          <li><strong>Primeiro mês livre:</strong> do dia do cadastro até o mesmo dia do mês seguinte, todo Personal tem os limites do maior plano, sem pagar nada. Quem assina durante o mês livre continua livre até o fim dele, e a primeira fatura vence no dia em que o mês livre termina.</li>
          <li><strong>Ciclo:</strong> cada pagamento vale 1 (um) mês do plano. Na primeira contratação, o mês conta a partir do dia do pagamento (ou do dia em que o mês livre termina, se você assinou durante ele). Pago enquanto o plano ainda vale, ou dentro dos 3 (três) dias para regularizar, o novo mês começa no fim do período anterior, sem perder nem ganhar dias. Pago depois desses 3 dias: na <strong>renovação manual</strong>, o novo mês conta a partir do dia do pagamento; na <strong>renovação automática</strong>, o mês continua contado a partir da data de vencimento da fatura (por exemplo, fatura com vencimento no dia 10 e paga no dia 15 vale até o dia 10 do mês seguinte).</li>
          <li><strong>Renovação manual (padrão):</strong> sem nenhuma escolha sua, a renovação é manual. Não há cobrança automática: perto do vencimento, o painel avisa, enviamos lembretes por e-mail (3 dias antes, 1 dia antes e no dia do vencimento) e você renova 1 (um) mês por vez, quando quiser, em Meu plano.</li>
          <li><strong>Renovação automática (opcional):</strong> só se você marcar a caixa &quot;Renovação automática&quot; ao contratar, ou ligá-la depois em Meu plano. Com ela ligada, o Asaas gera a fatura de cada mês, e você pode desligá-la quando quiser, sem multa; o mês já pago continua valendo. Fazemos até 3 (três) tentativas de cobrança, começando 3 (três) dias antes do vencimento (3 dias antes, 1 dia antes e no dia do vencimento): no cartão já usado, uma nova tentativa de cobrança; no Pix e no boleto, um lembrete por e-mail com o link da fatura.</li>
          <li><strong>Formas de pagamento:</strong> Pix, cartão ou boleto, à sua escolha, na fatura do Asaas, nosso parceiro de pagamentos. O plano passa a valer quando o pagamento é confirmado pelo Asaas: no Pix e no cartão, em geral, na hora; o boleto pode levar até 3 (três) dias úteis para ser compensado.</li>
          <li><strong>3 dias para regularizar:</strong> se o vencimento chegar sem pagamento (na renovação manual ou na automática), você tem 3 (três) dias para regularizar. Nesse período o plano continua valendo, você recebe um aviso por e-mail e o aviso fica visível no Início do painel e no seu Perfil, com o botão para pagar ou renovar.</li>
          <li><strong>Plano vencido ou sem assinatura:</strong> passados os 3 (três) dias sem pagamento, ou ao fim do mês livre sem assinatura, valem os limites do plano Grátis. O que passar do limite fica oculto (aparecem os itens mais antigos dentro do limite), mas <strong>nada é apagado</strong>: ao pagar, tudo volta.</li>
          <li><strong>Mudança de preço:</strong> um novo preço vale só para assinaturas novas; quem já assina continua pagando o valor contratado.</li>
        </Lista>
      </Secao>

      <Secao id="troca" titulo="6. Troca de plano">
        <Lista>
          <li><strong>Subir de plano:</strong> não tem taxa. O plano novo vale na hora, e o novo preço é cobrado a partir da próxima fatura (na renovação automática, a fatura em aberto que o Asaas já tiver gerado passa a ter o valor novo; na manual, a próxima renovação já sai pelo preço novo).</li>
          <li><strong>Descer de plano:</strong> tem uma taxa de R$ 10,00 (dez reais). Depois que ela é paga, o plano menor passa a valer no próximo ciclo; o mês já pago continua no plano maior, sem devolução. Com o plano menor, ficam visíveis os itens dentro da quantidade dele (os mais antigos de cada tipo) e os demais ficam bloqueados; <strong>nada é apagado</strong> e tudo volta se você subir de plano de novo. Só uma taxa de descida fica em aberto por vez.</li>
        </Lista>
      </Secao>

      <Secao id="cancelamento" titulo="7. Cancelamento da assinatura e direito de arrependimento">
        <Lista>
          <li><strong>Cancelar a assinatura:</strong> você pode cancelar quando quiser, em Meu plano, <strong>sem multa</strong>. O plano continua valendo até o fim do período já pago; depois, valem os limites do plano Grátis, sem apagar nada.</li>
          <li><strong>Arrependimento em 7 dias:</strong> como a contratação é feita pela internet, você pode desistir em até 7 (sete) dias, contados da contratação da assinatura ou do pagamento da taxa de descida de plano, conforme o art. 49 do Código de Defesa do Consumidor (Lei nº 8.078/1990). Nesse caso, a assinatura é cancelada no Asaas e o valor pago nesse período é devolvido pelo mesmo meio de pagamento. Como subir de plano não tem taxa, na troca de plano o arrependimento vale para a taxa de descida: ela é devolvida e a descida agendada é desfeita (você continua no plano e no preço atuais, mantendo o período já pago); se a descida já tiver começado, a taxa é devolvida e você pode subir de novo sem taxa. O pedido pode ser feito em Meu plano ou pelo e-mail <EmailEncarregado />.</li>
        </Lista>
      </Secao>

      <Secao id="condutas" titulo="8. Condutas proibidas">
        <p>Não é permitido usar a Plataforma para:</p>
        <Lista>
          <li>se passar por outra pessoa, usar CPF ou CREF de terceiros ou enviar documento falso;</li>
          <li>publicar conteúdo ilegal, ofensivo, discriminatório, enganoso, de cunho sexual ou que viole direitos de terceiros (inclusive imagem e direitos autorais de fotos e textos);</li>
          <li>prometer resultados enganosos, prescrever medicamentos ou substâncias, ou oferecer serviço para o qual não esteja habilitado;</li>
          <li>publicar dados pessoais de alunos ou de terceiros na página pública, nos treinos ou nas fotos sem autorização;</li>
          <li>enviar spam, tentar acessar dados de outras contas, contornar os limites do plano, explorar falhas de segurança ou atrapalhar o funcionamento da Plataforma;</li>
          <li>qualquer outra finalidade contrária à lei, a estes Termos ou à boa-fé.</li>
        </Lista>
      </Secao>

      <Secao id="suspensao" titulo="9. Análise, desativação e suspensão pelo administrador">
        <p>
          Para proteger os usuários e a Plataforma, um administrador pode analisar cadastros, recusar o CREF,
          desaprovar um cadastro em análise ou <strong>desativar</strong> uma conta (tirando a página do ar)
          quando houver indício de violação destes Termos, documento inválido, denúncia fundamentada ou ordem de
          autoridade. Você é avisado do motivo no painel, continua podendo entrar, corrigir o que foi apontado e
          enviar de novo para análise. Em casos graves ou repetidos, o acesso pode ser bloqueado.
        </p>
      </Secao>

      <Secao id="encerramento" titulo="10. Encerramento da conta e guarda dos dados">
        <p>
          Você pode pedir a exclusão da sua conta a qualquer momento, em Minha conta. O pedido de exclusão{" "}
          <strong>encerra a conta</strong>: o acesso é desligado, a página pública sai do ar e a assinatura, se
          houver, é cancelada. Os dados <strong>não são apagados na hora</strong>: ficam guardados, com acesso
          restrito, por <strong>5 (cinco) anos</strong> e depois são apagados automaticamente.
        </p>
        <Lista>
          <li>A contagem dos 5 anos começa na data em que a conta é <strong>encerrada por você</strong> ou <strong>desativada por um administrador</strong>. Passados 5 anos em qualquer uma dessas situações, os dados são apagados automaticamente.</li>
          <li>Se uma conta desativada for <strong>reativada</strong>, a contagem para.</li>
          <li>Contas ativas mantêm os dados enquanto continuarem ativas.</li>
          <li>A guarda abrange os seus dados de conta e de perfil, o CREF e a foto da carteira, as fotos, os alunos que você cadastrou, a agenda, o histórico de planos, as assinaturas e todos os pagamentos.</li>
        </Lista>
        <p>
          Essa guarda serve para cumprir obrigações legais e regulatórias e para o exercício regular de direitos
          em processos judiciais, administrativos ou arbitrais (Lei nº 13.709/2018, arts. 7º, II e VI, e 16).
          Detalhes na <Link href="/privacidade" className="underline underline-offset-2">Política de Privacidade</Link>.
        </p>
      </Secao>

      <Secao id="responsabilidade" titulo="11. Limitação de responsabilidade">
        <Lista>
          <li>A Plataforma não responde pelas aulas, pelos treinos, pelos resultados, por lesões ou por qualquer relação entre o Personal e seus alunos, nem pelo conteúdo publicado pelo Personal.</li>
          <li>Trabalhamos para manter a Plataforma no ar e os dados seguros, mas ela pode ficar indisponível por manutenção, falha de serviços externos (como hospedagem, banco de dados, pagamentos ou login) ou caso fortuito. Não garantimos funcionamento ininterrupto.</li>
          <li>Os horários livres e os avisos de agenda são uma ajuda: confira sua agenda antes de confirmar aulas.</li>
          <li>Nada nestes Termos afasta direitos que a lei garante ao consumidor, nem a responsabilidade por danos causados por dolo ou culpa grave.</li>
        </Lista>
      </Secao>

      <Secao id="mudancas" titulo="12. Mudanças nestes Termos">
        <p>
          Podemos atualizar estes Termos. Cada versão tem número e data. Quando uma versão nova muda algo
          importante, quem já tem conta vê, no próximo acesso ao painel, um resumo do que mudou e o botão{" "}
          <strong>Aceitar</strong>. Sem aceitar, o painel fica fechado; você pode sair ou encerrar a conta.
        </p>
      </Secao>

      <Secao id="foro" titulo="13. Lei aplicável e foro">
        <p>
          Estes Termos seguem as leis do Brasil. Quando houver relação de consumo, fica eleito o foro do
          domicílio do consumidor (Código de Defesa do Consumidor, art. 101, I). Nos demais casos, vale o foro da
          sede da empresa. Antes de qualquer medida, fale com a gente pelo e-mail <EmailEncarregado />.
        </p>
      </Secao>
    </DocumentoLegal>
  );
}
