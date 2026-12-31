// Traduz erros do banco e do Auth para mensagens em português para a tela.
import { MSG_AULA_DURACAO, MSG_AULA_LONGE } from "@/lib/agenda/aula-avulsa";
import { MSG_CADASTRO_RECUSADO, MSG_CONTA_ENCERRADA } from "@/lib/conta/encerrar";

const GENERICA = "Algo deu errado. Tente de novo.";

function codigoDe(e: unknown): string {
  if (e && typeof e === "object" && "code" in e && typeof e.code === "string") return e.code;
  return "";
}

function textoDe(e: unknown): string {
  if (typeof e === "string") return e;
  if (e && typeof e === "object" && "message" in e && typeof e.message === "string") return e.message;
  return "";
}

export function mensagemDeErro(e: unknown): string {
  const t = textoDe(e);
  // Login banido (senha certa) e a barreira do banco para a própria sessão encerrada (42501): "Esta conta
  // foi encerrada". O CPF de uma conta encerrada no cadastro (registrar_conta) recebe a mensagem genérica,
  // para não confirmar a conta de outra pessoa. Antes do CPF_JA_CADASTRADO.
  if (codigoDe(e) === "user_banned") return MSG_CONTA_ENCERRADA;
  if (t.includes("CONTA_ENCERRADA")) return codigoDe(e) === "42501" ? MSG_CONTA_ENCERRADA : MSG_CADASTRO_RECUSADO;
  if (t.includes("CONTA_NAO_ENCERRADA")) return "Esta conta não está encerrada. Recarregue a página e confira de novo.";
  if (t.includes("CONTA_NAO_ENCONTRADA")) return "Não encontramos esta conta.";
  if (t.includes("ADMIN_NAO_ENCERRA")) return "Uma conta de administrador não pode ser encerrada por aqui.";
  if (t.includes("CPF_JA_CADASTRADO")) return "Este CPF já tem uma conta. Use 'Entrar'.";
  if (t.includes("LIMITE_PLANO:alteracoes")) {
    return "Você chegou ao limite de alterações de agenda deste mês no seu plano. Veja os planos para fazer mais alterações.";
  }
  const limite = /LIMITE_PLANO:([^\s"']+)/.exec(t);
  if (limite) return `Você chegou ao limite de ${limite[1]} do seu plano.`;
  const incompleto = /PERFIL_INCOMPLETO:([^"\n]+)/.exec(t);
  if (incompleto) {
    const campos = incompleto[1].split(",").map((c) => c.trim()).filter(Boolean).join(", ");
    return `Complete o perfil antes de publicar: ${campos}.`;
  }
  // 23P01 = violação da restrição de exclusão (duas aulas marcadas no mesmo horário).
  if (t.includes("CHOQUE_HORARIO") || codigoDe(e) === "23P01") return "Já existe uma aula nesse horário.";
  if (codigoDe(e) === "23503" && t.includes("aluno_id_fkey")) return "Este aluno tem aulas registradas. Arquive em vez de apagar.";
  if (t.includes("AULA_LOTADA")) return "Esta aula já está com todas as vagas preenchidas.";
  if (t.includes("ALUNO_BLOQUEADO")) return "Este aluno está arquivado ou acima do limite do seu plano.";
  if (t.includes("ALUNO_INVALIDO")) return "Aluno não encontrado.";
  if (t.includes("AULA_NAO_ENCONTRADA")) return "Não encontramos esta aula.";
  if (t.includes("HORARIO_NAO_ENCONTRADO")) return "Não encontramos este horário.";
  if (t.includes("SERIE_NAO_ENCONTRADA")) return "Não encontramos esta série de aulas.";
  if (t.includes("AULA_DURACAO")) return MSG_AULA_DURACAO;
  if (t.includes("AULA_MUITO_LONGE")) return MSG_AULA_LONGE;
  if (t.includes("AULA_INVALIDA")) return "Confira o horário e a duração da aula.";
  if (t.includes("SERIE_INVALIDA")) return "Confira os dias, o horário e as datas da série.";
  if (t.includes("CREF_INVALIDO")) return "Número do CREF inválido. Exemplo: 123456-G.";
  if (t.includes("UF_INVALIDA")) return "Escolha o estado do seu CREF.";
  if (t.includes("FOTO_CREF_INVALIDA")) return "Envie de novo a foto da carteira do CREF.";
  if (t.includes("MOTIVO_OBRIGATORIO")) return "Escreva o motivo.";
  if (t.includes("MOTIVO_LONGO")) return "O motivo pode ter até 500 letras.";
  if (t.includes("MOTIVO_INVALIDO")) return "Escreva o motivo (até 500 letras).";
  if (t.includes("SEGUNDO_FATOR_DESLIGADO")) return "A verificação em duas etapas desta conta já está desligada.";
  if (t.includes("CADASTRO_EM_ANALISE")) return "Disponível depois que o administrador aprovar seu cadastro.";
  if (t.includes("CADASTRO_JA_ATIVO")) return "Seu cadastro já está ativo e a página está no ar.";
  if (t.includes("CADASTRO_DESATIVADO")) return "Seu cadastro está desativado. Corrija o que foi pedido e envie para análise.";
  if (t.includes("ANALISE_SEM_NOME_OU_LINK")) return "Para enviar para análise, preencha pelo menos o nome e o link do perfil.";
  if (t.includes("SITUACAO_MUDOU")) return "A situação deste cadastro mudou. Recarregue a página e confira de novo.";
  if (t.includes("SITUACAO_INVALIDA")) return "Escolha uma situação da lista.";
  if (t.includes("NAO_E_PERSONAL")) return "Só personais podem fazer isso.";
  if (t.includes("CREF_NAO_ENCONTRADO")) return "Este pedido de CREF não está mais disponível.";
  if (t.includes("CREF_MUDOU")) return "Este pedido mudou desde que você abriu a fila. Recarregue a página e confira de novo.";
  if (t.includes("PERSONAL_NAO_ENCONTRADO")) return "Só personais podem enviar o CREF.";
  if (t.includes("DECISAO_INVALIDA")) return "Escolha verificar ou recusar.";
  if (t.includes("PLANO_DADOS_INVALIDOS")) return "Confira os dados do plano: limite de pelo menos 1 e preço sem valor negativo.";
  if (t.includes("PLANO_GRATIS_FIXO")) return "O plano Grátis tem preço zero e fica sempre ativo. Só o limite pode mudar.";
  if (t.includes("PLANO_GRATIS_LIMITE_MINIMO")) return "O plano Grátis precisa de pelo menos 10 itens.";
  if (t.includes("PLANO_NAO_DESATIVAVEL")) return "Este plano não pode ser desativado: ele é usado no mês livre de todo personal.";
  if (t.includes("PLANO_NAO_ENCONTRADO")) return "Não encontramos este plano.";
  if (t.includes("SEM_PERMISSAO")) return "Você não tem permissão para fazer isso.";
  if (t.includes("PAGAMENTO_INDISPONIVEL")) return "Os pagamentos estão indisponíveis agora. Tente de novo em instantes.";
  if (t.includes("PLANO_INVALIDO")) return "Escolha um dos planos pagos.";
  if (t.includes("ASSINATURA_EXISTENTE")) {
    return "Você já tem uma assinatura (ativa ou com pagamento pendente). Veja as opções em Meu plano.";
  }
  if (t.includes("ASSINATURA_EM_ANDAMENTO")) return "Sua assinatura já está sendo criada. Aguarde alguns segundos e atualize a página.";
  if (t.includes("ASSINATURA_NAO_SALVA")) return "Não foi possível concluir a assinatura e nada foi cobrado. Tente de novo em instantes.";
  if (t.includes("SEM_ASSINATURA")) return "Você ainda não tem uma assinatura ativa.";
  if (t.includes("MESMO_PLANO")) return "Este já é o seu plano.";
  if (t.includes("REGULARIZAR_ANTES")) return "Seu plano venceu e está nos 3 dias para regularizar. Primeiro renove o mês em aberto; depois você liga a renovação automática.";
  if (t.includes("TROCA_PELO_PLANO")) return "Seu plano ainda está valendo. Para mudar de plano, use Trocar em Meu plano.";
  if (t.includes("TROCA_EM_ABERTO")) return "Você tem uma taxa de descida de plano em aberto. Pague a taxa ou desista da descida antes de renovar.";
  if (t.includes("TROCA_EM_ANDAMENTO")) return "Sua troca de plano já está sendo feita. Aguarde um instante e atualize a página.";
  if (t.includes("DESCIDA_JA_AGENDADA")) return "Esta descida de plano já está paga e agendada para o próximo ciclo.";
  if (t.includes("TROCA_COM_MES_PAGO")) return "O próximo mês já está pago em outro plano. Você poderá trocar de plano quando ele começar.";
  if (t.includes("RENOVAR_SEM_PLANO")) return "Escolha um plano em Meu plano para continuar.";
  if (t.includes("ARREPENDIMENTO_FORA_DO_PRAZO")) {
    return "O prazo de 7 dias para desistir já passou. Você ainda pode cancelar a assinatura, sem multa.";
  }
  if (t.includes("PEDIDO_TEXTO_INVALIDO")) return "Escreva o seu pedido (até 2.000 letras).";
  if (t.includes("PEDIDOS_DEMAIS")) return "Você já tem 5 pedidos em aberto. Aguarde a resposta antes de fazer outro.";
  if (t.includes("RESPOSTA_INVALIDA")) return "Escreva a resposta (até 4.000 letras).";
  if (t.includes("PEDIDO_JA_RESPONDIDO")) return "Este pedido já foi respondido. Recarregue a página.";
  if (t.includes("PEDIDO_NAO_ENCONTRADO")) return "Não encontramos este pedido.";
  if (t.includes("FATURA_INDISPONIVEL")) return "A fatura ainda não está disponível. Atualize a página em instantes.";
  if (t.includes("EMPRESA_RAZAO_INVALIDA")) return "Informe a razão social (até 200 letras).";
  if (t.includes("EMPRESA_ENDERECO_INVALIDO")) return "O endereço pode ter até 300 letras.";
  if (t.includes("EMPRESA_EMAIL_INVALIDO")) return "Informe um e-mail válido.";
  if (t.includes("EMPRESA_DESENVOLVEDOR_INVALIDO")) return "Informe quem desenvolveu (até 200 letras).";
  if (t.includes("ACEITE_INVALIDO")) return "Não conseguimos registrar o aceite. Recarregue a página e tente de novo.";
  if (t.includes("CNPJ_INVALIDO")) return "CNPJ inválido. Confira os números.";
  if (t.includes("User already registered")) return "Este e-mail já tem uma conta.";
  if (t.includes("CPF_INVALIDO")) return "CPF inválido. Confira os números.";
  if (t.includes("ACEITE_OBRIGATORIO")) return "É preciso aceitar os termos de uso.";
  if (t.includes("NOME_INVALIDO")) return "Informe seu nome.";
  if (t.includes("CONTA_JA_CADASTRADA")) return "Esta conta já está cadastrada.";
  if (codigoDe(e) === "same_password") return "Escolha uma senha diferente da atual.";
  if (codigoDe(e) === "weak_password") return "A senha precisa ter pelo menos 8 caracteres.";
  return GENERICA;
}
