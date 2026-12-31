/* ================== CICLO DO AGENDAMENTO ==================
   Toda ação devolve { ok, erro?, agendamento, vagaAberta?, sugestoes: [] }.
   Nada é enviado ao cliente: as ações só gravam "mensagens sugeridas" (coleção sugestoes),
   que o cabeleireiro envia com um toque. */

const NAO_PERMITE = { ok: false, erro: 'Situação não permite', sugestoes: [] };
const ATIVAS = ['solicitado', 'aguardando_sinal', 'confirmado', 'proposta'];

function _servicos(db, ids) {
  return (ids || []).map(id => db.pegar('servicos', id)).filter(Boolean);
}
function _cabs(db) { return db.lista('cabeleireiros').filter(c => c.ativo !== false); }
function _hist(ag, quem, acao, de, para, obs) {
  ag.historico = ag.historico || [];
  ag.historico.push({ quando: agoraISO(), quem: quem || '', acao, de: de ?? null, para: para ?? null, obs: obs || '' });
}
const ERRO_SEM_ESPACO = 'Sem espaço para guardar no navegador. Faça um backup (Configurações → Backup) e limpe os comprovantes antigos.';
const SITUACOES_ENCERRADAS = ['concluido', 'faltou', 'cancelado', 'recusado'];
/** Tira as fotos de comprovante de atendimentos já encerrados (são o que mais ocupa espaço). Devolve quantas tirou. */
function limparComprovantes(db) {
  const ags = db.lista('agendamentos').filter(a => SITUACOES_ENCERRADAS.includes(a.situacao) && a.sinal && a.sinal.comprovante);
  ags.forEach(a => { a.sinal.comprovante = null; db.salvar('agendamentos', a); });
  return ags.length;
}
function _gravar(db, ag) {
  let r = db.salvar('agendamentos', ag);
  if (!r.ok && r.erro === 'sem_espaco' && limparComprovantes(db)) r = db.salvar('agendamentos', ag);
  if (!r.ok) return { ok: false, erro: r.erro === 'sem_espaco' ? ERRO_SEM_ESPACO : r.erro, sugestoes: [] };
  return { ok: true, agendamento: r.registro, sugestoes: [] };
}
function _mudar(ag, para, quem, acao, obs) {
  const de = ag.situacao; ag.situacao = para; _hist(ag, quem, acao, de, para, obs);
}
/** Grava uma mensagem sugerida (não envia nada). */
function sugerir(db, { tipo = 'whats', chave, agendamentoId = null, clienteId = null, vars = {}, motivo = '' }) {
  // a mensagem nova de um agendamento substitui a antiga que ainda não foi enviada (ex.: "confirmado" depois que o cliente desistiu)
  if (agendamentoId && tipo === 'whats') _dispensarPendentes(db, agendamentoId);
  return db.salvar('sugestoes', { tipo, chave, agendamentoId, clienteId, vars, motivo, situacao: 'pendente' }).registro;
}
function _dispensarPendentes(db, agendamentoId) {
  db.lista('sugestoes').filter(s => s.agendamentoId === agendamentoId && s.tipo === 'whats' && s.situacao === 'pendente')
    .forEach(s => db.salvar('sugestoes', Object.assign(s, { situacao: 'dispensada' })));
}
function marcarSugestao(db, id, situacao) {
  const s = db.pegar('sugestoes', id); if (!s) return { ok: false };
  return db.salvar('sugestoes', Object.assign(s, { situacao }));
}
function sugestoesPendentes(db) {
  // mais nova primeiro (a ordem de gravação desempata as criadas no mesmo milissegundo)
  return db.lista('sugestoes').map((s, i) => [s, i]).filter(([s]) => s.situacao === 'pendente')
    .sort((a, b) => (b[0].criado_em || '').localeCompare(a[0].criado_em || '') || b[1] - a[1]).map(([s]) => s);
}
function _sugAg(db, ag, chave, motivo) {
  return sugerir(db, { chave, agendamentoId: ag.id, clienteId: ag.clienteId, motivo });
}
/** Quando abre uma vaga, a fila de espera (fila.js) decide: passa para alguém ou sugere o Status. */
function _vaga(db, res, vaga, quem, agora) {
  if (!vaga || vaga.fim <= agora) return res;
  res.vagaAberta = vaga;
  if (typeof tratarVagaAberta === 'function') {
    const t = tratarVagaAberta(db, vaga, quem, agora);
    res.encaixado = t.encaixado;
    res.sugestoes = res.sugestoes.concat(t.sugestoes || []);
  }
  return res;
}

/* ---------- criação ---------- */
function _montar(db, d, quem, equipe) {
  const agora = d.agora || agoraLocal();
  const cfg = db.config();
  const servicos = _servicos(db, d.servicos);
  const todos = db.lista('agendamentos'), bloqueios = db.lista('bloqueios');
  let cab, cabReserva = null;
  if (d.cabId) {
    cab = db.pegar('cabeleireiros', d.cabId);
  } else {
    const opcoes = slotsSemPreferencia({ data: d.data, cabs: _cabs(db), servicos, agendamentos: todos, bloqueios, config: cfg, agora });
    const op = opcoes.find(o => o.hora === d.hora);
    if (!op) return { ok: false, erro: 'Horário ocupado', sugestoes: [] };
    cab = db.pegar('cabeleireiros', op.cabIds[0]); cabReserva = cab.id;
  }
  const v = validarMarcacao({ data: d.data, hora: d.hora, cab, servicos, agendamentos: todos, bloqueios, config: cfg, agora, ignorarAntecedencia: equipe });
  if (!v.ok) return { ok: false, erro: v.erro, sugestoes: [] };
  if (!telefoneValido(d.telefone)) return { ok: false, erro: 'Informe o WhatsApp com DDD', sugestoes: [] };
  const cliente = garantirCliente(db, { telefone: d.telefone, nome: d.nome });
  if (!cliente) return { ok: false, erro: ERRO_SEM_ESPACO, sugestoes: [] };
  const pagamento = d.pagamento || (equipe ? 'ato' : 'sinal');
  const ag = {
    clienteId: cliente.id, cabId: cabReserva ? null : cab.id, cabReserva, semPreferencia: !!cabReserva,
    servicos: servicos.map(s => s.id), inicio: v.inicio, fim: v.fim, duracao: v.duracao, valor: valorTotal(servicos),
    pagamento, sinal: { exigido: calcularSinal(servicos, pagamento, cfg), pago: 0, forma: '', data: '', comprovante: d.comprovante || null, destino: '' },
    situacao: null, proposta: null, presenca: pagamento === 'ato' ? 'pendente' : null,
    origem: d.origem || (equipe ? 'equipe' : 'site'), doFila: d.doFila || null, aceitoEm: null, criadoEm: agora,
    lembretes: { vespera: false, duasHoras: false, confirmacao: false }, obs: d.obs || '', historico: []
  };
  return { ok: true, ag, agora };
}

function solicitar(db, d, quem) {
  const m = _montar(db, d, quem, false); if (!m.ok) return m;
  _mudar(m.ag, 'solicitado', quem, 'pedido');
  const r = _gravar(db, m.ag); if (r.ok) r.mensagem = 'pedido_recebido';
  return r;
}

function agendarDireto(db, d, quem) {
  const m = _montar(db, d, quem, true); if (!m.ok) return m;
  const ag = m.ag;
  if (!d.pagamento || d.pagamento === 'ato') { ag.sinal.exigido = 0; ag.presenca = d.origem === 'fila' ? 'pendente' : 'confirmada'; }
  const precisaSinal = ag.sinal.exigido > 0;
  if (precisaSinal) ag.aceitoEm = m.agora;
  _mudar(ag, precisaSinal ? 'aguardando_sinal' : 'confirmado', quem, d.origem === 'fila' ? 'encaixe da fila' : 'marcado pela equipe');
  const r = _gravar(db, ag); if (!r.ok) return r;
  if (d.origem !== 'fila') r.sugestoes.push(_sugAg(db, r.agendamento, precisaSinal ? 'aceito_pix' : 'confirmado', 'Horário marcado'));
  return r;
}

/* ---------- respostas do cabeleireiro ---------- */
function _carregar(db, id, permitidas) {
  const ag = db.pegar('agendamentos', id);
  if (!ag || (permitidas && !permitidas.includes(ag.situacao))) return null;
  return ag;
}
function _aplicarAceite(ag, agora, quem, acao) {
  if (ag.pagamento === 'ato' || ag.sinal.exigido <= 0 || ag.sinal.pago >= ag.sinal.exigido) {
    _mudar(ag, 'confirmado', quem, acao); return 'confirmado';
  }
  ag.aceitoEm = agora; _mudar(ag, 'aguardando_sinal', quem, acao); return 'aceito_pix';
}

function pegarPedido(db, id, { cabId, agora = agoraLocal() }, quem) {
  const ag = _carregar(db, id, ATIVAS); if (!ag) return NAO_PERMITE;
  if (cabId !== ag.cabReserva) {
    const cab = db.pegar('cabeleireiros', cabId);
    const v = validarMarcacao({ data: ag.inicio.slice(0, 10), hora: ag.inicio.slice(11), cab, servicos: _servicos(db, ag.servicos), agendamentos: db.lista('agendamentos'), bloqueios: db.lista('bloqueios'), config: db.config(), agora, ignorarId: ag.id, ignorarAntecedencia: true });
    if (!v.ok) return { ok: false, erro: v.erro, sugestoes: [] };
    ag.fim = v.fim; ag.duracao = v.duracao;
  }
  ag.cabId = cabId; ag.cabReserva = null;
  _hist(ag, quem, 'pegou o pedido', null, null);
  return _gravar(db, ag);
}

function aceitar(db, id, { agora = agoraLocal(), cabId } = {}, quem) {
  let ag = _carregar(db, id, ['solicitado']); if (!ag) return NAO_PERMITE;
  // pedido sem preferência aceito por um cabeleireiro: fica com quem aceitou
  if (!ag.cabId && cabId && cabId !== ag.cabReserva) {
    const p = pegarPedido(db, id, { cabId, agora }, quem); if (!p.ok) return p;
    ag = p.agendamento;
  }
  if (!ag.cabId && ag.cabReserva) { ag.cabId = ag.cabReserva; ag.cabReserva = null; }
  const chave = _aplicarAceite(ag, agora, quem, 'aceito');
  const r = _gravar(db, ag); if (!r.ok) return r;
  r.sugestoes.push(_sugAg(db, r.agendamento, chave, 'Pedido aceito'));
  return r;
}

function recusar(db, id, { motivo = '', agora = agoraLocal() } = {}, quem) {
  const ag = _carregar(db, id, ['solicitado', 'proposta']); if (!ag) return NAO_PERMITE;
  const vaga = ocupacao(ag);
  ag.motivo = motivo; _mudar(ag, 'recusado', quem, 'recusado', motivo);
  const r = _gravar(db, ag); if (!r.ok) return r;
  r.sugestoes.push(_sugAg(db, r.agendamento, 'recusado', 'Pedido recusado'));
  return _vaga(db, r, vaga, quem, agora);
}

function _validarNovo(db, ag, { data, hora, cabId }, agora) {
  const cab = db.pegar('cabeleireiros', cabId || ag.cabId || ag.cabReserva);
  return Object.assign(validarMarcacao({ data, hora, cab, servicos: _servicos(db, ag.servicos), agendamentos: db.lista('agendamentos'), bloqueios: db.lista('bloqueios'), config: db.config(), agora, ignorarId: ag.id, ignorarAntecedencia: true }), { cabId: cab && cab.id });
}

function proporHorario(db, id, d, quem) {
  const agora = d.agora || agoraLocal();
  const ag = _carregar(db, id, ['solicitado']); if (!ag) return NAO_PERMITE;
  const v = _validarNovo(db, ag, d, agora); if (!v.ok) return { ok: false, erro: v.erro, sugestoes: [] };
  const vaga = ocupacao(ag);
  ag.proposta = { inicio: v.inicio, fim: v.fim, cabId: v.cabId };
  _mudar(ag, 'proposta', quem, 'outro horário proposto', fmtDataHora(v.inicio));
  const r = _gravar(db, ag); if (!r.ok) return r;
  r.sugestoes.push(_sugAg(db, r.agendamento, 'proposta', 'Outro horário proposto'));
  return _vaga(db, r, vaga, quem, agora);
}

function clienteAceitouProposta(db, id, { agora = agoraLocal() } = {}, quem) {
  const ag = _carregar(db, id, ['proposta']); if (!ag || !ag.proposta) return NAO_PERMITE;
  Object.assign(ag, { inicio: ag.proposta.inicio, fim: ag.proposta.fim, cabId: ag.proposta.cabId, cabReserva: null, proposta: null });
  const chave = _aplicarAceite(ag, agora, quem, 'cliente aceitou o outro horário');
  const r = _gravar(db, ag); if (!r.ok) return r;
  r.sugestoes.push(_sugAg(db, r.agendamento, chave, 'Cliente aceitou o outro horário'));
  return r;
}

/* ---------- sinal ---------- */
function registrarSinal(db, id, { valor, forma = 'pix', comprovante, agora = agoraLocal() }, quem) {
  const ag = _carregar(db, id, ['solicitado', 'aguardando_sinal', 'confirmado']); if (!ag) return NAO_PERMITE;
  ag.sinal.pago = Math.round((Number(ag.sinal.pago || 0) + Number(valor || 0)) * 100) / 100;
  ag.sinal.forma = forma; ag.sinal.data = agora;
  if (comprovante) ag.sinal.comprovante = comprovante;
  let mudou = false;
  if (ag.situacao === 'aguardando_sinal' && ag.sinal.pago >= ag.sinal.exigido) { _mudar(ag, 'confirmado', quem, 'sinal recebido', fmtMoeda(valor)); mudou = true; }
  else _hist(ag, quem, 'sinal recebido', null, null, fmtMoeda(valor));
  const r = _gravar(db, ag); if (!r.ok) return r;
  if (mudou) r.sugestoes.push(_sugAg(db, r.agendamento, 'confirmado', 'Sinal recebido'));
  return r;
}

function anexarComprovante(db, id, { comprovante, agora = agoraLocal() }, quem) {
  const ag = _carregar(db, id, ATIVAS); if (!ag) return NAO_PERMITE;
  ag.sinal.comprovante = comprovante; ag.sinal.comprovanteEm = agora;
  _hist(ag, quem, 'comprovante enviado');
  return _gravar(db, ag);
}

function usarCredito(db, id, quem) {
  const ag = _carregar(db, id, ['solicitado', 'aguardando_sinal', 'confirmado']); if (!ag) return NAO_PERMITE;
  const cli = db.pegar('clientes', ag.clienteId);
  const falta = Math.max(0, ag.sinal.exigido - ag.sinal.pago);
  const usar = Math.min(Number(cli.credito || 0), falta);
  if (usar <= 0) return { ok: false, erro: 'Sem crédito para usar', sugestoes: [] };
  cli.credito = Math.round((cli.credito - usar) * 100) / 100;
  db.salvar('clientes', cli);
  return registrarSinal(db, id, { valor: usar, forma: 'credito' }, quem);
}

/* ---------- mudanças ---------- */
function remarcar(db, id, d, quem) {
  const agora = d.agora || agoraLocal();
  const ag = _carregar(db, id, ['aguardando_sinal', 'confirmado']); if (!ag) return NAO_PERMITE;
  const v = _validarNovo(db, ag, d, agora); if (!v.ok) return { ok: false, erro: v.erro, sugestoes: [] };
  const antigo = ocupacao(ag);
  Object.assign(ag, { inicio: v.inicio, fim: v.fim, cabId: v.cabId, duracao: v.duracao });
  ag.lembretes = { vespera: false, duasHoras: false, confirmacao: false };
  _hist(ag, quem, 'remarcado', fmtDataHora(antigo.inicio), fmtDataHora(v.inicio));
  const r = _gravar(db, ag); if (!r.ok) return r;
  r.sugestoes.push(_sugAg(db, r.agendamento, 'remarcado', 'Horário remarcado'));
  const sobrepoe = antigo.cabId === v.cabId && antigo.inicio < v.fim && v.inicio < antigo.fim;
  return sobrepoe ? r : _vaga(db, r, antigo, quem, agora);
}

function cancelar(db, id, { por = 'barbearia', destinoSinal = 'devolver', agora = agoraLocal(), motivo = '' } = {}, quem) {
  const ag = _carregar(db, id, ATIVAS); if (!ag) return NAO_PERMITE;
  const cfg = db.config();
  const av = avaliarDesistencia(ag, agora, cfg);
  if (por === 'cliente' && av.perdeSinal && destinoSinal !== 'reter')
    return { ok: false, erro: 'Pela regra das ' + cfg.regras.horasDesistencia + 'h o sinal não é devolvido', sugestoes: [] };
  const vaga = ocupacao(ag);
  const pago = Number(ag.sinal.pago || 0);
  const prazoVencido = por === 'barbearia' && ag.situacao === 'aguardando_sinal' && pago === 0;
  if (pago > 0) {
    ag.sinal.destino = destinoSinal;
    if (destinoSinal === 'credito') {
      const cli = db.pegar('clientes', ag.clienteId);
      cli.credito = Math.round((Number(cli.credito || 0) + pago) * 100) / 100;
      db.salvar('clientes', cli);
    }
  }
  ag.canceladoPor = por; ag.motivo = motivo;
  _mudar(ag, 'cancelado', quem, por === 'cliente' ? 'cliente desistiu' : 'cancelado pela barbearia', motivo);
  const r = _gravar(db, ag); if (!r.ok) return r;
  const chave = por === 'cliente' ? (av.perdeSinal ? 'desistencia_retido' : 'desistencia_recebida') : prazoVencido ? 'prazo_sinal_vencido' : 'cancelado';
  r.sugestoes.push(_sugAg(db, r.agendamento, chave, por === 'cliente' ? 'Cliente desistiu' : 'Cancelado pela barbearia'));
  return _vaga(db, r, vaga, quem, agora);
}

/** A pessoa da fila que recebeu a vaga não quis (ou não respondeu): cancela sem multa e passa para o próximo. */
function naoQuis(db, id, quem, agora = agoraLocal()) {
  const ag = _carregar(db, id, ATIVAS);
  if (!ag || !ag.doFila || ag.doFila.resposta !== 'pendente') return NAO_PERMITE;
  const vaga = ocupacao(ag);
  if (ag.sinal.pago > 0) ag.sinal.destino = 'devolver';
  ag.canceladoPor = 'fila';
  _dispensarPendentes(db, ag.id);
  _mudar(ag, 'cancelado', quem, 'não quis a vaga da fila');
  const r = _gravar(db, ag); if (!r.ok) return r;
  const f = db.pegar('fila', ag.doFila.filaId);
  if (f) db.salvar('fila', Object.assign(f, { situacao: 'nao_quis' }));
  return _vaga(db, r, vaga, quem, agora);
}
function respostaFilaOk(db, id, quem) {
  const ag = _carregar(db, id, ATIVAS); if (!ag || !ag.doFila) return NAO_PERMITE;
  ag.doFila.resposta = 'aceitou'; _hist(ag, quem, 'aceitou a vaga da fila');
  return _gravar(db, ag);
}

function confirmarPresenca(db, id, quem) {
  const ag = _carregar(db, id, ['confirmado', 'aguardando_sinal']); if (!ag) return NAO_PERMITE;
  ag.presenca = 'confirmada'; _hist(ag, quem, 'presença confirmada');
  return _gravar(db, ag);
}
function concluir(db, id, quem) {
  const ag = _carregar(db, id, ['confirmado', 'aguardando_sinal']); if (!ag) return NAO_PERMITE;
  _mudar(ag, 'concluido', quem, 'atendimento concluído');
  const r = _gravar(db, ag); if (!r.ok) return r;
  r.sugestoes.push(_sugAg(db, r.agendamento, 'obrigado', 'Atendimento concluído'));
  return r;
}
function marcarFalta(db, id, quem) {
  const ag = _carregar(db, id, ['confirmado', 'aguardando_sinal']); if (!ag) return NAO_PERMITE;
  if (ag.sinal.pago > 0) ag.sinal.destino = 'reter';
  _mudar(ag, 'faltou', quem, 'cliente faltou');
  const r = _gravar(db, ag); if (!r.ok) return r;
  r.sugestoes.push(_sugAg(db, r.agendamento, 'falta', 'Cliente faltou'));
  return r;
}
function marcarLembrete(db, id, tipo) {
  const ag = db.pegar('agendamentos', id); if (!ag) return { ok: false };
  ag.lembretes = Object.assign({ vespera: false, duasHoras: false, confirmacao: false }, ag.lembretes, { [tipo]: true });
  return db.salvar('agendamentos', ag);
}

/* ---------- o que precisa de atenção agora ---------- */
function pendencias(db, agora = agoraLocal()) {
  const cfg = db.config(), r = cfg.regras;
  const ags = db.lista('agendamentos').sort((a, b) => a.inicio.localeCompare(b.inicio));
  const hoje = agora.slice(0, 10), amanha = somarDias(hoje, 1);
  const p = { pedidosNovos: [], pedidosAtrasados: [], aguardandoSinal: [], sinalVencido: [], propostas: [], lembretes: [], semConfirmacao: [], proximos: [], doFilaPendentes: [] };
  const jaSugeridos = db.lista('sugestoes');
  const temSug = (chave, filtro) => jaSugeridos.some(s => s.chave === chave && filtro(s));
  for (const ag of ags) {
    const s = ag.situacao;
    if (s === 'solicitado') {
      p.pedidosNovos.push(ag);
      if (ag.criadoEm && diffMin(ag.criadoEm, agora) > r.alertaPedidoHoras * 60) p.pedidosAtrasados.push(ag);
    }
    if (s === 'proposta') p.propostas.push(ag);
    if (s === 'aguardando_sinal') {
      p.aguardandoSinal.push(ag);
      if (ag.aceitoEm && !ag.sinal.comprovante) {
        const vence = somarMin(ag.aceitoEm, r.prazoSinalHoras * 60);
        if (vence < agora) p.sinalVencido.push(ag);
        else if (diffMin(agora, vence) <= 30 && !temSug('lembrete_sinal', x => x.agendamentoId === ag.id))
          sugerir(db, { chave: 'lembrete_sinal', agendamentoId: ag.id, clienteId: ag.clienteId, motivo: 'Prazo do sinal vencendo' });
      }
    }
    if (ag.doFila && ag.doFila.resposta === 'pendente' && ATIVAS.includes(s)) p.doFilaPendentes.push(ag);
    if ((s === 'confirmado' || s === 'aguardando_sinal') && ag.inicio.slice(0, 10) === hoje && ag.fim > agora) p.proximos.push(ag);
    if (s === 'confirmado' && ag.inicio > agora) {
      const lb = ag.lembretes || {};
      if (ag.inicio.slice(0, 10) === amanha && !lb.vespera) p.lembretes.push({ ag, tipo: 'vespera' });
      if (diffMin(agora, ag.inicio) <= 120 && !lb.duasHoras && !(ag.pagamento === 'ato' && ag.presenca === 'pendente')) p.lembretes.push({ ag, tipo: 'duasHoras' });
      if (ag.pagamento === 'ato' && ag.presenca === 'pendente') {
        const inicioAviso = somarMin(ag.inicio, -r.avisoConfirmacaoMin), limite = somarMin(ag.inicio, -r.prazoConfirmacaoMin);
        if (agora >= inicioAviso && agora < limite && !lb.confirmacao) p.lembretes.push({ ag, tipo: 'confirmacao' });
        if (agora >= limite) p.semConfirmacao.push(ag);
      }
    }
  }
  // aniversários de hoje (uma sugestão por cliente por dia)
  const mmdd = hoje.slice(5);
  for (const c of db.lista('clientes')) {
    if (c.aniversario && c.aniversario.slice(5) === mmdd && !temSug('aniversario', x => x.clienteId === c.id && x.vars && x.vars.dia === hoje))
      sugerir(db, { chave: 'aniversario', clienteId: c.id, vars: { dia: hoje }, motivo: 'Aniversário do cliente' });
  }
  return p;
}
