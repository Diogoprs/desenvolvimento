/* ================== TELAS HOJE E PEDIDOS ================== */
const NOMES_SITUACAO = {
  solicitado: 'Pedido novo', aguardando_sinal: 'Aguardando sinal', confirmado: 'Confirmado', proposta: 'Outro horário proposto',
  concluido: 'Concluído', faltou: 'Faltou', cancelado: 'Cancelado', recusado: 'Recusado'
};
const NOMES_PAGAMENTO = { sinal: 'Sinal antecipado', total: 'Pagamento total antecipado', ato: 'Paga na hora' };

function nomeCab(id) { const c = id && db.pegar('cabeleireiros', id); return c ? c.nome : 'Sem preferência'; }
function nomeServicos(ids) { return _servicos(db, ids).map(s => s.nome).join(' + '); }
function haQuanto(desde, agora) {
  const m = Math.max(0, diffMin(desde, agora));
  return m < 60 ? 'há ' + m + ' min' : 'há ' + Math.floor(m / 60) + 'h' + (m % 60 ? p2(m % 60) : '');
}

/* ---------- cartão de agendamento ---------- */
function cardAgendamento(ag, { acoes = [], agora = agoraLocal(), atrasado = false, extra = '' } = {}) {
  const cli = db.pegar('clientes', ag.clienteId) || {};
  const ini = ag.situacao === 'proposta' && ag.proposta ? ag.proposta.inicio : ag.inicio;
  const cabId = ag.situacao === 'proposta' && ag.proposta ? ag.proposta.cabId : (ag.cabId || ag.cabReserva);
  const sinal = ag.sinal || {};
  const botoes = {
    aceitar: '<button class="btn ok" onclick="acAceitar(\'' + ag.id + '\')" title="Aceitar o pedido. Se tiver sinal, o cliente recebe o PIX para pagar.">✅ Aceitar</button>',
    outro: '<button class="btn sec" onclick="acProporHorario(\'' + ag.id + '\')" title="Propor outro dia ou horário ao cliente">🕑 Outro horário</button>',
    recusar: '<button class="btn perigo" onclick="acRecusar(\'' + ag.id + '\')" title="Não aceitar este pedido">✖ Recusar</button>',
    pegar: '<button class="btn ouro" onclick="acPegar(\'' + ag.id + '\')" title="O cliente não escolheu cabeleireiro: pegue o pedido para você">🙋 Pegar</button>',
    sinal: '<button class="btn ok" onclick="acSinal(\'' + ag.id + '\')" title="Marcar que o sinal foi pago">💰 Sinal recebido</button>',
    liberar: '<button class="btn perigo" onclick="acLiberar(\'' + ag.id + '\')" title="Cancelar e liberar o horário para outra pessoa">🔓 Liberar vaga</button>',
    aceitouProposta: '<button class="btn ok" onclick="acAceitouProposta(\'' + ag.id + '\')" title="O cliente respondeu que aceita o novo horário">👍 Cliente aceitou</button>',
    concluir: '<button class="btn ok" onclick="acConcluir(\'' + ag.id + '\')" title="Atendimento feito">✔ Concluir</button>',
    falta: '<button class="btn sec" onclick="acFalta(\'' + ag.id + '\')" title="O cliente não veio">🚫 Faltou</button>',
    remarcar: '<button class="btn sec" onclick="acRemarcar(\'' + ag.id + '\')" title="Mudar dia, hora ou cabeleireiro">📅 Remarcar</button>',
    cancelar: '<button class="btn perigo" onclick="acCancelar(\'' + ag.id + '\')" title="Cancelar este horário">✖ Cancelar</button>',
    confirmou: '<button class="btn ok" onclick="acConfirmou(\'' + ag.id + '\')" title="O cliente respondeu confirmando a presença">👍 Confirmou</button>',
    manter: '<button class="btn sec" onclick="acConfirmou(\'' + ag.id + '\')" title="Manter o horário mesmo sem confirmação">Manter</button>',
    filaOk: '<button class="btn ok" onclick="acFilaOk(\'' + ag.id + '\')" title="A pessoa da fila respondeu que quer a vaga">👍 Aceitou</button>',
    naoQuis: '<button class="btn perigo" onclick="acNaoQuis(\'' + ag.id + '\')" title="A pessoa não quis ou não respondeu: a vaga passa para o próximo da fila">👎 Não quis</button>',
    credito: cli.credito > 0 && sinal.pago < sinal.exigido ? '<button class="btn ouro" onclick="aplicarAcao(usarCredito(db,\'' + ag.id + '\',quem()))" title="Usar o crédito do cliente como sinal">Usar crédito (' + fmtMoeda(cli.credito) + ')</button>' : '',
    whats: '<a class="btn whats" href="' + esc(linkWhats(cli.telefone, 'Olá, ' + (cli.nome || '').split(' ')[0] + '!')) + '" target="_blank" rel="noopener" title="Conversar com o cliente no WhatsApp">📲</a>'
  };
  const pagInfo = ag.pagamento === 'ato' ? 'Paga na hora' + (ag.presenca === 'confirmada' ? ' · presença confirmada' : ag.presenca === 'pendente' ? ' · falta confirmar presença' : '')
    : NOMES_PAGAMENTO[ag.pagamento] + ': ' + fmtMoeda(sinal.pago || 0) + ' de ' + fmtMoeda(sinal.exigido || 0);
  return '<div class="cartao ag ' + ag.situacao + (atrasado ? ' atrasado' : '') + '">' +
    '<div class="linha1"><span class="hora">' + fmtData(ini.slice(0, 10)) + ' · ' + ini.slice(11, 16) + '</span><span class="selo ' + ag.situacao + '">' + NOMES_SITUACAO[ag.situacao] + '</span></div>' +
    '<div><b>' + esc(cli.nome || 'Sem nome') + '</b> · ' + esc(fmtTelefone(cli.telefone)) + (cli.obs ? ' <span title="' + esc(cli.obs) + '">📝</span>' : '') + '</div>' +
    '<div class="info">✂️ ' + esc(nomeServicos(ag.servicos)) + ' · ' + fmtMoeda(ag.valor) + ' · ' + ag.duracao + ' min</div>' +
    '<div class="info">💈 ' + esc(nomeCab(cabId)) + (ag.semPreferencia && !ag.cabId ? ' (cliente sem preferência)' : '') + ' · ' + esc(pagInfo) + '</div>' +
    (ag.situacao === 'proposta' ? '<div class="info">Pedido original: ' + fmtDataHora(ag.inicio) + '</div>' : '') +
    (ag.doFila && ag.doFila.resposta === 'pendente' ? '<div class="info">🔁 Veio da fila de espera — esperando a resposta da pessoa</div>' : '') +
    (atrasado ? '<div class="info" style="color:#ff8a9a">⏰ Esperando resposta ' + haQuanto(ag.criadoEm, agora) + '</div>' : '') +
    (sinal.comprovante ? '<img class="comprovante-mini" src="' + esc(sinal.comprovante) + '" alt="Comprovante" title="Comprovante enviado pelo cliente (toque para ampliar)" onclick="verComprovante(\'' + ag.id + '\')">' : '') +
    extra +
    '<div class="acoes">' + acoes.map(a => botoes[a] || a).join('') + '</div></div>';
}

/* ---------- Hoje ---------- */
function secao(titulo, conteudo, vazio) {
  if (!conteudo && !vazio) return '';
  return '<section class="secao"><h2>' + titulo + '</h2>' + (conteudo ? '<div class="grade-cards">' + conteudo + '</div>' : '<div class="vazio">' + vazio + '</div>') + '</section>';
}
function renderHoje(agora = agoraLocal()) {
  expirarFila(db, agora.slice(0, 10));
  const p = pendencias(db, agora);
  const vis = arr => arr.filter(vejoAgendamento);
  const sugs = sugestoesPendentes(db).filter(s => { if (souDono()) return true; const ag = s.agendamentoId && db.pegar('agendamentos', s.agendamentoId); return !ag || vejoAgendamento(ag); });
  const atrasados = p.pedidosAtrasados.map(a => a.id);
  let h = '';
  h += secao('📩 Mensagens a enviar', sugs.map(cartaoSugestao).join(''));
  h += secao('🛒 Pedidos novos', vis(p.pedidosNovos).map(a => cardAgendamento(a, { acoes: (!a.cabId ? ['pegar'] : []).concat(['aceitar', 'outro', 'recusar']), agora, atrasado: atrasados.includes(a.id) })).join(''));
  const vencidos = p.sinalVencido.map(a => a.id);
  h += secao('⏳ Aguardando sinal', vis(p.aguardandoSinal).map(a => {
    const vence = a.aceitoEm ? somarMin(a.aceitoEm, db.config().regras.prazoSinalHoras * 60) : null;
    const extra = a.sinal.comprovante ? '<div class="info" style="color:#6be39a">📎 Comprovante enviado — confira e marque o sinal</div>'
      : vence ? '<div class="info"' + (vencidos.includes(a.id) ? ' style="color:#ff8a9a">⚠️ Prazo do sinal venceu às ' : '>Prazo do sinal: até ') + fmtDataHora(vence) + '</div>' : '';
    return cardAgendamento(a, { acoes: ['sinal', 'credito'].concat(vencidos.includes(a.id) ? ['liberar'] : []).concat([botaoWhats(a, 'lembrete_sinal', 'Lembrar do sinal')]), agora, extra });
  }).join(''));
  h += secao('🕑 Esperando o cliente responder o outro horário', vis(p.propostas).map(a => cardAgendamento(a, { acoes: ['aceitouProposta', 'recusar', botaoWhats(a, 'proposta', 'Reenviar proposta')], agora })).join(''));
  h += secao('🔁 Vagas passadas para quem estava na fila', vis(p.doFilaPendentes).map(a => cardAgendamento(a, { acoes: ['filaOk', 'naoQuis', botaoWhats(a, 'vaga_para_voce', 'Avisar de novo')], agora })).join(''));
  h += secao('✂️ Próximos atendimentos de hoje', vis(p.proximos).map(a => cardAgendamento(a, { acoes: ['concluir', 'falta', 'remarcar', 'cancelar', 'whats'], agora })).join(''), 'Nenhum atendimento para hoje.');
  const nomesLembrete = { vespera: ['lembrete_vespera', 'Lembrete de amanhã'], duasHoras: ['lembrete_2h', 'Lembrete de daqui a pouco'], confirmacao: ['confirmar_presenca', 'Pedir confirmação'] };
  h += secao('🔔 Lembretes e confirmações a enviar', p.lembretes.filter(l => vejoAgendamento(l.ag)).map(l =>
    cardAgendamento(l.ag, { acoes: [botaoWhats(l.ag, nomesLembrete[l.tipo][0], nomesLembrete[l.tipo][1], l.tipo)].concat(l.tipo === 'confirmacao' ? ['confirmou'] : []), agora })).join(''));
  h += secao('❗ Não confirmaram até ' + db.config().regras.prazoConfirmacaoMin + ' min antes', vis(p.semConfirmacao).map(a => cardAgendamento(a, { acoes: ['confirmou', 'manter', 'liberar'], agora })).join(''));
  const vagas = vagasAbertasHoje(db, agora).filter(v => souDono() || v.cabId === meuCabId());
  h += secao('🪑 Horários livres hoje', vagas.map(v => '<div class="cartao"><div class="linha1"><span class="hora">' + v.inicio.slice(11, 16) + ' – ' + v.fim.slice(11, 16) + '</span></div>' +
    '<div class="info">💈 ' + esc(nomeCab(v.cabId)) + '</div><div class="acoes">' +
    '<button class="btn ouro" onclick="postar(\'vaga_disponivel\',{data:\'' + fmtData(v.inicio.slice(0, 10)) + '\',hora:\'' + v.inicio.slice(11, 16) + '\',cabeleireiro:\'' + esc(nomeCab(v.cabId)).replace(/'/g, '') + '\'})" title="Gera o post de vaga disponível para o Status do WhatsApp">📣 Postar no Status</button>' +
    '<button class="btn sec" onclick="abrirMarcar(\'' + v.cabId + '\',\'' + v.inicio + '\')" title="Marcar um cliente neste horário">➕ Marcar aqui</button></div></div>').join(''));
  return h || '<div class="vazio">Tudo em dia por aqui ✨</div>';
}

/* ---------- Pedidos ---------- */
function renderPedidos(agora = agoraLocal()) {
  const p = pendencias(db, agora);
  const atrasados = p.pedidosAtrasados.map(a => a.id);
  const meus = p.pedidosNovos.filter(vejoAgendamento);
  let h = secao('🛒 Pedidos esperando resposta', meus.map(a => cardAgendamento(a, { acoes: (!a.cabId ? ['pegar'] : []).concat(['aceitar', 'outro', 'recusar']), agora, atrasado: atrasados.includes(a.id) })).join(''), 'Nenhum pedido novo.');
  h += secao('🕑 Propostas de outro horário', p.propostas.filter(vejoAgendamento).map(a => cardAgendamento(a, { acoes: ['aceitouProposta', 'recusar'], agora })).join(''));
  return h;
}

TELAS.hoje = { titulo: 'Hoje', icone: '🏠', dica: 'O que precisa de atenção agora', render: () => renderHoje() };
TELAS.pedidos = { titulo: 'Pedidos', icone: '🛒', dica: 'Pedidos feitos pela página do cliente', render: () => renderPedidos() };

/* ---------- ações dos botões ---------- */
function acAceitar(id) { aplicarAcao(aceitar(db, id, souDono() ? {} : { cabId: meuCabId() }, quem())); }
function acPegar(id) { aplicarAcao(pegarPedido(db, id, { cabId: meuCabId() || db.pegar('agendamentos', id).cabReserva }, quem())); }
function acRecusar(id) {
  abrirModal('<label>Motivo (opcional, só para o histórico)<input id="motivo" placeholder="Ex.: não faço esse serviço"></label>' +
    '<div class="acoes"><button class="btn perigo" onclick="aplicarAcao(recusar(db,\'' + id + '\',{motivo:document.getElementById(\'motivo\').value},quem()))">Recusar pedido</button></div>', { titulo: 'Recusar pedido' });
}
function acSinal(id) {
  const ag = db.pegar('agendamentos', id);
  const falta = Math.max(0, ag.sinal.exigido - ag.sinal.pago);
  abrirModal('<div class="linha-form"><label>Valor recebido<input id="valor" type="number" step="0.01" value="' + falta + '"></label>' +
    '<label>Forma<select id="forma"><option value="pix">PIX</option><option value="dinheiro">Dinheiro</option><option value="cartao">Cartão</option></select></label></div>' +
    (ag.sinal.comprovante ? '<img src="' + esc(ag.sinal.comprovante) + '" style="max-width:100%;border-radius:10px;margin-top:10px">' : '') +
    '<div class="acoes"><button class="btn ok" onclick="aplicarAcao(registrarSinal(db,\'' + id + '\',{valor:+document.getElementById(\'valor\').value,forma:document.getElementById(\'forma\').value},quem()))">Confirmar</button></div>', { titulo: 'Sinal recebido' });
}
function acLiberar(id) {
  confirmar('Liberar este horário? O agendamento será cancelado e a vaga vai para a fila de espera (ou o sistema sugere o post no Status).').then(ok => {
    if (ok) aplicarAcao(cancelar(db, id, { por: 'barbearia', destinoSinal: 'devolver', motivo: 'vaga liberada' }, quem()));
  });
}
function acAceitouProposta(id) { aplicarAcao(clienteAceitouProposta(db, id, {}, quem())); }
function acConcluir(id) { aplicarAcao(concluir(db, id, quem())); }
function acFalta(id) { confirmar('Marcar que o cliente faltou? O sinal fica retido.').then(ok => { if (ok) aplicarAcao(marcarFalta(db, id, quem())); }); }
function acConfirmou(id) { aplicarAcao(confirmarPresenca(db, id, quem())); }
function acFilaOk(id) { aplicarAcao(respostaFilaOk(db, id, quem())); }
function acNaoQuis(id) { confirmar('A pessoa não quis a vaga? O horário passa para o próximo da fila.').then(ok => { if (ok) aplicarAcao(naoQuis(db, id, quem())); }); }
function verComprovante(id) {
  const ag = db.pegar('agendamentos', id);
  abrirModal('<img src="' + esc(ag.sinal.comprovante) + '" style="max-width:100%;border-radius:10px">', { titulo: 'Comprovante' });
}
function acCancelar(id) {
  const ag = db.pegar('agendamentos', id);
  const av = avaliarDesistencia(ag, agoraLocal(), db.config());
  const temSinal = ag.sinal.pago > 0;
  window.__cancelar = () => {
    const por = document.querySelector('input[name=por]:checked').value;
    const destino = temSinal ? document.getElementById('destino').value : 'devolver';
    aplicarAcao(cancelar(db, id, { por, destinoSinal: destino, motivo: document.getElementById('motivo').value }, quem()));
  };
  abrirModal('<label class="chk"><input type="radio" name="por" value="barbearia" checked> A barbearia está cancelando</label>' +
    '<label class="chk"><input type="radio" name="por" value="cliente"> O cliente desistiu</label>' +
    (temSinal ? '<label>Sinal pago (' + fmtMoeda(ag.sinal.pago) + ')<select id="destino"><option value="devolver">Devolver ao cliente</option><option value="credito">Deixar como crédito</option><option value="reter">Reter (regra das ' + db.config().regras.horasDesistencia + 'h)</option></select></label>' +
      (av.perdeSinal ? '<div class="aviso">Faltam ' + Math.floor(av.horasAntes) + 'h para o horário: se foi o cliente que desistiu, o sinal fica retido.</div>' : '') : '') +
    '<label>Motivo (opcional)<input id="motivo"></label>' +
    '<div class="acoes"><button class="btn perigo" onclick="__cancelar()">Cancelar horário</button></div>', { titulo: 'Cancelar horário' });
}

/* escolher dia/hora/cabeleireiro (outro horário e remarcar) */
function modalEscolherHorario(ag, titulo, aoEscolher) {
  window.__escolha = { ag, aoEscolher, data: ag.inicio.slice(0, 10), cabId: ag.cabId || ag.cabReserva, hora: '' };
  abrirModal('<div id="escolha"></div>', { titulo });
  desenharEscolha();
}
function desenharEscolha() {
  const e = window.__escolha, el = document.getElementById('escolha'); if (!el) return;
  const cab = db.pegar('cabeleireiros', e.cabId);
  const servs = _servicos(db, e.ag.servicos);
  const livres = cab ? slotsLivres({ data: e.data, cab, duracao: duracaoTotal(servs, cab), agendamentos: db.lista('agendamentos'), bloqueios: db.lista('bloqueios'), config: db.config(), ignorarId: e.ag.id, ignorarAntecedencia: true }) : [];
  const motivo = cab ? motivoDiaFechado(e.data, db.config(), cab) : null;
  const cabs = db.lista('cabeleireiros').filter(c => c.ativo !== false && servs.every(s => (c.servicos || []).includes(s.id)));
  el.innerHTML = '<div class="linha-form"><label>Dia<input type="date" value="' + e.data + '" onchange="__escolha.data=this.value;__escolha.hora=\'\';desenharEscolha()"></label>' +
    '<label>Cabeleireiro<select onchange="__escolha.cabId=this.value;__escolha.hora=\'\';desenharEscolha()">' + cabs.map(c => '<option value="' + c.id + '"' + (c.id === e.cabId ? ' selected' : '') + '>' + esc(c.nome) + '</option>').join('') + '</select></label></div>' +
    (motivo ? '<div class="aviso">' + esc(motivo) + '</div>' : '') +
    '<div class="horas">' + (livres.length ? livres.map(h => '<button class="hora-btn' + (h === e.hora ? ' sel' : '') + '" onclick="__escolha.hora=\'' + h + '\';desenharEscolha()">' + h + '</button>').join('') : '<span class="dica-txt">Nenhum horário livre neste dia.</span>') + '</div>' +
    '<div class="acoes"><button class="btn" ' + (e.hora ? '' : 'disabled') + ' onclick="__escolha.aoEscolher({data:__escolha.data,hora:__escolha.hora,cabId:__escolha.cabId})">Confirmar ' + (e.hora ? fmtData(e.data) + ' às ' + e.hora : '') + '</button></div>';
}
function acProporHorario(id) {
  modalEscolherHorario(db.pegar('agendamentos', id), 'Propor outro horário', d => aplicarAcao(proporHorario(db, id, d, quem())));
}
function acRemarcar(id) {
  modalEscolherHorario(db.pegar('agendamentos', id), 'Remarcar', d => aplicarAcao(remarcar(db, id, d, quem())));
}
