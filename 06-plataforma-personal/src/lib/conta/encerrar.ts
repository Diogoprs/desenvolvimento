// Encerrar minha conta.
// Nada é apagado na hora: os dados ficam guardados por 5 anos e o expurgo apaga depois.
// Regras, com dependências injetáveis para o teste:
// 1. Lê no banco a assinatura e as taxas de troca em aberto (só os ids do Asaas). Se a leitura falhar,
//    aborta sem mudar nada (senão a conta ficaria encerrada com a cobrança recorrente ativa e sem id).
// 2. Encerra no banco (RPC encerrar_conta pela service_role, atômica, só depois da nova prova de identidade; 0062): situação 'encerrado', página fora do ar,
//    guardar_ate = agora + 5 anos. Daqui em diante a barreira do banco bloqueia toda leitura e escrita
//    da conta. Se falhar, para aqui: a conta continua como estava e a pessoa pode tentar de novo.
// 3. Tira a página pública do cache.
// 4. Bane o login pela Admin API (sem apagar o usuário). Melhor esforço: se falhar, fica no log; o banco
//    já barra tudo e o proxy/entrar recusam a conta encerrada.
// 5. Cancela no Asaas, em melhor esforço: a assinatura (e, se deu certo, limpa a cópia local e marca as
//    mensalidades em aberto como canceladas) e as taxas de troca pendentes. Uma falha vira pendência no
//    Asaas (0054): a rotina diária do expurgo tenta de novo e o admin vê em /admin/assinaturas.
import { codigoFalhaAsaas, type NovaPendencia } from "@/lib/asaas/pendencias";

/** Palavra que a pessoa digita para confirmar. */
export const PALAVRA_ENCERRAR = "ENCERRAR";

/** Mensagem para quem tenta entrar ou se cadastrar de novo com uma conta encerrada. */
export const MSG_CONTA_ENCERRADA = "Esta conta foi encerrada. Fale com o suporte para reativar.";

/**
 * Cadastro com o e-mail ou o CPF de uma conta encerrada: mensagem genérica, que não diz qual dos dois bateu
 * nem confirma a conta. Vale na checagem antes do login e no registrar_conta.
 */
export const MSG_CADASTRO_RECUSADO =
  "Não foi possível concluir o cadastro com estes dados. Se você já teve uma conta aqui, fale com o suporte.";

/** Banimento do login pela Admin API (~100 anos) e o valor que desfaz (reativar conta). */
export const DURACAO_BANIMENTO = "876000h";
export const SEM_BANIMENTO = "none";

/** Anos de guarda dos dados depois do encerramento ou da desativação. */
export const ANOS_GUARDA = 5;

export const BUCKETS_DO_PERSONAL = ["avatares", "portfolio", "cref"] as const;
export type BucketDoPersonal = (typeof BUCKETS_DO_PERSONAL)[number];

export type DepsEncerrarConta = {
  uid: string;
  lerCobrancaAsaas: () => Promise<{ assinatura: string | null; cobrancasPendentes: string[] }>;
  encerrarNoBanco: () => Promise<{ slug: string | null }>;
  tirarDoCache: (slug: string) => void | Promise<void>;
  banirLogin: () => Promise<void>;
  cancelarAssinatura: (id: string) => Promise<void>;
  /** Depois de o Asaas cancelar: tira o id da assinatura local e marca as mensalidades em aberto como canceladas. */
  limparAssinatura: () => Promise<void>;
  cancelarCobranca: (id: string) => Promise<void>;
  /** Cancelamento no Asaas que falhou: fica como pendência (0054), refeita pela rotina diária do expurgo. */
  registrarPendencia: (p: NovaPendencia) => Promise<void>;
  /** Nunca recebe mensagens de erro externas (podem ter dados pessoais), só ids. */
  registrar: (mensagem: string) => void;
};

export async function encerrarContaNucleo(d: DepsEncerrarConta): Promise<void> {
  let asaas: { assinatura: string | null; cobrancasPendentes: string[] };
  try {
    asaas = await d.lerCobrancaAsaas();
  } catch {
    d.registrar(`encerrarConta: falha ao ler a assinatura do personal ${d.uid}`);
    throw new Error("FALHA_LER_ASSINATURA");
  }

  let slug: string | null;
  try {
    ({ slug } = await d.encerrarNoBanco());
  } catch {
    d.registrar(`encerrarConta: falha ao encerrar no banco a conta ${d.uid}`);
    throw new Error("FALHA_ENCERRAR");
  }

  if (slug) {
    try {
      await d.tirarDoCache(slug);
    } catch {
      d.registrar(`encerrarConta: falha ao limpar o cache da página do personal ${d.uid}`);
    }
  }

  await d.banirLogin().catch(() => d.registrar(`encerrarConta: falha ao banir o login da conta ${d.uid} (o banco já bloqueia)`));

  if (asaas.assinatura) {
    const id = asaas.assinatura;
    try {
      await d.cancelarAssinatura(id);
      await d.limparAssinatura().catch(() =>
        d.registrar(`encerrarConta: assinatura ${id} cancelada no Asaas, mas a cópia local não foi atualizada (personal ${d.uid})`),
      );
    } catch (e) {
      d.registrar(`encerrarConta: falha ao cancelar a assinatura ${id} no Asaas (personal ${d.uid}); fica pendente`);
      await d
        .registrarPendencia({ tipo: "cancelar_assinatura", asaasId: id, personalId: d.uid, erro: codigoFalhaAsaas(e) })
        .catch(() => d.registrar(`encerrarConta: falha ao registrar a pendência da assinatura ${id} (personal ${d.uid})`));
    }
  }
  for (const id of asaas.cobrancasPendentes) {
    try {
      await d.cancelarCobranca(id);
    } catch (e) {
      d.registrar(`encerrarConta: falha ao cancelar a cobrança ${id} no Asaas (personal ${d.uid}); fica pendente`);
      await d
        .registrarPendencia({ tipo: "cancelar_cobranca", asaasId: id, personalId: d.uid, erro: codigoFalhaAsaas(e) })
        .catch(() => d.registrar(`encerrarConta: falha ao registrar a pendência da cobrança ${id} (personal ${d.uid})`));
    }
  }
}
