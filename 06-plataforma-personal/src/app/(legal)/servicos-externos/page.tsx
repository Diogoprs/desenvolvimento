// AVISO INTERNO (não aparece na página): este texto é um ponto de partida e
// PRECISA DE REVISÃO DE UM ADVOGADO antes do lançamento. Confirmar antes de lançar:
// o provedor de hospedagem (ainda não definido), o provedor dos e-mails do login (hoje o envio padrão do
// Supabase Auth; os códigos da verificação em duas etapas saem pelo Resend) e a região do projeto Supabase de produção (o de desenvolvimento está em sa-east-1, São Paulo).
import { DocumentoLegal, Secao } from "@/components/legal/DocumentoLegal";

export const metadata = { title: "Serviços Externos | Treinador e Treinados" };

const SERVICOS: { nome: string; uso: string; recebe: string; pais: string }[] = [
  {
    nome: "Supabase",
    uso: "Banco de dados, autenticação (login com e-mail e senha) e armazenamento de arquivos (fotos de perfil, portfólio e carteira do CREF).",
    recebe: "Todos os dados guardados na Plataforma: conta, CPF, perfil, CREF e foto da carteira, fotos, alunos cadastrados, agenda, planos, pagamentos, aceites e registros de acesso.",
    pais: "[região a confirmar antes do lançamento], com a empresa Supabase sediada nos Estados Unidos.",
  },
  {
    nome: "Asaas",
    uso: "Cobrança dos planos (renovação manual, renovação automática e cobranças avulsas), por Pix, cartão ou boleto.",
    recebe: "Nome, e-mail, CPF ou CNPJ, plano, valores e datas das cobranças. Os dados do cartão são digitados direto na fatura do Asaas.",
    pais: "Brasil.",
  },
  {
    nome: "Google",
    uso: "Entrar com a conta Google (opcional).",
    recebe: "Recebe o pedido de login; devolve à Plataforma nome, e-mail e identificador da conta Google.",
    pais: "Estados Unidos e outros países onde o Google opera.",
  },
  {
    nome: "BrasilAPI e ViaCEP",
    uso: "Preencher cidade, bairro, UF e coordenadas a partir do CEP do perfil ou da academia.",
    recebe: "Só o número do CEP, consultado pelo seu navegador.",
    pais: "Brasil.",
  },
  {
    nome: "Provedor de hospedagem",
    uso: "Executar o site e o servidor da Plataforma.",
    recebe: "Os dados que passam pelas páginas e registros técnicos de acesso (endereço IP, data e hora).",
    pais: "[a definir antes do lançamento]",
  },
  {
    nome: "Resend",
    uso: "Enviar por e-mail os códigos da verificação em duas etapas (para entrar, quando ela está ligada, e para ligá-la) e os avisos de cobrança da renovação (lembretes antes do vencimento e o prazo para regularizar).",
    recebe: "Seu endereço de e-mail e a mensagem (o código de 6 dígitos, válido por 10 minutos; ou, nos avisos de cobrança, seu primeiro nome, o plano, o valor, as datas e o link da fatura). Não recebe senha, CPF nem outros dados da conta.",
    pais: "Estados Unidos.",
  },
  {
    nome: "Provedor de e-mail do login",
    uso: "Enviar os e-mails de confirmação de cadastro e de troca de senha.",
    recebe: "Seu e-mail e o conteúdo da mensagem.",
    pais: "Hoje, o envio do próprio Supabase (Estados Unidos). [a confirmar antes do lançamento]",
  },
];

export default function PaginaServicosExternos() {
  return (
    <DocumentoLegal
      id="servicos-externos"
      introducao={
        <p>
          Para funcionar, a plataforma <strong>Treinador e Treinados</strong> usa serviços de outras empresas, que
          tratam dados pessoais em nosso nome (suboperadores). Cada um recebe só o necessário para a sua função.
        </p>
      }
    >
      <Secao id="lista" titulo="Lista de serviços">
        <ul className="space-y-4">
          {SERVICOS.map((s) => (
            <li key={s.nome} className="rounded-xl border border-zinc-200 p-4">
              <h3 className="text-lg font-semibold">{s.nome}</h3>
              <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[8rem_1fr]">
                <dt className="font-medium">Para quê</dt>
                <dd>{s.uso}</dd>
                <dt className="font-medium">O que recebe</dt>
                <dd>{s.recebe}</dd>
                <dt className="font-medium">País</dt>
                <dd>{s.pais}</dd>
              </dl>
            </li>
          ))}
        </ul>
      </Secao>
      <Secao id="transferencia" titulo="Transferência internacional">
        <p>
          Quando um serviço trata dados fora do Brasil, a transferência segue o art. 33 da LGPD, com cláusulas
          contratuais e garantias de proteção oferecidas pelo fornecedor. Avisamos aqui sempre que um serviço
          entrar ou sair desta lista.
        </p>
      </Secao>
    </DocumentoLegal>
  );
}
