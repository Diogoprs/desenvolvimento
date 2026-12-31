/* Correções da revisão final (cada teste reproduz um problema encontrado) */
(() => {
  const AG = '2026-12-01T08:00';
  function dbCheio() {
    // banco semeado e storage quase sem espaço livre
    const base = memStorage(); const t = criarDb(base, 't'); semear(t);
    let usado = 0; for (const k in base._dados) usado += k.length + base._dados[k].length;
    const s = memStorage({ limite: usado + 150 });
    Object.assign(s._dados, base._dados);
    const db = criarDb(s, 't');
    return { db, s, cab: db.lista('cabeleireiros')[0], sv: n => db.lista('servicos').find(x => x.nome === n) };
  }
  teste('revisão #1: storage cheio com cliente novo devolve erro em vez de quebrar', () => {
    const f = dbCheio();
    const r = solicitar(f.db, { telefone: '11999990001', nome: 'Ana Maria da Silva Santos', cabId: f.cab.id, servicos: [f.sv('Corte degradê').id], data: '2026-12-02', hora: '10:00', pagamento: 'sinal', agora: AG }, 'Ana');
    igual(r.ok, false); verdade(/espaço/.test(r.erro), r.erro);
    const q = entrarFila(f.db, { telefone: '11999990001', nome: 'Ana Maria da Silva Santos', data: '2026-12-02', periodo: 'manha', servicos: [f.sv('Corte degradê').id] }, 'Ana');
    igual(q.ok, false); verdade(/espaço/.test(q.erro), q.erro);
  });
  teste('revisão #1: página do cliente libera o botão depois do erro', () => {
    const f = dbCheio(); db = f.db; novoPedidoCliente();
    Object.assign(pc, { servicos: [f.sv('Corte degradê').id], cabId: f.cab.id, data: '2026-12-02', hora: '10:00', nome: 'Ana Maria da Silva Santos', telefone: '11999990001', pagamento: 'sinal', aceite: true, passo: 6 });
    const r = enviarPedidoCliente(AG);
    igual(r.ok, false); igual(pc.enviando, false); verdade(/espaço/.test(pc.aviso), pc.aviso);
  });
  teste('revisão #2: limparComprovantes tira os de atendimentos encerrados', () => {
    const f = fx();
    const a = solicitar(f.db, { telefone: '11999990001', nome: 'Ana', cabId: f.cab.id, servicos: [f.sv('Corte degradê').id], data: '2026-12-02', hora: '10:00', pagamento: 'sinal', comprovante: 'data:x', agora: AG }, 'Ana').agendamento;
    const b = solicitar(f.db, { telefone: '11999990002', nome: 'Bia', cabId: f.cab.id, servicos: [f.sv('Corte degradê').id], data: '2026-12-02', hora: '14:00', pagamento: 'sinal', comprovante: 'data:y', agora: AG }, 'Bia').agendamento;
    recusar(f.db, a.id, {}, 'F');
    igual(limparComprovantes(f.db), 1);
    igual(f.db.pegar('agendamentos', a.id).sinal.comprovante, null);
    igual(f.db.pegar('agendamentos', b.id).sinal.comprovante, 'data:y');
  });
  teste('revisão #2: sem espaço, limpa comprovantes antigos sozinho e grava', () => {
    const f = fx();
    const a = solicitar(f.db, { telefone: '11999990001', nome: 'Ana', cabId: f.cab.id, servicos: [f.sv('Corte degradê').id], data: '2026-12-02', hora: '10:00', pagamento: 'sinal', comprovante: 'data:' + 'A'.repeat(20000), agora: AG }, 'Ana').agendamento;
    cancelar(f.db, a.id, { por: 'barbearia', agora: AG }, 'F');
    // copia para um storage com pouco espaço sobrando
    const s = memStorage(); Object.assign(s._dados, f.db.__storage ? {} : {});
    const fonte = f.db.exportar(); const g = criarDb(memStorage(), 't'); g.importar(fonte);
    let usado = 0; const st = memStorage(); const g2 = criarDb(st, 't'); g2.importar(fonte);
    for (const k in st._dados) usado += k.length + st._dados[k].length;
    const apertado = memStorage({ limite: usado + 3000 }); Object.assign(apertado._dados, st._dados);
    const h = criarDb(apertado, 't');
    const r = solicitar(h, { telefone: '11999990003', nome: 'Caio', cabId: f.cab.id, servicos: [f.sv('Corte degradê').id], data: '2026-12-02', hora: '15:00', pagamento: 'sinal', comprovante: 'data:' + 'B'.repeat(8000), agora: AG }, 'Caio');
    igual(r.ok, true, r.erro);
    igual(h.pegar('agendamentos', a.id).sinal.comprovante, null);
  });
  teste('revisão #3: telefone com 0 do DDD e sem DDD', () => {
    igual(normalizarTelefone('011 90000-1234'), '11900001234');
    igual(normalizarTelefone('0 11 90000-1234'), '11900001234');
    verdade(telefoneValido('(11) 90000-1234')); verdade(telefoneValido('1133334444'));
    verdade(!telefoneValido('90000-1234')); verdade(!telefoneValido('123'));
    const f = fx();
    const r = agendarDireto(f.db, { telefone: '90000-1234', nome: 'X', cabId: f.cab.id, servicos: [f.sv('Pezinho').id], data: '2026-12-02', hora: '10:00', agora: AG }, 'F');
    igual(r.erro, 'Informe o WhatsApp com DDD');
    igual(entrarFila(f.db, { telefone: '90000-1234', nome: 'X', data: '2026-12-02', periodo: 'manha', servicos: [f.sv('Pezinho').id] }, 'F').erro, 'Informe o WhatsApp com DDD');
  });
  teste('revisão #7: cabeleireiro que aceita pedido sem preferência fica com ele', () => {
    const f = fx();
    const leo = f.db.salvar('cabeleireiros', Object.assign(clonar(f.cab), { id: undefined, nome: 'Léo' })).registro;
    const ag = solicitar(f.db, { telefone: '11999990001', nome: 'Ana', cabId: null, servicos: [f.sv('Corte degradê').id], data: '2026-12-02', hora: '10:00', pagamento: 'ato', agora: AG }, 'Ana').agendamento;
    igual(ag.cabReserva, f.cab.id);
    const r = aceitar(f.db, ag.id, { agora: AG, cabId: leo.id }, 'Léo');
    igual(r.agendamento.cabId, leo.id);
  });
  teste('revisão #11: liberar vaga de quem não pagou o sinal usa a mensagem de prazo vencido', () => {
    const f = fx();
    const ag = solicitar(f.db, { telefone: '11999990001', nome: 'Ana', cabId: f.cab.id, servicos: [f.sv('Corte degradê').id], data: '2026-12-02', hora: '10:00', pagamento: 'sinal', agora: AG }, 'Ana').agendamento;
    aceitar(f.db, ag.id, { agora: AG }, 'F');
    const r = cancelar(f.db, ag.id, { por: 'barbearia', agora: '2026-12-01T11:00', motivo: 'vaga liberada' }, 'F');
    verdade(r.sugestoes.some(s => s.chave === 'prazo_sinal_vencido'), r.sugestoes.map(s => s.chave).join());
    verdade(MENSAGENS_PADRAO.prazo_sinal_vencido && !/devolvid/.test(MENSAGENS_PADRAO.prazo_sinal_vencido.texto));
  });
})();
