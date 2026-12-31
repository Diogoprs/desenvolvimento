"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  cancelarAssinaturaAsaas,
  cobrancaPendenteDaAssinatura,
  criarAssinatura,
  criarClienteAsaas,
} from "@/lib/asaas/cliente";
import { cancelarMensalidadesAbertas, marcarCobrancaCancelada, trocasAbertas } from "@/lib/asaas/cobrancas-abertas";
import { arrependerNucleo, textoArrependimento, type DepsArrependimento, type ResultadoArrependimento } from "@/lib/asaas/arrependimento";
import { mensagemFalhaPagamento } from "@/lib/asaas/erros";
import { registrarPendenciaAsaas } from "@/lib/asaas/pendencias-servidor";
import {
  atualizarValorOuSimular,
  cancelarAssinaturaOuSimular,
  cancelarCobrancaOuSimular,
  criarCobrancaAvulsaOuSimular,
  estornarOuSimular,
} from "@/lib/asaas/simulado";
import {
  assinarNucleo,
  camposAoCancelarAssinatura,
  cobrarMesAvulsoNucleo,
  desistirDaTrocaNucleo,
  desligarRenovacaoAutomaticaNucleo,
  ligarRenovacaoAutomaticaNucleo,
  renovarNucleo,
  trocarPlanoNucleo,
  type AssinaturaAtual,
  type DepsAssinatura,
} from "@/lib/asaas/servico-assinatura";
import { mensagemDeErro } from "@/lib/erros";
import { rolarPlanosAgendados } from "@/lib/planos/rolar";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { usuarioVerificado } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";
import { cnpjValido, normalizarCnpj } from "@/lib/validacao/cnpj";

const ERRO_SESSAO = "Sua sessão expirou. Entre de novo.";
const esquemaPlano = z.enum(["plano1", "plano2", "plano3"], { message: "PLANO_INVALIDO" });
const esquemaCnpj = z
  .string()
  .optional()
  .transform((v) => (v ?? "").trim())
  .refine((v) => v === "" || cnpjValido(v), { message: "CNPJ_INVALIDO" });

type Resultado = { erro?: string; aviso?: string };
type ClienteServidor = Awaited<ReturnType<typeof criarClienteServidor>>;

function hojeSP(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

async function contexto() {
  const supabase = await criarClienteServidor();
  const data = { user: await usuarioVerificado(supabase) };
  return { supabase, uid: data.user?.id ?? null, email: data.user?.email ?? null };
}

async function lerAssinatura(supabase: ClienteServidor, uid: string): Promise<AssinaturaAtual | null> {
  await rolarPlanosAgendados(uid);
  const { data, error } = await supabase
    .from("assinaturas")
    .select(
      "plano_id, preco_contratado, valido_ate, plano_proximo, plano_proximo_desde, preco_proximo, asaas_customer_id, asaas_subscription_id, cpf_cnpj_cobranca",
    )
    .eq("personal_id", uid)
    .maybeSingle();
  if (error) throw new Error("Falha ao ler a assinatura.");
  if (!data) return null;
  return {
    ...(data as Omit<AssinaturaAtual, "preco_contratado" | "preco_proximo">),
    preco_contratado: Number(data.preco_contratado),
    preco_proximo: data.preco_proximo === null ? null : Number(data.preco_proximo),
  };
}

/** Dependências reais: leitura pela sessão; escrita em tabelas de cobrança só pelo service role. */
function depsReais(supabase: ClienteServidor, uid: string): DepsAssinatura {
  const admin = criarClienteAdmin();
  return {
    uid,
    hoje: hojeSP,
    async cadastro() {
      const { data } = await supabase.from("contas").select("criado_em").eq("id", uid).single();
      if (!data?.criado_em) return hojeSP();
      return new Date(data.criado_em).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    },
    lerAssinatura: () => lerAssinatura(supabase, uid),
    async precoDoPlano(id) {
      const { data } = await supabase.from("planos").select("nome, preco").eq("id", id).eq("ativo", true).maybeSingle();
      if (!data) throw new Error("PLANO_INVALIDO");
      return { nome: data.nome as string, preco: Number(data.preco) };
    },
    async reservar(planoId, preco) {
      const { data, error } = await admin.rpc("reservar_assinatura", { p_personal: uid, p_plano: planoId, p_preco: preco });
      if (error) throw new Error("Falha ao reservar a assinatura.");
      return data as "ok" | "existente" | "ocupado";
    },
    async liberarReserva() {
      const { error } = await admin.from("assinaturas").update({ reservado_em: null }).eq("personal_id", uid);
      if (error) throw new Error("Falha ao liberar a reserva.");
    },
    async gravar(campos) {
      const { error } = await admin
        .from("assinaturas")
        .update({ ...campos, atualizado_em: new Date().toISOString() })
        .eq("personal_id", uid);
      if (error) throw new Error("Falha ao salvar a assinatura.");
    },
    async registrarCobranca(c) {
      const { error } = await admin.from("cobrancas").upsert({ ...c, personal_id: uid, pago_em: null }, { onConflict: "id" });
      if (error) throw new Error("Falha ao registrar a cobrança.");
    },
    async renovacaoAberta() {
      const { data, error } = await admin
        .from("cobrancas")
        .select("id, plano_id, valor, fatura_url")
        .eq("personal_id", uid)
        .eq("tipo", "renovacao")
        .in("status", ["PENDENTE", "VENCIDA"])
        .maybeSingle();
      if (error) throw new Error("Falha ao ler a cobrança de renovação.");
      return data
        ? { id: data.id as string, plano_id: data.plano_id as string, valor: Number(data.valor), fatura_url: (data.fatura_url as string | null) ?? null }
        : null;
    },
    trocaAbertaNoCiclo: async (ciclo) => (await trocasAbertas(admin, uid, ciclo)).length > 0,
    trocasAbertas: () => trocasAbertas(admin, uid),
    async taxaDescidaAberta() {
      const { data, error } = await admin
        .from("cobrancas")
        .select("id, plano_id, valor, fatura_url, ciclo_valido_ate")
        .eq("personal_id", uid)
        .eq("tipo", "troca")
        .in("status", ["PENDENTE", "VENCIDA"])
        .order("vencimento", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw new Error("Falha ao ler a taxa de descida.");
      return data
        ? {
            id: data.id as string,
            plano_id: data.plano_id as string,
            valor: Number(data.valor),
            fatura_url: (data.fatura_url as string | null) ?? null,
            ciclo_valido_ate: (data.ciclo_valido_ate as string | null) ?? null,
          }
        : null;
    },
    async reservarTroca() {
      const { data, error } = await admin.rpc("reservar_troca", { p_personal: uid });
      if (error) throw new Error("Falha ao reservar a troca.");
      return data === true;
    },
    async liberarTroca() {
      const { error } = await admin.from("assinaturas").update({ troca_reservada_em: null }).eq("personal_id", uid);
      if (error) throw new Error("Falha ao liberar a troca.");
    },
    cancelarMensalidadesAbertas: () => cancelarMensalidadesAbertas(admin, uid),
    marcarCobrancaCancelada: (id) => marcarCobrancaCancelada(admin, uid, id),
    asaas: {
      criarCliente: (d) => criarClienteAsaas(d),
      criarAssinatura: (d) => criarAssinatura(d),
      atualizarValor: (id, v, o) => atualizarValorOuSimular(id, v, o?.pendentes ?? true),
      criarCobrancaAvulsa: (d) => criarCobrancaAvulsaOuSimular(d),
      cobrancaPendente: (id, status) => cobrancaPendenteDaAssinatura(id, undefined, status),
      cancelarAssinatura: (id) => cancelarAssinaturaAsaas(id),
      cancelarCobranca: (id) => cancelarCobrancaOuSimular(id),
    },
    esperar: (ms) => new Promise((r) => setTimeout(r, ms)),
    registrarFalha: (msg) => console.error(msg),
  };
}

/**
 * Contratar um plano. Com "Renovação automática" marcada, cria a assinatura recorrente no Asaas; sem ela
 * (o padrão, spec 6.16), cobra só 1 mês avulso. Nos dois casos abre a fatura.
 */
export async function assinar(planoId: string, cnpj?: string, renovacaoAutomatica = false): Promise<Resultado> {
  const plano = esquemaPlano.safeParse(planoId);
  if (!plano.success) return { erro: mensagemDeErro(plano.error.issues[0]?.message) };
  const doc = esquemaCnpj.safeParse(cnpj);
  if (!doc.success) return { erro: mensagemDeErro(doc.error.issues[0]?.message) };

  const { supabase, uid, email } = await contexto();
  if (!uid || !email) return { erro: ERRO_SESSAO };

  let fatura: string | null;
  try {
    const { data: conta } = await supabase.from("contas").select("nome, cpf").eq("id", uid).single();
    if (!conta) return { erro: ERRO_SESSAO };
    const cpfCnpj = normalizarCnpj(doc.data) || conta.cpf;
    const entrada = { planoId: plano.data, conta: { nome: conta.nome, cpf: conta.cpf, email }, cpfCnpj };
    const deps = depsReais(supabase, uid);
    ({ fatura } = renovacaoAutomatica === true ? await assinarNucleo(deps, entrada) : await cobrarMesAvulsoNucleo(deps, entrada));
  } catch (e) {
    return { erro: mensagemFalhaPagamento(e) };
  }
  revalidatePath("/painel/plano");
  if (!fatura) return { erro: "Assinatura criada. A fatura ainda não ficou pronta: atualize a página em instantes." };
  redirect(fatura);
}

export async function trocarPlano(novoPlanoId: string): Promise<Resultado> {
  const novo = esquemaPlano.safeParse(novoPlanoId);
  if (!novo.success) return { erro: mensagemDeErro(novo.error.issues[0]?.message) };
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };

  let r: Awaited<ReturnType<typeof trocarPlanoNucleo>>;
  try {
    r = await trocarPlanoNucleo(depsReais(supabase, uid), novo.data);
  } catch (e) {
    return { erro: mensagemFalhaPagamento(e) };
  }
  revalidatePath("/painel", "layout");
  // Descida: abre a fatura da taxa de R$ 10 (o plano menor só é agendado depois que ela for paga).
  if (r.fatura) redirect(r.fatura);
  if (r.tipo === "desfeita") return { aviso: "Descida cancelada: você continua no seu plano atual." };
  return { aviso: "Pronto: o plano novo já vale. O preço novo vem na próxima cobrança." };
}

export async function cancelarAssinatura(): Promise<Resultado> {
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  try {
    const atual = await lerAssinatura(supabase, uid);
    if (!atual?.asaas_subscription_id) throw new Error("SEM_ASSINATURA");
    await cancelarAssinaturaAsaas(atual.asaas_subscription_id);
    // O plano já pago vale até valido_ate; sem renovação depois disso. Com a primeira fatura em aberto,
    // o Asaas cancela a fatura junto e o personal volta a poder assinar.
    const { error } = await criarClienteAdmin()
      .from("assinaturas")
      .update({
        // Descida só agendada (sem taxa paga, sem data) sai; uma descida paga (com plano_proximo_desde)
        // continua agendada: a taxa de R$ 10 já foi paga e ela vale na próxima renovação manual.
        ...camposAoCancelarAssinatura(atual),
        atualizado_em: new Date().toISOString(),
      })
      .eq("personal_id", uid);
    if (error) throw new Error("Falha ao salvar a assinatura.");
    // Melhor esforço: o Asaas apagou as faturas em aberto; a cópia local deixa de contar como pendente/vencida.
    if (!(await cancelarMensalidadesAbertas(criarClienteAdmin(), uid))) {
      console.warn("cancelar assinatura: falha ao marcar as cobranças em aberto como canceladas");
    }
  } catch (e) {
    return { erro: mensagemFalhaPagamento(e) };
  }
  revalidatePath("/painel/plano");
  return {};
}

async function contaDoPersonal(supabase: ClienteServidor, uid: string, email: string) {
  const { data: conta } = await supabase.from("contas").select("nome, cpf").eq("id", uid).single();
  return conta ? { nome: conta.nome as string, cpf: conta.cpf as string, email } : null;
}

const dmPlano = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** "Renovar por 1 mês" (janela de renovação e tela do plano): abre a fatura do próximo mês. */
export async function renovar(): Promise<Resultado> {
  const { supabase, uid, email } = await contexto();
  if (!uid || !email) return { erro: ERRO_SESSAO };
  let fatura: string;
  try {
    const conta = await contaDoPersonal(supabase, uid, email);
    if (!conta) return { erro: ERRO_SESSAO };
    ({ fatura } = await renovarNucleo(depsReais(supabase, uid), conta));
  } catch (e) {
    return { erro: mensagemFalhaPagamento(e) };
  }
  revalidatePath("/painel/plano");
  redirect(fatura);
}

/**
 * Liga a renovação automática. Com o plano valendo, a primeira fatura vence no fim do mês pago e o
 * personal fica na tela; com o plano vencido, abre a fatura da assinatura nova.
 */
export async function ligarRenovacaoAutomatica(): Promise<Resultado> {
  const { supabase, uid, email } = await contexto();
  if (!uid || !email) return { erro: ERRO_SESSAO };
  let r: Awaited<ReturnType<typeof ligarRenovacaoAutomaticaNucleo>>;
  try {
    const conta = await contaDoPersonal(supabase, uid, email);
    if (!conta) return { erro: ERRO_SESSAO };
    r = await ligarRenovacaoAutomaticaNucleo(depsReais(supabase, uid), conta);
  } catch (e) {
    return { erro: mensagemFalhaPagamento(e) };
  }
  revalidatePath("/painel", "layout");
  if (r.vigente) {
    return {
      aviso: r.proximoVencimento
        ? `Renovação automática ligada. A próxima cobrança vence em ${dmPlano(r.proximoVencimento)}.`
        : "Renovação automática ligada.",
    };
  }
  if (!r.fatura) return { aviso: "Renovação automática ligada. A fatura ainda não ficou pronta: atualize a página em instantes." };
  redirect(r.fatura);
}

/**
 * Desliga a renovação automática: cancela a assinatura no Asaas e mantém o mês já pago (valido_ate) e a
 * descida agendada (vale na próxima renovação manual). Depois, o personal renova um mês de cada vez.
 */
export async function desligarRenovacaoAutomatica(): Promise<Resultado> {
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  let validoAte: string | null;
  try {
    ({ validoAte } = await desligarRenovacaoAutomaticaNucleo(depsReais(supabase, uid)));
  } catch (e) {
    return { erro: mensagemFalhaPagamento(e) };
  }
  revalidatePath("/painel", "layout");
  const vale = validoAte && validoAte >= hojeSP();
  return {
    aviso: vale
      ? `Renovação automática desligada. Seu plano vale até ${dmPlano(validoAte!)}; depois, renove um mês de cada vez.`
      : "Renovação automática desligada.",
  };
}

/** "Desistir da troca": cancela a taxa de troca em aberto; o plano atual segue e a renovação volta a ser permitida. */
export async function desistirDaTroca(): Promise<Resultado> {
  const { supabase, uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  try {
    await desistirDaTrocaNucleo(depsReais(supabase, uid));
  } catch (e) {
    return { erro: mensagemFalhaPagamento(e) };
  }
  revalidatePath("/painel", "layout");
  return { aviso: "Descida cancelada. Você segue no seu plano atual e já pode renovar." };
}

/** Dependências reais do arrependimento: leitura e escrita pelo service role, sempre presas ao uid da sessão. */
/** Campos da troca paga (0048): limpos ao desfazer a troca ou a contratação. */
const SEM_TROCA = { troca_arrependimento_desde: null, troca_plano_anterior: null, troca_preco_anterior: null, troca_cobranca: null };

function depsArrependimento(uid: string): DepsArrependimento {
  const admin = criarClienteAdmin();
  return {
    uid,
    hoje: hojeSP,
    async lerAssinatura() {
      await rolarPlanosAgendados(uid);
      const { data, error } = await admin
        .from("assinaturas")
        .select(
          "arrependimento_desde, asaas_subscription_id, troca_arrependimento_desde, troca_plano_anterior, troca_preco_anterior, troca_cobranca, plano_id, preco_contratado, plano_proximo, preco_proximo, plano_proximo_desde, valido_ate",
        )
        .eq("personal_id", uid)
        .maybeSingle();
      if (error) throw new Error("Falha ao ler a assinatura.");
      if (!data) return null;
      const texto = (v: unknown) => (v as string | null) ?? null;
      const numero = (v: unknown) => (v === null || v === undefined ? null : Number(v));
      return {
        arrependimento_desde: texto(data.arrependimento_desde),
        plano_id: data.plano_id as string,
        preco_contratado: Number(data.preco_contratado),
        plano_proximo_desde: texto(data.plano_proximo_desde),
        valido_ate: texto(data.valido_ate),
        asaas_subscription_id: texto(data.asaas_subscription_id),
        troca_arrependimento_desde: texto(data.troca_arrependimento_desde),
        troca_plano_anterior: texto(data.troca_plano_anterior),
        troca_preco_anterior: numero(data.troca_preco_anterior),
        troca_cobranca: texto(data.troca_cobranca),
        plano_proximo: texto(data.plano_proximo),
        preco_proximo: numero(data.preco_proximo),
      };
    },
    cancelarAssinaturaAsaas: (id) => cancelarAssinaturaOuSimular(id),
    async voltarSemAssinatura(desde) {
      const { data, error } = await admin
        .from("assinaturas")
        .update({
          asaas_subscription_id: null,
          valido_ate: null,
          plano_proximo: null,
          preco_proximo: null,
          plano_proximo_desde: null,
          fatura_pendente_url: null,
          arrependimento_desde: null,
          ...SEM_TROCA,
          arrependido_em: new Date().toISOString(),
          atualizado_em: new Date().toISOString(),
        })
        .eq("personal_id", uid)
        .eq("arrependimento_desde", desde)
        .select("personal_id");
      if (error) throw new Error("Falha ao salvar a assinatura.");
      return (data ?? []).length > 0;
    },
    async desfazerDescida(desde, cancelarAgendada) {
      let consulta = admin
        .from("assinaturas")
        .update({
          ...SEM_TROCA,
          ...(cancelarAgendada ? { plano_proximo: null, preco_proximo: null, plano_proximo_desde: null } : {}),
          arrependido_em: new Date().toISOString(),
          atualizado_em: new Date().toISOString(),
        })
        .eq("personal_id", uid)
        .eq("troca_arrependimento_desde", desde);
      // Só desfaz a descida se nenhum mês no plano menor foi pago desde a leitura (rr2).
      if (cancelarAgendada) consulta = consulta.eq("valido_ate", cancelarAgendada.validoAte).gt("plano_proximo_desde", cancelarAgendada.validoAte);
      const { data, error } = await consulta.select("personal_id");
      if (error) throw new Error("Falha ao salvar a assinatura.");
      return (data ?? []).length > 0;
    },
    async cobrancaPaga(id) {
      const { data, error } = await admin
        .from("cobrancas")
        .select("id, valor")
        .eq("id", id)
        .eq("personal_id", uid)
        .in("status", ["PAGA", "PAGA_FORA_DO_CICLO"])
        .maybeSingle();
      if (error) throw new Error("Falha ao ler a cobrança.");
      return data ? { id: data.id as string, valor: Number(data.valor) } : null;
    },
    async renovacoesAbertas() {
      const { data, error } = await admin
        .from("cobrancas")
        .select("id")
        .eq("personal_id", uid)
        .eq("tipo", "renovacao")
        .in("status", ["PENDENTE", "VENCIDA"]);
      if (error) throw new Error("Falha ao ler as cobranças.");
      return (data ?? []).map((c) => c.id as string);
    },
    atualizarValorAssinaturaAsaas: (id, valor) => atualizarValorOuSimular(id, valor),
    cancelarMensalidadesAbertas: () => cancelarMensalidadesAbertas(admin, uid),
    async cobrancasAbertas() {
      const { data, error } = await admin
        .from("cobrancas")
        .select("id")
        .eq("personal_id", uid)
        .in("tipo", ["troca", "renovacao"])
        .in("status", ["PENDENTE", "VENCIDA"]);
      if (error) throw new Error("Falha ao ler as cobranças.");
      return (data ?? []).map((c) => c.id as string);
    },
    cancelarCobrancaAsaas: (id) => cancelarCobrancaOuSimular(id),
    marcarCobrancaCancelada: (id) => marcarCobrancaCancelada(admin, uid, id),
    async cobrancasPagasDesde(desde) {
      const { data, error } = await admin
        .from("cobrancas")
        .select("id, valor, valor_estornado")
        .eq("personal_id", uid)
        .in("status", ["PAGA", "PAGA_FORA_DO_CICLO"])
        .gte("pago_em", desde)
        .order("pago_em");
      if (error) throw new Error("Falha ao ler as cobranças.");
      // O que já voltou por estorno parcial (desistência de troca) não entra de novo na conta.
      return (data ?? []).map((c) => ({ id: c.id as string, valor: (Math.round(Number(c.valor) * 100) - Math.round(Number(c.valor_estornado ?? 0) * 100)) / 100 }));
    },
    estornarAsaas: (id, valor) => estornarOuSimular(id, valor),
    async marcarEstorno(id, r) {
      const { error } = await admin
        .from("cobrancas")
        .update(
          r.ok
            ? { status: "ESTORNADA", estorno_em: new Date().toISOString(), estorno_falha: null }
            : { status: "ESTORNO_FALHOU", estorno_em: new Date().toISOString(), estorno_falha: r.falha },
        )
        .eq("id", id)
        .eq("personal_id", uid)
        .in("status", ["PAGA", "PAGA_FORA_DO_CICLO"]);
      if (error) throw new Error("Falha ao registrar o estorno.");
    },
    async registrarEvento(payload) {
      const { error } = await admin
        .from("eventos_asaas")
        .insert({ id: `arrependimento:${uid}:${Date.now()}`, tipo: "ARREPENDIMENTO", payload: { personal_id: uid, ...payload } });
      if (error) throw new Error("Falha ao registrar o arrependimento.");
    },
    registrarPendenciaValor: (sub, valor, erro) =>
      registrarPendenciaAsaas(admin, { tipo: "valor_assinatura", asaasId: sub, personalId: uid, valor, erro }),
    registrarFalha: (msg) => console.error(msg),
  };
}

/**
 * Arrependimento em 7 dias (CDC art. 49; spec 6.13): cancela a recorrência no Asaas, estorna o que foi
 * pago no prazo e volta à regra sem assinatura. Estornos em melhor esforço: o que o Asaas recusar fica
 * para o admin devolver (aparece em Assinaturas).
 */
export async function arrepender(): Promise<Resultado> {
  const { uid } = await contexto();
  if (!uid) return { erro: ERRO_SESSAO };
  let r: ResultadoArrependimento;
  try {
    r = await arrependerNucleo(depsArrependimento(uid));
  } catch (e) {
    return { erro: mensagemFalhaPagamento(e) };
  }
  revalidatePath("/painel", "layout");
  let nomes = new Map<string, string>();
  if (r.tipo === "troca") {
    const { data } = await criarClienteAdmin().from("planos").select("id, nome");
    nomes = new Map((data ?? []).map((x) => [x.id as string, x.nome as string]));
  }
  return { aviso: textoArrependimento(r, (id) => nomes.get(id) ?? id) };
}
