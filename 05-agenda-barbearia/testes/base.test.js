teste('normalizarTelefone', () => {
  igual(normalizarTelefone('(11) 9 0000-1234'), '11900001234');
  igual(normalizarTelefone('+55 11 90000-1234'), '11900001234');
  igual(normalizarTelefone('11900001234'), '11900001234');
});
teste('datas', () => {
  igual(somarMin('2026-12-23T11:30', 45), '2026-12-23T12:15');
  igual(somarMin('2026-12-31T23:30', 45), '2027-01-01T00:15');
  igual(diaSemana('2026-12-25'), 5);
  igual(diffMin('2026-12-23T09:00', '2026-12-23T10:30'), 90);
  igual(fmtMoeda(45), 'R$ 45,00');
  igual(fmtData('2026-12-23'), '23/12');
});
teste('salvar/lista/remover', () => {
  const db = criarDb(memStorage(), 't');
  const r = db.salvar('clientes', { telefone: '11999990000', nome: 'Ana' }).registro;
  verdade(r.id && r.atualizado_em && r.excluido === false);
  igual(db.lista('clientes').length, 1);
  db.remover('clientes', r.id);
  igual(db.lista('clientes').length, 0);
});
teste('dois dbs no mesmo storage não se sobrescrevem', () => {
  const s = memStorage(); const a = criarDb(s, 't'); const b = criarDb(s, 't');
  a.salvar('clientes', { telefone: '1', nome: 'A' });
  b.salvar('clientes', { telefone: '2', nome: 'B' });
  igual(a.lista('clientes').length, 2);
});
teste('salvar com cota estourada devolve erro', () => {
  const db = criarDb(memStorage({ limite: 200 }), 't');
  igual(db.salvar('clientes', { telefone: '1', nome: 'x'.repeat(500) }).erro, 'sem_espaco');
});
teste('garantirCliente não sobrescreve nome preenchido', () => {
  const db = criarDb(memStorage(), 't');
  garantirCliente(db, { telefone: '(11) 99999-0000', nome: 'Ana' });
  const c = garantirCliente(db, { telefone: '11999990000', nome: 'Outra' });
  igual(c.nome, 'Ana'); igual(db.lista('clientes').length, 1);
});
teste('semear cria tabela do Rafael uma vez', () => {
  const db = criarDb(memStorage(), 't'); semear(db); semear(db);
  igual(db.lista('servicos').length, 29);
  igual(db.lista('cabeleireiros').length, 1);
  igual(db.lista('cabeleireiros')[0].nome, 'Rafael Souza');
  igual(db.config().regras.diasFechados, ['2026-12-25', '2027-01-01']);
  igual(db.config().regras.restricoes.map(r => r.data), ['2026-12-23', '2026-12-24', '2026-12-31']);
});
teste('exportar e importar', () => {
  const a = criarDb(memStorage(), 't'); semear(a);
  const b = criarDb(memStorage(), 't');
  igual(b.importar(a.exportar()).ok, true);
  igual(b.lista('servicos').length, 29);
  igual(b.importar('lixo').ok, false);
});
