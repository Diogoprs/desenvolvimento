(() => {
  const AG = '2026-12-01T08:00';
  const vaga10 = cab => ({ cabId: cab.id, inicio: '2026-12-02T10:00', fim: '2026-12-02T10:40' });
  function naFila(f, o = {}) {
    return entrarFila(f.db, Object.assign({
      telefone: '11988880001', nome: 'Rui', data: '2026-12-02', cabId: null, periodo: 'manha',
      servicos: [f.sv('Corte degradê').id], pagamento: 'sinal'
    }, o), 'Rui').registro;
  }
  // agendamento confirmado das 10h e outro das 10:40 (para a vaga ficar com 40 min)
  function agendaCheia(f) {
    const mk = (tel, hora) => agendarDireto(f.db, { telefone: tel, nome: 'X', cabId: f.cab.id, servicos: [f.sv('Corte degradê').id], data: '2026-12-02', hora, agora: AG }, 'F').agendamento;
    return { a: mk('11977770001', '10:00'), b: mk('11977770002', '10:40') };
  }

  teste('candidatos respeita período e duração', () => {
    const f = fx(); const { a } = agendaCheia(f);
    const ok = naFila(f);
    naFila(f, { telefone: '11988880002', periodo: 'tarde' });
    naFila(f, { telefone: '11988880003', servicos: [f.sv('Corte + progressiva').id] }); // 150 min não cabe
    cancelar(f.db, a.id, { por: 'barbearia', agora: AG }, 'F');
    // o cancelamento já encaixou o primeiro; testamos os candidatos sem efeito colateral num banco novo
    const g = fx(); naFila(g); naFila(g, { telefone: '11988880002', periodo: 'tarde' });
    naFila(g, { telefone: '11988880003', servicos: [g.sv('Corte + progressiva').id] });
    agendaCheia(g);
    const vaga = vaga10(g.cab);
    // libera o das 10h direto no banco para olhar só os candidatos
    const ag = g.db.lista('agendamentos').find(x => x.inicio === vaga.inicio);
    g.db.salvar('agendamentos', Object.assign(ag, { situacao: 'cancelado' }));
    igual(candidatosParaVaga(g.db, vaga).map(x => x.periodo), ['manha']);
    verdade(ok.id);
  });
  teste('qualquer cabeleireiro e cabeleireiro certo entram; outro não', () => {
    const f = fx();
    naFila(f, { cabId: null });
    naFila(f, { telefone: '11988880002', cabId: f.cab.id });
    naFila(f, { telefone: '11988880003', cabId: 'outro' });
    igual(candidatosParaVaga(f.db, vaga10(f.cab)).length, 2);
  });
  teste('horário exato só bate no início exato', () => {
    const f = fx();
    naFila(f, { periodo: '10:15' });
    igual(candidatosParaVaga(f.db, vaga10(f.cab)).length, 0);
    naFila(f, { telefone: '11988880002', periodo: '10:00' });
    igual(candidatosParaVaga(f.db, vaga10(f.cab)).length, 1);
  });
  teste('ordem de entrada', () => {
    const f = fx();
    const p1 = naFila(f); const p2 = naFila(f, { telefone: '11988880002' });
    igual(candidatosParaVaga(f.db, vaga10(f.cab)).map(x => x.id), [p1.id, p2.id]);
  });
  teste('encaixar cria agendamento e marca encaixado', () => {
    const f = fx(); const p = naFila(f);
    const r = encaixar(f.db, p.id, vaga10(f.cab), 'F', AG);
    igual(r.ok, true);
    igual(r.agendamento.origem, 'fila'); igual(r.agendamento.situacao, 'aguardando_sinal');
    igual(r.agendamento.doFila, { filaId: p.id, resposta: 'pendente' });
    igual(f.db.pegar('fila', p.id).situacao, 'encaixado');
    igual(r.sugestoes.map(s => s.chave), ['vaga_para_voce']);
  });
  teste('encaixar no ato fica confirmado esperando presença', () => {
    const f = fx(); const p = naFila(f, { pagamento: 'ato' });
    const r = encaixar(f.db, p.id, vaga10(f.cab), 'F', AG);
    igual(r.agendamento.situacao, 'confirmado'); igual(r.agendamento.presenca, 'pendente');
  });
  teste('vaga com fila passa sozinha para o primeiro', () => {
    const f = fx(); const { a } = agendaCheia(f);
    const p1 = naFila(f); const p2 = naFila(f, { telefone: '11988880002' });
    const r = cancelar(f.db, a.id, { por: 'barbearia', agora: AG }, 'F');
    igual(r.encaixado.doFila.filaId, p1.id);
    igual(f.db.pegar('fila', p2.id).situacao, 'aguardando');
    verdade(r.sugestoes.some(s => s.chave === 'vaga_para_voce'));
    verdade(!r.sugestoes.some(s => s.tipo === 'status'));
  });
  teste('naoQuis passa para o segundo da fila', () => {
    const f = fx(); const { a } = agendaCheia(f);
    naFila(f); const p2 = naFila(f, { telefone: '11988880002' });
    const r = cancelar(f.db, a.id, { por: 'barbearia', agora: AG }, 'F');
    const r2 = naoQuis(f.db, r.encaixado.id, 'F', AG);
    igual(r2.agendamento.situacao, 'cancelado');
    igual(r2.encaixado.doFila.filaId, p2.id);
    igual(f.db.pegar('fila', r.encaixado.doFila.filaId).situacao, 'nao_quis');
  });
  teste('vaga sem fila sugere post no Status', () => {
    const f = fx(); const { a } = agendaCheia(f);
    const r = cancelar(f.db, a.id, { por: 'cliente', destinoSinal: 'devolver', agora: AG }, 'Ana');
    igual(r.encaixado, null);
    const st = r.sugestoes.find(s => s.tipo === 'status');
    igual(st.chave, 'desistencia'); igual(st.vars.hora, '10:00');
  });
  teste('vaga não passa para quem pediu serviço que não cabe', () => {
    const f = fx(); const { a } = agendaCheia(f);
    naFila(f, { servicos: [f.sv('Corte + progressiva').id] });
    const r = cancelar(f.db, a.id, { por: 'barbearia', agora: AG }, 'F');
    igual(r.encaixado, null);
  });
  teste('expirarFila', () => {
    const f = fx(); const p = naFila(f, { data: '2026-11-29' }); naFila(f, { telefone: '11988880002' });
    expirarFila(f.db, '2026-12-01');
    igual(f.db.pegar('fila', p.id).situacao, 'expirado');
    igual(f.db.lista('fila').filter(x => x.situacao === 'aguardando').length, 1);
  });
  teste('vagasAbertasHoje acha o buraco depois de um cancelamento', () => {
    const f = fx();
    // dia cheio de 09:00 a 12:00 e 13:00 a 19:00 com blocos de 60 min
    const ids = [];
    ['09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00'].forEach((h, i) => {
      ids.push(agendarDireto(f.db, { telefone: '1197777' + String(1000 + i), nome: 'X', cabId: f.cab.id, servicos: [f.sv('Corte + sobrancelha e barba').id], data: '2026-12-02', hora: h, agora: '2026-12-02T08:00' }, 'F').agendamento.id);
    });
    igual(vagasAbertasHoje(f.db, '2026-12-02T08:00').length, 0);
    const ag = f.db.pegar('agendamentos', ids[4]);
    f.db.salvar('agendamentos', Object.assign(ag, { situacao: 'cancelado' }));
    igual(vagasAbertasHoje(f.db, '2026-12-02T08:00'), [{ cabId: f.cab.id, inicio: '2026-12-02T14:00', fim: '2026-12-02T15:00' }]);
  });
})();
