// Expurgo automático: apaga, de verdade, o que passou da guarda de 5 anos.
// * Antes de tudo, refaz as pendências no Asaas (0054): cancela as assinaturas de contas encerradas que
//   ficaram vivas e as cobranças órfãs, e volta o valor das assinaturas (reprocessarPendencias).
// * Contas com guardar_ate vencido (encerradas pelo personal ou desativadas pelo admin): primeiro a
//   assinatura no Asaas é cancelada (falhou: vira pendência e a conta fica para a próxima execução),
//   depois os arquivos do Storage, depois o usuário pela Admin API; as linhas vão em cascata (contas, personais,
//   alunos, agenda, assinaturas, cobranças, histórico). Ativo e admin nunca.
// * Alunos arquivados há mais de 5 anos (e os vínculos deles com aulas e séries).
// * Registros de acesso com mais de 6 meses (Marco Civil, art. 15; função da migração 0038).
// Cada etapa é independente: uma falha fica no log (só ids) e conta em "falhas", e as outras seguem.
// Idempotente: rodar de novo só apaga o que ainda estiver vencido. O resumo de cada execução fica em
// public.expurgos. Dependências injetáveis para o teste (as reais ficam em expurgo-servidor.ts).
import { createHash, timingSafeEqual } from "node:crypto";
import { codigoFalhaAsaas, reprocessarPendencias, type DepsPendencias } from "@/lib/asaas/pendencias";
import { ANOS_GUARDA } from "./encerrar";

export type ContaCandidata = {
  id: string;
  guardar_ate: string | null;
  encerrada_em: string | null;
  situacao_cadastro: string | null;
  admin: boolean;
};

export type ResumoExpurgo = {
  contas_apagadas: number;
  alunos_apagados: number;
  registros_acesso_apagados: number;
  /** Pendências no Asaas resolvidas nesta execução (0054). */
  pendencias_resolvidas: number;
  falhas: number;
};

export type DepsExpurgo = {
  agora: Date;
  listarContasVencidas: () => Promise<ContaCandidata[]>;
  /** Pendências no Asaas (refeitas antes de apagar contas). */
  pendencias: DepsPendencias;
  /** Id da assinatura da conta no Asaas, se houver. */
  assinaturaDaConta: (id: string) => Promise<string | null>;
  /** Todos os arquivos da conta nos buckets do personal. */
  apagarArquivos: (id: string) => Promise<void>;
  /** Apaga o usuário no Auth (cascata nas linhas). Usuário que já não existe conta como apagado. */
  apagarUsuario: (id: string) => Promise<void>;
  expurgarAlunos: (corte: Date) => Promise<number>;
  expurgarRegistrosAcesso: () => Promise<number>;
  gravarResumo: (r: ResumoExpurgo) => Promise<void>;
  /** Só ids e contagens: nunca mensagens de erro externas. */
  registrar: (mensagem: string) => void;
};

/** Soma anos no calendário (UTC). 29/02 num ano sem 29/02 vira 28/02, como o interval do Postgres. */
export function somarAnos(data: Date, anos: number): Date {
  const r = new Date(data.getTime());
  r.setUTCFullYear(r.getUTCFullYear() + anos);
  if (r.getUTCMonth() !== data.getUTCMonth()) r.setUTCDate(0);
  return r;
}

/**
 * Alunos arquivados até este instante são apagados: 5 anos atrás, menos 1 dia de folga (o banco recusa
 * um corte mais recente que 5 anos pelo relógio dele, e o relógio do servidor pode estar um pouco adiantado).
 */
export function corteAlunos(agora: Date): Date {
  return new Date(somarAnos(agora, -ANOS_GUARDA).getTime() - 86_400_000);
}

/** Segunda conferência (o banco já filtra): guarda vencida, nunca ativo/em análise, nunca admin. */
export function podeExpurgar(c: ContaCandidata, agora: Date): boolean {
  if (c.admin || !c.guardar_ate) return false;
  const vence = new Date(c.guardar_ate).getTime();
  if (!Number.isFinite(vence) || vence > agora.getTime()) return false;
  if (c.situacao_cadastro === null) return c.encerrada_em !== null;
  return c.encerrada_em !== null || c.situacao_cadastro === "desativado" || c.situacao_cadastro === "encerrado";
}

export async function executarExpurgo(d: DepsExpurgo): Promise<ResumoExpurgo> {
  const r: ResumoExpurgo = { contas_apagadas: 0, alunos_apagados: 0, registros_acesso_apagados: 0, pendencias_resolvidas: 0, falhas: 0 };

  try {
    const p = await reprocessarPendencias(d.pendencias);
    r.pendencias_resolvidas = p.resolvidas;
    r.falhas += p.falhas;
  } catch {
    r.falhas++;
    d.registrar("expurgo: falha ao refazer as pendências do Asaas");
  }

  let contas: ContaCandidata[] = [];
  try {
    contas = await d.listarContasVencidas();
  } catch {
    r.falhas++;
    d.registrar("expurgo: falha ao listar as contas vencidas");
  }
  for (const c of contas) {
    if (!podeExpurgar(c, d.agora)) {
      d.registrar(`expurgo: conta ${c.id} ignorada (não está vencida, é ativa ou é admin)`);
      continue;
    }
    // A assinatura no Asaas sai antes da conta: com a conta apagada, um pagamento não teria onde ser registrado.
    let sub: string | null;
    try {
      sub = await d.assinaturaDaConta(c.id);
    } catch {
      r.falhas++;
      d.registrar(`expurgo: falha ao ler a assinatura da conta ${c.id}; fica para a próxima execução`);
      continue;
    }
    if (sub) {
      try {
        await d.pendencias.cancelarAssinaturaAsaas(sub);
      } catch (e) {
        r.falhas++;
        d.registrar(`expurgo: falha ao cancelar a assinatura ${sub} da conta ${c.id}; fica para a próxima execução`);
        const assinatura = sub;
        await d.pendencias
          .registrarPendencia({ tipo: "cancelar_assinatura", asaasId: assinatura, personalId: c.id, erro: codigoFalhaAsaas(e) })
          .catch(() => d.registrar(`expurgo: falha ao registrar a pendência da assinatura ${assinatura}`));
        continue;
      }
    }
    try {
      await d.apagarArquivos(c.id);
    } catch {
      // Sem apagar os arquivos, o usuário fica: senão os arquivos ficariam órfãos no Storage.
      r.falhas++;
      d.registrar(`expurgo: falha ao apagar os arquivos da conta ${c.id}; fica para a próxima execução`);
      continue;
    }
    try {
      await d.apagarUsuario(c.id);
      r.contas_apagadas++;
    } catch {
      r.falhas++;
      d.registrar(`expurgo: falha ao apagar o usuário ${c.id}; fica para a próxima execução`);
    }
  }

  try {
    r.alunos_apagados = await d.expurgarAlunos(corteAlunos(d.agora));
  } catch {
    r.falhas++;
    d.registrar("expurgo: falha ao apagar os alunos arquivados vencidos");
  }

  try {
    r.registros_acesso_apagados = await d.expurgarRegistrosAcesso();
  } catch {
    r.falhas++;
    d.registrar("expurgo: falha ao apagar os registros de acesso vencidos");
  }

  try {
    await d.gravarResumo(r);
  } catch {
    d.registrar("expurgo: falha ao gravar o resumo da execução");
  }
  d.registrar(
    `expurgo: ${r.contas_apagadas} contas, ${r.alunos_apagados} alunos e ${r.registros_acesso_apagados} registros de acesso apagados; ${r.pendencias_resolvidas} pendências do Asaas resolvidas; ${r.falhas} falhas`,
  );
  return r;
}

/** Compara o segredo da rota em tempo constante. Sem segredo configurado, nunca confere. */
export function segredoConfere(recebido: string | null | undefined, esperado: string | null | undefined): boolean {
  if (!esperado || !recebido) return false;
  const a = createHash("sha256").update(recebido).digest();
  const b = createHash("sha256").update(esperado).digest();
  return timingSafeEqual(a, b);
}
