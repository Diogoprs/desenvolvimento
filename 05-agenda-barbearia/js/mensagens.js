/* ================== MENSAGENS PRONTAS (WhatsApp) ==================
   Todos os textos podem ser editados em Configurações → Mensagens.
   Variáveis: {nome} {data} {dia} {hora} {servico} {cabeleireiro} {valor} {sinal} {pix}
   {link} {barbearia} {endereco} {comoPagar} {prazoSinal} {horasDesistencia} {prazoConfirmacao} */
const MENSAGENS_PADRAO = {
  pedido_recebido: { titulo: 'Cliente avisa a barbearia (página de agendamento)', texto:
    'Olá! Acabei de pedir um horário pelo site:\n✂️ {servico}\n📅 {dia}, {data} às {hora}\n💈 Com {cabeleireiro}\nNome: {nome}\nAguardo a confirmação!' },
  aceito_pix: { titulo: 'Pedido aceito (falta o sinal)', texto:
    'Olá, {nome}! Seu horário foi aceito ✅\n📅 {dia}, {data} às {hora} com {cabeleireiro}\n✂️ {servico}\n\nPara garantir a vaga, faça o PIX de *{sinal}* (chave: {pix}) e mande o comprovante aqui em até {prazoSinal}h.\n\nLembrando: em caso de falta ou desistência com menos de {horasDesistencia}h, o valor não é devolvido.' },
  confirmado: { titulo: 'Horário confirmado', texto:
    'Tudo certo, {nome}! Seu horário está *confirmado* ✅\n📅 {dia}, {data} às {hora}\n💈 {cabeleireiro}\n✂️ {servico}\n📍 {endereco}\nTe esperamos na {barbearia}!' },
  recusado: { titulo: 'Pedido recusado', texto:
    'Olá, {nome}. Infelizmente não vamos conseguir atender no dia {data} às {hora} 😕\nSe quiser, escolha outro horário ou entre na fila de espera: {link}' },
  proposta: { titulo: 'Proposta de outro horário', texto:
    'Olá, {nome}! O horário que você pediu não deu, mas temos *{data} às {hora}* com {cabeleireiro}. Serve para você? Responda *SIM* para confirmar.' },
  remarcado: { titulo: 'Horário remarcado', texto:
    'Olá, {nome}! Seu horário foi remarcado para *{dia}, {data} às {hora}* com {cabeleireiro}. Qualquer dúvida, é só chamar.' },
  cancelado: { titulo: 'Cancelado pela barbearia', texto:
    'Olá, {nome}. Precisamos cancelar seu horário de {data} às {hora}, desculpe o transtorno 🙏\nSe você pagou o sinal, ele será devolvido ou fica como crédito para a próxima vez, como preferir.\nPara marcar de novo: {link}' },
  desistencia_recebida: { titulo: 'Cliente desistiu (com antecedência)', texto:
    'Olá, {nome}. Cancelamos seu horário de {data} às {hora}, como você pediu. Se pagou o sinal, vamos devolver ou deixar como crédito. Quando quiser voltar: {link}' },
  desistencia_retido: { titulo: 'Cliente desistiu (menos de 48h)', texto:
    'Olá, {nome}. Cancelamos seu horário de {data} às {hora}. Como a desistência foi com menos de {horasDesistencia}h, pela nossa regra o sinal não é devolvido. Quando quiser marcar de novo: {link}' },
  lembrete_vespera: { titulo: 'Lembrete da véspera', texto:
    'Oi, {nome}! Passando para lembrar do seu horário *amanhã, {data} às {hora}* com {cabeleireiro} ✂️ Até lá!' },
  lembrete_2h: { titulo: 'Lembrete 2h antes', texto:
    'Oi, {nome}! Seu horário é hoje às *{hora}* com {cabeleireiro}. Estamos te esperando 💈' },
  confirmar_presenca: { titulo: 'Confirmar presença (paga na hora)', texto:
    'Oi, {nome}! Seu horário é hoje às *{hora}* com {cabeleireiro}. Precisamos que confirme até {prazoConfirmacao} minutos antes.\nResponda *1* para confirmar ou *2* para desmarcar.' },
  prazo_sinal_vencido: { titulo: 'Vaga liberada (sinal não pago no prazo)', texto:
    'Olá, {nome}. Como não recebemos o sinal do horário de {data} às {hora} dentro do prazo, a vaga foi liberada. Se ainda quiser, é só marcar de novo: {link}' },
  lembrete_sinal: { titulo: 'Lembrete do sinal', texto:
    'Oi, {nome}! Ainda não recebemos o sinal de *{sinal}* do seu horário de {data} às {hora}. O PIX é {pix}. Mande o comprovante aqui para garantir a vaga 😉' },
  vaga_para_voce: { titulo: 'Vaga para quem estava na fila', texto:
    'Oi, {nome}! Abriu um horário *{dia}, {data} às {hora}* com {cabeleireiro} e ele é seu, porque você estava na fila de espera 🎉\n{comoPagar}\nSe não puder, responda *NÃO* para passarmos a vaga para o próximo.' },
  obrigado: { titulo: 'Obrigado (depois do atendimento)', texto:
    'Valeu pela preferência, {nome}! 💈 Esperamos que tenha curtido. Para marcar o próximo: {link}' },
  falta: { titulo: 'Cliente faltou', texto:
    'Oi, {nome}, sentimos sua falta hoje às {hora} 😕 Lembrando que, pela nossa regra, o sinal não é devolvido em caso de falta. Para marcar de novo: {link}' },
  aniversario: { titulo: 'Aniversário', texto:
    'Feliz aniversário, {nome}! 🎉 A {barbearia} deseja um ano incrível. Que tal comemorar com um visual novo? {link}' },
  fidelidade_premio: { titulo: 'Chegou na fidelidade', texto:
    'Parabéns, {nome}! 🎁 Você completou o cartão fidelidade da {barbearia} e ganhou {premio}. É só usar no próximo horário: {link}' },
  ausencia_whatsapp: { titulo: 'Mensagem de ausência (WhatsApp Business)', texto:
    'Olá! No momento estamos atendendo e não conseguimos responder 💈\nVocê pode ver os horários livres e marcar sozinho aqui: {link}\nSe não tiver horário, entre na fila de espera que avisamos quando abrir vaga!' },
  saudacao_whatsapp: { titulo: 'Saudação (WhatsApp Business)', texto:
    'Olá! Bem-vindo à {barbearia} ✂️\nPara agendar, escolha o serviço e o horário aqui: {link}\nTabela, regras e fila de espera também estão lá.' }
};

function textoMensagem(db, chave) {
  const cfg = db.config();
  const editado = cfg.mensagens && cfg.mensagens[chave];
  return editado || (MENSAGENS_PADRAO[chave] ? MENSAGENS_PADRAO[chave].texto : '');
}
function preencher(texto, vars) {
  return String(texto || '').replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m))
    // tira a linha que ficou só com um emoji porque a variável estava vazia (ex.: "📍 " sem endereço)
    .split('\n').filter(l => !/^\s*[^\s\w]{1,3}\s*$/u.test(l) || /[.!?…]/.test(l.trim())).join('\n');
}
function linkAgendamento(db) {
  const cfg = db.config();
  if (cfg.linkAgendamento) return cfg.linkAgendamento;
  return cfg.estabelecimento.whats ? 'chame no WhatsApp ' + fmtTelefone(cfg.estabelecimento.whats) : 'chame no WhatsApp';
}
function linkWhats(telefone, texto) {
  const d = normalizarTelefone(telefone);
  return 'https://wa.me/' + (d ? '55' + d : '') + '?text=' + encodeURIComponent(texto || '');
}
function varsBase(db) {
  const cfg = db.config(), r = cfg.regras, e = cfg.estabelecimento;
  return {
    barbearia: e.nome, pix: e.pix || '(chave PIX)', endereco: e.endereco || '', link: linkAgendamento(db),
    prazoSinal: r.prazoSinalHoras, horasDesistencia: r.horasDesistencia, prazoConfirmacao: r.prazoConfirmacaoMin
  };
}
function varsAgendamento(db, ag) {
  const cli = db.pegar('clientes', ag.clienteId) || {};
  const ini = (ag.situacao === 'proposta' && ag.proposta) ? ag.proposta.inicio : ag.inicio;
  const cabId = (ag.situacao === 'proposta' && ag.proposta) ? ag.proposta.cabId : (ag.cabId || ag.cabReserva);
  const cab = db.pegar('cabeleireiros', cabId) || {};
  const servs = _servicos(db, ag.servicos);
  const v = varsBase(db);
  const sinal = Math.max(0, (ag.sinal.exigido || 0) - (ag.sinal.pago || 0));
  return Object.assign(v, {
    nome: (cli.nome || '').split(' ')[0] || 'tudo bem', data: fmtData(ini.slice(0, 10)), dia: fmtDiaSemana(ini.slice(0, 10)),
    hora: ini.slice(11, 16), servico: servs.map(s => s.nome).join(' + '),
    cabeleireiro: ag.semPreferencia && !ag.cabId ? 'nossa equipe' : (cab.nome || ''),
    valor: fmtMoeda(ag.valor), sinal: fmtMoeda(sinal || ag.sinal.exigido),
    comoPagar: ag.pagamento === 'ato'
      ? 'O pagamento é na hora. Só confirme sua presença respondendo *SIM*.'
      : 'Para garantir, faça o PIX de *' + fmtMoeda(sinal || ag.sinal.exigido) + '* (chave: ' + v.pix + ') e mande o comprovante aqui.'
  });
}
function mensagemPara(db, ag, chave) {
  const cli = db.pegar('clientes', ag.clienteId) || {};
  const texto = preencher(textoMensagem(db, chave), varsAgendamento(db, ag));
  return { texto, url: linkWhats(cli.telefone, texto) };
}
function mensagemParaBarbearia(db, ag) {
  const texto = preencher(textoMensagem(db, 'pedido_recebido'), Object.assign(varsAgendamento(db, ag), { nome: (db.pegar('clientes', ag.clienteId) || {}).nome || '' }));
  return { texto, url: linkWhats(db.config().estabelecimento.whats, texto) };
}
/** Texto e link de uma mensagem sugerida (com ou sem agendamento). */
function mensagemDaSugestao(db, s) {
  const ag = s.agendamentoId && db.pegar('agendamentos', s.agendamentoId);
  if (ag) return mensagemPara(db, ag, s.chave);
  const cli = db.pegar('clientes', s.clienteId) || {};
  const vars = Object.assign(varsBase(db), { nome: (cli.nome || '').split(' ')[0] }, s.vars || {});
  const texto = preencher(textoMensagem(db, s.chave), vars);
  return { texto, url: linkWhats(cli.telefone, texto) };
}
