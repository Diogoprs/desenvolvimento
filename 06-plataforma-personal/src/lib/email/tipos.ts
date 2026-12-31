/** Uma mensagem de e-mail transacional (texto simples e HTML). */
export type MensagemEmail = {
  para: string;
  assunto: string;
  texto: string;
  html: string;
};
