(() => {
  const AG = '2026-12-01T08:00';
  // pedido do site para quarta 02/12
  function pedido(f, o = {}) {
    return solicitar(f.db, Object.assign({
      telefone: '11999990001', nome: 'Ana', cabId: f.cab.id, servicos: [f.sv('Corte degradê').id],
      data: '2026-12-02', hora: '10:00', pagamento: 'sinal', origem: 'site', agora: AG
    }, o), 'Ana');
  }
  function agConfirmadoComSinal(inicio, valor) {
    const f = fx();
    const r = pedido(f, { data: inicio.slice(0, 10), hora: inicio.slice(11) });
    aceitar(f.db, r.agendamento.id, { agora: AG }, 'Rafael');
    const ag = registrarSinal(f.db, r.agendamento.id, { valor, forma: 'pix' }, 'Rafael').agendamento;
    return { f, db: f.db, ag };
  }
  const chaves = r => (r.sugestoes || []).map(s => s.chave);

  teste('solicitar segura e recusa conflito', () => {
    const f = fx();
    const r1 = pedido(f);
    igual(r1.ok, true); igual(r1.agendamento.situacao, 'solicitado');
    igual(r1.agendamento.sinal.exigido, 45);
    const r2 = pedido(f, { telefone: '11999990002', nome: 'Bia', hora: '10:15' });
    igual(r2.erro, 'Horário ocupado');
  });
  teste('solicitar devolve a mensagem para avisar a barbearia', () => {
    const f = fx();
    igual(pedido(f).mensagem, 'pedido_recebido');
  });
  teste('aceitar com sinal vai para aguardando_sinal', () => {
    const f = fx(); const id = pedido(f).agendamento.id;
    const r = aceitar(f.db, id, { agora: AG }, 'Rafael');
    igual(r.agendamento.situacao, 'aguardando_sinal'); igual(r.agendamento.aceitoEm, AG);
    igual(chaves(r), ['aceito_pix']);
  });
  teste('aceitar no ato vai para confirmado', () => {
    const f = fx(); const id = pedido(f, { pagamento: 'ato' }).agendamento.id;
    const r = aceitar(f.db, id, { agora: AG }, 'Rafael');
    igual(r.agendamento.situacao, 'confirmado'); igual(r.agendamento.presenca, 'pendente');
    igual(chaves(r), ['confirmado']);
  });
  teste('registrarSinal confirma', () => {
    const { ag } = agConfirmadoComSinal('2026-12-02T10:00', 45);
    igual(ag.situacao, 'confirmado'); igual(ag.sinal.pago, 45);
  });
  teste('sinal parcial não confirma', () => {
    const f = fx(); const id = pedido(f).agendamento.id;
    aceitar(f.db, id, { agora: AG }, 'F');
    igual(registrarSinal(f.db, id, { valor: 20, forma: 'pix' }, 'F').agendamento.situacao, 'aguardando_sinal');
  });
  teste('recusar devolve vagaAberta', () => {
    const f = fx(); const ag = pedido(f).agendamento;
    const r = recusar(f.db, ag.id, { motivo: 'não atendo' }, 'F');
    igual(r.agendamento.situacao, 'recusado');
    igual(r.vagaAberta, { cabId: f.cab.id, inicio: '2026-12-02T10:00', fim: '2026-12-02T10:40' });
    verdade(chaves(r).includes('recusado'));
    igual(pedido(f, { telefone: '11999991002' }).ok, true); // o horário ficou livre
  });
  teste('proporHorario libera o antigo e segura o novo', () => {
    const f = fx(); const ag = pedido(f).agendamento;
    const r = proporHorario(f.db, ag.id, { data: '2026-12-02', hora: '14:00', cabId: f.cab.id, agora: AG }, 'F');
    igual(r.agendamento.situacao, 'proposta');
    igual(r.vagaAberta.inicio, '2026-12-02T10:00');
    igual(pedido(f, { telefone: '11999991002' }).ok, true);
    igual(pedido(f, { telefone: '11999991003', hora: '14:00' }).erro, 'Horário ocupado');
    igual(chaves(r)[0], 'proposta');
  });
  teste('clienteAceitouProposta move o horário', () => {
    const f = fx(); const ag = pedido(f).agendamento;
    proporHorario(f.db, ag.id, { data: '2026-12-02', hora: '14:00', cabId: f.cab.id, agora: AG }, 'F');
    const r = clienteAceitouProposta(f.db, ag.id, { agora: AG }, 'F');
    igual(r.agendamento.inicio, '2026-12-02T14:00'); igual(r.agendamento.fim, '2026-12-02T14:40');
    igual(r.agendamento.situacao, 'aguardando_sinal'); igual(r.agendamento.proposta, null);
  });
  teste('remarcar ignora o próprio agendamento', () => {
    const { db, ag } = agConfirmadoComSinal('2026-12-02T09:00', 45);
    const r = remarcar(db, ag.id, { data: '2026-12-02', hora: '09:15', cabId: ag.cabId, agora: AG }, 'F');
    igual(r.ok, true); igual(r.agendamento.inicio, '2026-12-02T09:15'); igual(r.agendamento.sinal.pago, 45);
    igual(r.vagaAberta, undefined); // sobrepõe o antigo: não abre vaga
    verdade(chaves(r).includes('remarcado'));
  });
  teste('remarcar para outro dia abre a vaga antiga', () => {
    const { db, ag } = agConfirmadoComSinal('2026-12-02T09:00', 45);
    const r = remarcar(db, ag.id, { data: '2026-12-03', hora: '09:00', cabId: ag.cabId, agora: AG }, 'F');
    igual(r.vagaAberta.inicio, '2026-12-02T09:00');
  });
  teste('cancelar pelo cliente com menos de 48h retém o sinal', () => {
    const { db, ag } = agConfirmadoComSinal('2026-12-03T10:00', 45);
    igual(cancelar(db, ag.id, { por: 'cliente', destinoSinal: 'devolver', agora: '2026-12-02T10:00' }, 'Ana').erro, 'Pela regra das 48h o sinal não é devolvido');
    const r = cancelar(db, ag.id, { por: 'cliente', destinoSinal: 'reter', agora: '2026-12-02T10:00' }, 'Ana');
    igual(r.agendamento.situacao, 'cancelado');
    igual(r.vagaAberta, { cabId: ag.cabId, inicio: '2026-12-03T10:00', fim: ag.fim });
    verdade(chaves(r).includes('desistencia_retido'));
  });
  teste('cancelar pelo cliente com 48h ou mais devolve', () => {
    const { db, ag } = agConfirmadoComSinal('2026-12-05T10:00', 45);
    const r = cancelar(db, ag.id, { por: 'cliente', destinoSinal: 'devolver', agora: '2026-12-01T10:00' }, 'Ana');
    igual(r.ok, true); verdade(chaves(r).includes('desistencia_recebida'));
  });
  teste('cancelar pela barbearia com crédito soma no cliente', () => {
    const { db, ag } = agConfirmadoComSinal('2026-12-02T10:00', 45);
    const r = cancelar(db, ag.id, { por: 'barbearia', destinoSinal: 'credito', agora: AG }, 'F');
    igual(db.pegar('clientes', ag.clienteId).credito, 45);
    verdade(chaves(r).includes('cancelado'));
  });
  teste('usarCredito abate o sinal', () => {
    const { f, db, ag } = agConfirmadoComSinal('2026-12-02T10:00', 45);
    cancelar(db, ag.id, { por: 'barbearia', destinoSinal: 'credito', agora: AG }, 'F');
    const novo = pedido(f, { hora: '15:00' }).agendamento;
    aceitar(db, novo.id, { agora: AG }, 'F');
    const r = usarCredito(db, novo.id, 'F');
    igual(r.agendamento.sinal.pago, 45); igual(r.agendamento.situacao, 'confirmado');
    igual(db.pegar('clientes', ag.clienteId).credito, 0);
  });
  teste('transição inválida', () => {
    const f = fx(); const ag = pedido(f).agendamento;
    recusar(f.db, ag.id, {}, 'F');
    igual(concluir(f.db, ag.id, 'F').erro, 'Situação não permite');
  });
  teste('concluir sugere obrigado e falta sugere falta', () => {
    const { db, ag } = agConfirmadoComSinal('2026-12-02T10:00', 45);
    verdade(chaves(concluir(db, ag.id, 'F')).includes('obrigado'));
    const o = agConfirmadoComSinal('2026-12-02T10:00', 45);
    const r = marcarFalta(o.db, o.ag.id, 'F');
    igual(r.agendamento.situacao, 'faltou'); verdade(chaves(r).includes('falta'));
  });
  teste('agendarDireto confirma na hora', () => {
    const f = fx();
    const r = agendarDireto(f.db, { telefone: '11999991005', nome: 'Caio', cabId: f.cab.id, servicos: [f.sv('Pezinho').id], data: '2026-12-01', hora: '09:00', agora: '2026-12-01T08:55' }, 'F');
    igual(r.ok, true); igual(r.agendamento.situacao, 'confirmado'); igual(r.agendamento.origem, 'equipe');
  });
  teste('sem preferência escolhe um livre e pegarPedido atribui', () => {
    const f = fx();
    const cab2 = f.db.salvar('cabeleireiros', Object.assign(clonar(f.cab), { id: undefined, nome: 'Léo' })).registro;
    pedido(f); // Rafael ocupado às 10h
    const r = pedido(f, { telefone: '11999991007', cabId: null });
    igual(r.ok, true); igual(r.agendamento.cabId, null); igual(r.agendamento.cabReserva, cab2.id);
    igual(r.agendamento.semPreferencia, true);
    const p = pegarPedido(f.db, r.agendamento.id, { cabId: cab2.id, agora: AG }, 'Léo');
    igual(p.agendamento.cabId, cab2.id);
    igual(pedido(f, { telefone: '11999991008', cabId: null }).erro, 'Horário ocupado');
  });
  teste('histórico registra quem e quando', () => {
    const f = fx(); const id = pedido(f).agendamento.id;
    const ag = aceitar(f.db, id, { agora: AG }, 'Rafael').agendamento;
    igual(ag.historico.length, 2);
    igual(ag.historico[1].quem, 'Rafael'); igual(ag.historico[1].de, 'solicitado'); igual(ag.historico[1].para, 'aguardando_sinal');
    verdade(ag.historico[1].quando);
  });
  teste('sugestões ficam pendentes até enviar', () => {
    const f = fx(); const id = pedido(f).agendamento.id;
    const s = aceitar(f.db, id, { agora: AG }, 'F').sugestoes[0];
    igual(sugestoesPendentes(f.db).length, 1);
    marcarSugestao(f.db, s.id, 'enviada');
    igual(sugestoesPendentes(f.db).length, 0);
  });
  teste('pendencias', () => {
    const f = fx();
    const a = pedido(f, { hora: '09:00' }).agendamento;                         // fica solicitado
    const b = pedido(f, { telefone: '11999991002', hora: '10:00' }).agendamento;          // aguardando sinal
    aceitar(f.db, b.id, { agora: AG }, 'F');
    const c = pedido(f, { telefone: '11999991003', hora: '14:00', pagamento: 'ato' }).agendamento;
    aceitar(f.db, c.id, { agora: AG }, 'F');                                     // confirmado no ato
    let p = pendencias(f.db, '2026-12-01T09:00');
    igual(p.pedidosNovos.map(x => x.id), [a.id]);
    igual(p.pedidosAtrasados.length, 0);
    igual(p.aguardandoSinal.map(x => x.id), [b.id]);
    igual(p.sinalVencido.length, 0);
    verdade(p.lembretes.some(l => l.ag.id === c.id && l.tipo === 'vespera'));
    p = pendencias(f.db, '2026-12-01T11:00');
    igual(p.pedidosAtrasados.map(x => x.id), [a.id]);
    igual(p.sinalVencido.map(x => x.id), [b.id]);
    p = pendencias(f.db, '2026-12-02T12:30');
    verdade(p.lembretes.some(l => l.ag.id === c.id && l.tipo === 'confirmacao'));
    igual(p.semConfirmacao.length, 0);
    p = pendencias(f.db, '2026-12-02T13:25');
    igual(p.semConfirmacao.map(x => x.id), [c.id]);
    confirmarPresenca(f.db, c.id, 'F');
    igual(pendencias(f.db, '2026-12-02T13:25').semConfirmacao.length, 0);
    marcarLembrete(f.db, c.id, 'vespera');
    verdade(!pendencias(f.db, '2026-12-01T09:00').lembretes.some(l => l.ag.id === c.id && l.tipo === 'vespera'));
  });
  teste('pendencias sugere aniversário uma vez por dia', () => {
    const f = fx();
    const c = garantirCliente(f.db, { telefone: '11999991009', nome: 'Zé' });
    f.db.salvar('clientes', Object.assign(c, { aniversario: '1990-12-01' }));
    pendencias(f.db, '2026-12-01T09:00'); pendencias(f.db, '2026-12-01T10:00');
    igual(sugestoesPendentes(f.db).filter(s => s.chave === 'aniversario').length, 1);
  });
})();
teste('sugestão antiga do mesmo agendamento é dispensada quando chega outra', () => {
  const f = fx();
  const ag = solicitar(f.db, { telefone: '11999990001', nome: 'Ana', cabId: f.cab.id, servicos: [f.sv('Corte degradê').id], data: '2026-12-03', hora: '10:00', pagamento: 'sinal', agora: '2026-12-01T08:00' }, 'Ana').agendamento;
  aceitar(f.db, ag.id, { agora: '2026-12-01T08:00' }, 'F');
  registrarSinal(f.db, ag.id, { valor: 45 }, 'F');
  cancelar(f.db, ag.id, { por: 'cliente', destinoSinal: 'reter', agora: '2026-12-02T10:00' }, 'Ana');
  const doAg = sugestoesPendentes(f.db).filter(s => s.agendamentoId === ag.id).map(s => s.chave);
  igual(doAg, ['desistencia_retido']);
});
teste('naoQuis dispensa a mensagem de vaga que não foi enviada', () => {
  const f = fx();
  const fl = entrarFila(f.db, { telefone: '11988880001', nome: 'Rui', data: '2026-12-02', periodo: 'manha', servicos: [f.sv('Corte degradê').id] }, 'Rui').registro;
  const r = encaixar(f.db, fl.id, { cabId: f.cab.id, inicio: '2026-12-02T10:00', fim: '2026-12-02T10:40' }, 'F', '2026-12-01T08:00');
  naoQuis(f.db, r.agendamento.id, 'F', '2026-12-01T08:00');
  igual(sugestoesPendentes(f.db).filter(s => s.agendamentoId === r.agendamento.id).length, 0);
});
teste('sugestões em ordem da mais nova', () => {
  const f = fx();
  sugerir(f.db, { chave: 'aniversario', motivo: 'a' }); sugerir(f.db, { chave: 'aniversario', motivo: 'b' });
  igual(sugestoesPendentes(f.db).map(s => s.motivo), ['b', 'a']);
});
