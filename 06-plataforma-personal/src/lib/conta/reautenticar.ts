// Nova prova de identidade antes de ações sensíveis: trocar a senha e encerrar a conta (Task H2, A;
// revisão da Task 17, M7). Com um cookie de sessão roubado, sem isso dava para trocar a senha (e derrubar
// o dono) ou encerrar a conta.
// - Conta com senha: digita a senha atual. Cada tentativa conta no limite (5 por hora por conta, no mesmo
//   contador do cadastro, consultas_cadastro/consumir_consulta_cadastro da 0057); a senha certa devolve a
//   tentativa, então só as erradas ficam contando. A contagem vem antes da conferência, para pedidos em
//   paralelo não passarem do limite.
// - Conta só do Google (sem senha): vale se esta sessão entrou há menos de 10 minutos (claim amr do token);
//   senão, pede para sair e entrar de novo.
// - Qualquer falha (limite, Auth) recusa: nunca deixa passar sem a prova.
// Dependências injetáveis para o teste; as reais ficam em reautenticar-servidor.ts.

export const LIMITE_REAUTENTICACAO_POR_HORA = 5;
export const MINUTOS_ENTRADA_RECENTE = 10;

export const MSG_SENHA_ATUAL = "Digite sua senha atual.";
export const MSG_SENHA_ERRADA = "Senha atual incorreta.";
export const MSG_MUITAS_TENTATIVAS = "Muitas tentativas com a senha errada. Espere uma hora e tente de novo.";
export const MSG_ENTRE_DE_NOVO =
  "Por segurança, saia da conta e entre de novo com o Google. Depois, faça isso em até 10 minutos.";
export const MSG_FALHA_REAUTENTICAR = "Não conseguimos confirmar que é você agora. Tente de novo em instantes.";

/** Campo do formulário com a senha atual. */
export const CAMPO_SENHA_ATUAL = "senhaAtual";

export type ResultadoReautenticar = { erro?: string; campos?: Record<string, string> } | null;

export type DepsReautenticar = {
  /** A conta entra com e-mail e senha (identidade "email"). */
  temSenha: boolean;
  /** Instante (segundos desde 1970) da última entrada desta sessão, do claim amr; null se não houver. */
  entradaEm: number | null;
  agoraMs: number;
  /** Conta uma tentativa (limite por hora). false = passou do limite (nada é contado). Lança em falha. */
  consumirTentativa(): Promise<boolean>;
  /** Tira a última tentativa contada (senha certa). */
  devolverTentativa(): Promise<void>;
  /** Confere a senha no Auth sem trocar a sessão atual. Lança em falha que não seja senha errada. */
  conferirSenha(senha: string): Promise<"certa" | "errada">;
};

type UsuarioAuth = {
  app_metadata?: { provider?: unknown; providers?: unknown } | null;
  identities?: { provider: string }[] | null;
};

/** A conta tem login por e-mail e senha? Conta só do Google, não. */
export function contaTemSenha(u: UsuarioAuth): boolean {
  const provedores = u.app_metadata?.providers;
  if (Array.isArray(provedores) && provedores.length > 0) return provedores.includes("email");
  if (Array.isArray(u.identities) && u.identities.length > 0) return u.identities.some((i) => i.provider === "email");
  return u.app_metadata?.provider === "email";
}

/**
 * Métodos de entrada que contam como prova recente: os que pedem o Google, a senha ou a caixa de e-mail.
 * Fator extra (totp, mfa/*, phone) não conta: quem já tem a sessão pode cadastrar o próprio TOTP e
 * "renovar" o amr sem nunca provar que é o dono.
 */
export const METODOS_ENTRADA_PRIMARIA = ["oauth", "password", "otp", "magiclink", "recovery"] as const;

/** Instante (segundos) mais recente do claim amr (formato detalhado), só dos métodos primários. null se não houver. */
export function ultimaEntrada(amr: unknown): number | null {
  if (!Array.isArray(amr)) return null;
  const primarios: readonly string[] = METODOS_ENTRADA_PRIMARIA;
  const instantes = amr
    .filter((e) => e && typeof e === "object" && primarios.includes(String((e as { method?: unknown }).method)))
    .map((e) => (e as { timestamp?: unknown }).timestamp)
    .filter((t): t is number => typeof t === "number" && Number.isFinite(t));
  return instantes.length > 0 ? Math.max(...instantes) : null;
}

/** null = pode seguir; senão, a mensagem (geral ou do campo da senha atual). */
export async function reautenticarNucleo(senha: string, d: DepsReautenticar): Promise<ResultadoReautenticar> {
  if (!d.temSenha) {
    const recente = d.entradaEm !== null && d.agoraMs - d.entradaEm * 1000 <= MINUTOS_ENTRADA_RECENTE * 60_000;
    return recente ? null : { erro: MSG_ENTRE_DE_NOVO };
  }

  if (!senha.trim()) return { campos: { [CAMPO_SENHA_ATUAL]: MSG_SENHA_ATUAL } };

  try {
    if (!(await d.consumirTentativa())) return { erro: MSG_MUITAS_TENTATIVAS };
  } catch {
    return { erro: MSG_FALHA_REAUTENTICAR };
  }

  let resultado: "certa" | "errada";
  try {
    resultado = await d.conferirSenha(senha);
  } catch {
    // Não foi culpa da pessoa: a tentativa não conta.
    await d.devolverTentativa().catch(() => undefined);
    return { erro: MSG_FALHA_REAUTENTICAR };
  }
  if (resultado === "errada") return { campos: { [CAMPO_SENHA_ATUAL]: MSG_SENHA_ERRADA } };
  await d.devolverTentativa().catch(() => undefined);
  return null;
}
