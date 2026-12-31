// Textos dos e-mails transacionais.
import type { Finalidade } from "@/lib/segundo-fator/servico";

const NOME = "Treinador e Treinados";

export function mensagemCodigo(codigo: string, finalidade: Finalidade): { assunto: string; texto: string; html: string } {
  const motivo = finalidade === "ligar"
    ? "Use este código para ligar a verificação em duas etapas na sua conta."
    : "Use este código para terminar de entrar na sua conta.";
  const assunto = `Seu código de verificação: ${codigo}`;
  const texto = [
    `${NOME}`,
    "",
    motivo,
    "",
    `Código: ${codigo}`,
    "",
    "O código vale por 10 minutos. Não passe este código para ninguém: a nossa equipe nunca pede o código.",
    "Se não foi você, troque a sua senha em Minha conta.",
  ].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;font-size:16px;color:#18181b">
<p><strong>${NOME}</strong></p>
<p>${motivo}</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:6px">${codigo}</p>
<p>O código vale por 10 minutos. Não passe este código para ninguém: a nossa equipe nunca pede o código.</p>
<p>Se não foi você, troque a sua senha em Minha conta.</p>
</div>`;
  return { assunto, texto, html };
}

// ---------------------------------------------------------------------------
// Cobrança da renovação: lembretes D-3, D-1 e D0 e o aviso dos 3 dias para regularizar.
// ---------------------------------------------------------------------------

/** Escapa texto para o HTML do e-mail (o nome vem do cadastro). */
function escapar(t: string): string {
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const dmEmail = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const brlEmail = (n: number) => `R$ ${n.toFixed(2).replace(".", ",")}`;
const primeiroNome = (nome: string) => nome.trim().split(/\s+/)[0] ?? "";

function montar(para: string, assunto: string, linhas: string[], link: string, rotuloLink: string): { para: string; assunto: string; texto: string; html: string } {
  const texto = [NOME, "", ...linhas, "", `${rotuloLink}: ${link}`].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;font-size:16px;color:#18181b">
<p><strong>${NOME}</strong></p>
${linhas.map((l) => `<p>${escapar(l)}</p>`).join("\n")}
<p><a href="${escapar(link)}" style="display:inline-block;background:#18181b;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">${escapar(rotuloLink)}</a></p>
</div>`;
  return { para, assunto, texto, html };
}

export function mensagemLembreteCobranca(d: {
  para: string;
  nome: string;
  plano: string;
  valor: number;
  vencimento: string;
  link: string;
  automatica: boolean;
  etapa: "D-3" | "D-1" | "D0";
}) {
  const quando = d.etapa === "D0" ? "vence hoje" : d.etapa === "D-1" ? "vence amanhã" : `vence em ${dmEmail(d.vencimento)}`;
  const assunto = `Seu plano ${quando}: renove para não perder os limites`;
  const linhas = [
    `Olá, ${primeiroNome(d.nome)}.`,
    `Seu ${d.plano} ${quando}. O próximo mês custa ${brlEmail(d.valor)}.`,
    d.automatica
      ? "A fatura da renovação automática já está disponível. Pague por Pix, cartão ou boleto pelo link abaixo."
      : "Sua renovação é manual: renove 1 mês pelo link abaixo, por Pix, cartão ou boleto.",
    "Se o pagamento não for confirmado, você ainda terá 3 dias depois do vencimento para regularizar.",
  ];
  return montar(d.para, assunto, linhas, d.link, d.automatica ? "Pagar a fatura" : "Renovar meu plano");
}

export function mensagemRegularizar(d: { para: string; nome: string; plano: string; venceu: string; ate: string; link: string }) {
  const assunto = `Seu plano venceu: regularize até ${dmEmail(d.ate)}`;
  const linhas = [
    `Olá, ${primeiroNome(d.nome)}.`,
    `O pagamento do seu ${d.plano}, que venceu em ${dmEmail(d.venceu)}, ainda não foi confirmado.`,
    `Você tem até ${dmEmail(d.ate)} para regularizar. Até lá tudo continua funcionando.`,
    "Depois disso, os itens acima do limite do plano Grátis ficam bloqueados (nada é apagado; volta tudo quando você pagar).",
  ];
  return montar(d.para, assunto, linhas, d.link, "Regularizar agora");
}
