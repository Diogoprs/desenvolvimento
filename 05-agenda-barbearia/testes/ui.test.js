/* Fumaça das telas: cada tela monta o HTML sem erro, com um banco em memória. */
function uiFx(perfilTipo = 'proprietario') {
  const f = fx();
  db = f.db;
  const cfg = db.config();
  if (perfilTipo === 'cabeleireiro') {
    const cab2 = db.salvar('cabeleireiros', Object.assign(clonar(f.cab), { id: undefined, nome: 'Léo' })).registro;
    cfg.perfis.leo = { nome: 'Léo', tipo: 'cabeleireiro', pin: '', cabId: cab2.id, telas: {} };
    db.salvarConfig(cfg);
    f.cab2 = cab2;
    entrar('leo', '');
  } else entrar('rafael', '');
  return f;
}
teste('pode respeita perfis', () => {
  uiFx('proprietario');
  verdade(pode('config')); verdade(pode('agenda'));
  uiFx('cabeleireiro');
  verdade(!pode('config')); verdade(pode('agenda')); verdade(pode('hoje'));
});
teste('entrar com PIN errado não entra', () => {
  const f = fx(); db = f.db; const cfg = db.config(); cfg.perfis.rafael.pin = '1234'; db.salvarConfig(cfg);
  sair();
  igual(entrar('rafael', '0000').ok, false);
  igual(perfilAtual(), null);
  igual(entrar('rafael', '1234').ok, true);
});
teste('render de cada tela devolve HTML sem erro', () => {
  for (const tipo of ['proprietario', 'cabeleireiro']) {
    uiFx(tipo);
    for (const t of Object.keys(TELAS)) {
      if (!pode(t)) continue;
      const h = TELAS[t].render();
      verdade(typeof h === 'string' && h.length > 20, t + ' (' + tipo + ')');
    }
  }
});
teste('cartaoSugestao mostra botão do WhatsApp', () => {
  const f = uiFx();
  const r = solicitar(db, { telefone: '11999990001', nome: 'Ana', cabId: f.cab.id, servicos: [f.sv('Corte degradê').id], data: '2026-12-02', hora: '10:00', pagamento: 'sinal', agora: '2026-12-01T08:00' }, 'Ana');
  const s = aceitar(db, r.agendamento.id, { agora: '2026-12-01T08:00' }, 'F').sugestoes[0];
  const h = cartaoSugestao(s);
  verdade(h.includes('wa.me/5511999990001')); verdade(h.includes('Enviar no WhatsApp'));
});
teste('cartaoSugestao de Status oferece postar', () => {
  uiFx();
  const s = sugerir(db, { tipo: 'status', chave: 'desistencia', vars: { data: '02/12', hora: '10:00', cabeleireiro: 'F' }, motivo: 'x' });
  verdade(cartaoSugestao(s).includes('Postar no Status'));
});

/* ---- Tarefa 8: Hoje e Pedidos ---- */
function pedidoUi(f, o = {}) {
  return solicitar(db, Object.assign({ telefone: '11999990001', nome: 'Ana', cabId: f.cab.id, servicos: [f.sv('Corte degradê').id], data: '2026-12-02', hora: '10:00', pagamento: 'sinal', agora: '2026-12-01T08:00' }, o), 'Ana').agendamento;
}
teste('Hoje mostra mensagens a enviar e pedido novo antes do próximo atendimento', () => {
  const f = uiFx();
  pedidoUi(f);
  agendarDireto(db, { telefone: '11999990002', nome: 'Bia', cabId: f.cab.id, servicos: [f.sv('Pezinho').id], data: '2026-12-02', hora: '15:00', agora: '2026-12-02T08:00' }, 'F');
  const h = renderHoje('2026-12-02T09:00');
  const iMsg = h.indexOf('Mensagens a enviar'), iPed = h.indexOf('Pedidos novos'), iProx = h.indexOf('Próximos atendimentos');
  verdade(iMsg >= 0 && iPed > iMsg && iProx > iPed, [iMsg, iPed, iProx].join(','));
});
teste('mensagens a enviar some depois de enviada', () => {
  const f = uiFx();
  const a = pedidoUi(f);
  const s = aceitar(db, a.id, { agora: '2026-12-01T08:00' }, 'F').sugestoes[0];
  verdade(renderHoje('2026-12-01T09:00').includes('sug-' + s.id));
  marcarSugestao(db, s.id, 'enviada');
  verdade(!renderHoje('2026-12-01T09:00').includes('sug-' + s.id));
});
teste('pedido atrasado tem classe atrasado', () => {
  const f = uiFx(); pedidoUi(f);
  verdade(renderHoje('2026-12-01T11:30').includes('atrasado'));
  verdade(!renderHoje('2026-12-01T08:30').includes('ag solicitado atrasado'));
});
teste('cabeleireiro não vê pedido de outro', () => {
  const f = uiFx('cabeleireiro');
  pedidoUi(f); // para o Rafael
  verdade(!renderPedidos().includes('Ana'));
});
teste('sem preferência aparece para todos com Pegar', () => {
  const f = uiFx('cabeleireiro');
  pedidoUi(f, { cabId: null });
  const h = renderPedidos();
  verdade(h.includes('Ana')); verdade(h.includes('Pegar'));
});
teste('encaixado da fila mostra Aceitou e Não quis', () => {
  const f = uiFx();
  const fl = entrarFila(db, { telefone: '11988880001', nome: 'Rui', data: '2026-12-02', periodo: 'manha', servicos: [f.sv('Corte degradê').id], pagamento: 'sinal' }, 'Rui').registro;
  encaixar(db, fl.id, { cabId: f.cab.id, inicio: '2026-12-02T10:00', fim: '2026-12-02T10:40' }, 'F', '2026-12-01T08:00');
  const h = renderHoje('2026-12-02T08:00');
  verdade(h.includes('Rui')); verdade(h.includes('Aceitou')); verdade(h.includes('Não quis'));
});

/* ---- Tarefa 9: Agenda ---- */
teste('agenda do dia fechado mostra o motivo', () => {
  uiFx();
  agendaVisao.data = '2026-12-25'; agendaVisao.cabId = '';
  verdade(renderAgenda('2026-12-01T08:00').includes('Barbearia fechada'));
});
teste('bloco do agendamento ocupa as linhas da duração', () => {
  const f = uiFx();
  agendarDireto(db, { telefone: '11999990002', nome: 'Bia', cabId: f.cab.id, servicos: [f.sv('Corte degradê').id], data: '2026-12-02', hora: '10:00', agora: '2026-12-01T08:00' }, 'F');
  agendaVisao.data = '2026-12-02'; agendaVisao.cabId = '';
  const h = renderAgenda('2026-12-01T08:00');
  verdade(h.includes('data-linhas="3"')); verdade(h.includes('Bia'));
});
teste('cabeleireiro só vê a própria coluna', () => {
  const f = uiFx('cabeleireiro');
  agendaVisao.data = '2026-12-02'; agendaVisao.cabId = '';
  const h = renderAgenda('2026-12-01T08:00');
  verdade(h.includes('Léo')); verdade(!h.includes('<h3>Rafael Souza</h3>'));
  verdade(f.cab2);
});
teste('serviços de química somem em 23/12 no modal de marcar', () => {
  const f = uiFx();
  const h = htmlMarcar(f.cab.id, '2026-12-23T10:00');
  verdade(!h.includes('Corte + progressiva')); verdade(h.includes('Corte degradê'));
  verdade(htmlMarcar(f.cab.id, '2026-12-22T10:00').includes('Corte + progressiva'));
});
teste('semana lista os dias do cabeleireiro', () => {
  const f = uiFx();
  agendaVisao.modo = 'semana'; agendaVisao.data = '2026-12-02'; agendaVisao.cabId = f.cab.id;
  const h = renderAgenda('2026-12-01T08:00');
  verdade(h.includes('Folga')); verdade(h.includes('quarta'));
  agendaVisao.modo = 'dia';
});

/* ---- Tarefa 10: Fila e Clientes ---- */
teste('fila mostra só aguardando de hoje em diante', () => {
  const f = uiFx();
  entrarFila(db, { telefone: '11988880001', nome: 'Rui', data: '2026-12-02', periodo: 'manha', servicos: [f.sv('Corte degradê').id] }, 'Rui');
  entrarFila(db, { telefone: '11988880002', nome: 'Velho', data: '2026-11-20', periodo: 'manha', servicos: [f.sv('Corte degradê').id] }, 'V');
  const h = renderFila('2026-12-01T08:00');
  verdade(h.includes('Rui')); verdade(!h.includes('Velho'));
});
teste('ficha mostra alerta com 2 faltas', () => {
  const f = uiFx();
  for (const hora of ['10:00', '14:00']) {
    const a = agendarDireto(db, { telefone: '11999990005', nome: 'Faltoso', cabId: f.cab.id, servicos: [f.sv('Pezinho').id], data: '2026-12-02', hora, agora: '2026-12-01T08:00' }, 'F').agendamento;
    marcarFalta(db, a.id, 'F');
  }
  const c = clientePorTelefone(db, '11999990005');
  verdade(htmlFichaCliente(c.id).includes('faltou 2 vezes'));
});
teste('busca por telefone em qualquer formato', () => {
  uiFx();
  garantirCliente(db, { telefone: '11900001234', nome: 'Diogo' });
  garantirCliente(db, { telefone: '11999990000', nome: 'Outro' });
  const r = buscarClientes('(11) 90000-1234');
  igual(r.map(c => c.nome), ['Diogo']);
  igual(buscarClientes('dio').map(c => c.nome), ['Diogo']);
});

/* ---- Tarefa 11: Configurações ---- */
teste('cabeleireiro não acessa config', () => {
  uiFx('cabeleireiro');
  verdade(!pode('config'));
  verdade(renderConfig().includes('Só o proprietário'));
});
teste('salvar serviço altera preço na lista', () => {
  const f = uiFx();
  const s = f.sv('Corte degradê');
  salvarServicoDados(Object.assign({}, s, { preco: 50 }));
  igual(db.pegar('servicos', s.id).preco, 50);
  verdade(renderConfig().includes('R$ 50,00'));
});
teste('novo serviço entra para todos os cabeleireiros', () => {
  const f = uiFx();
  const s = salvarServicoDados({ nome: 'Luzes nova', categoria: 'Químicas', preco: 99, duracao: 60, ativo: true });
  verdade(db.pegar('cabeleireiros', f.cab.id).servicos.includes(s.id));
});
teste('novo cabeleireiro cria perfil', () => {
  uiFx();
  const c = salvarCabeleireiroDados({ nome: 'Léo Silva', whats: '11911112222', pin: '4321' });
  const cfg = db.config();
  const perfil = Object.values(cfg.perfis).find(p => p.cabId === c.id);
  igual(perfil.tipo, 'cabeleireiro'); igual(perfil.pin, '4321');
  igual(c.servicos.length, db.lista('servicos').length);
  verdade(c.expediente[2]);
});
teste('restaurar mensagem padrão', () => {
  uiFx();
  const cfg = db.config(); cfg.mensagens.confirmado = 'xx'; db.salvarConfig(cfg);
  restaurarMensagem('confirmado');
  igual(textoMensagem(db, 'confirmado'), MENSAGENS_PADRAO.confirmado.texto);
});
teste('meu expediente: cabeleireiro muda o próprio horário', () => {
  const f = uiFx('cabeleireiro');
  salvarExpedienteDados(f.cab2.id, { 2: null }, { [f.sv('Corte degradê').id]: 30 });
  const c = db.pegar('cabeleireiros', f.cab2.id);
  igual(c.expediente[2], null); igual(c.duracoes[f.sv('Corte degradê').id], 30);
  verdade(c.expediente[3]);
});
