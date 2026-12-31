/* ---- Tarefa 12: página do cliente ---- */
(() => {
  const AG = '2026-12-01T08:00';
  function cliFx(storage) {
    const f = fx(); if (storage) { db = criarDb(storage, 't'); semear(db); f.db = db; f.cab = db.lista('cabeleireiros')[0]; f.sv = n => db.lista('servicos').find(s => s.nome === n); } else db = f.db;
    novoPedidoCliente();
    return f;
  }
  function preencherAte6(f, o = {}) {
    Object.assign(pc, { servicos: [f.sv('Corte degradê').id], cabId: f.cab.id, data: '2026-12-02', hora: '10:00', nome: 'Ana', telefone: '11999990001', pagamento: 'sinal', aceite: true, passo: 6 }, o);
  }

  teste('reduzirImagem deixa abaixo de 150 KB', async () => {
    const c = document.createElement('canvas'); c.width = 1600; c.height = 1200;
    const x = c.getContext('2d'); const img = x.createImageData(1600, 1200);
    for (let i = 0; i < img.data.length; i += 4) { img.data[i] = Math.random() * 255; img.data[i + 1] = Math.random() * 255; img.data[i + 2] = Math.random() * 255; img.data[i + 3] = 255; }
    x.putImageData(img, 0, 0);
    const blob = await new Promise(ok => c.toBlob(ok, 'image/png'));
    const url = await reduzirImagem(new File([blob], 'foto.png', { type: 'image/png' }));
    verdade(url.startsWith('data:image/jpeg'));
    verdade(url.length * 0.75 < 150 * 1024, 'tamanho ' + Math.round(url.length * 0.75 / 1024) + ' KB');
  });
  teste('horário pego no meio do caminho volta ao passo 4', () => {
    const f = cliFx(); preencherAte6(f);
    solicitar(db, { telefone: '11999990009', nome: 'Outro', cabId: f.cab.id, servicos: [f.sv('Corte degradê').id], data: '2026-12-02', hora: '10:00', pagamento: 'sinal', agora: AG }, 'Outro');
    const r = enviarPedidoCliente(AG);
    igual(r.ok, false); igual(pc.passo, 4); verdade(pc.aviso.includes('acabou de ser ocupado'));
  });
  teste('pedido do cliente fica solicitado e guarda o comprovante', () => {
    const f = cliFx(); preencherAte6(f, { comprovante: 'data:image/jpeg;base64,AAAA' });
    const r = enviarPedidoCliente(AG);
    igual(r.ok, true); igual(pc.passo, 7);
    igual(r.agendamento.situacao, 'solicitado'); igual(r.agendamento.sinal.comprovante, 'data:image/jpeg;base64,AAAA');
  });
  teste('química some do dia 23/12', () => {
    const f = cliFx();
    pc.servicos = [f.sv('Corte + progressiva').id]; pc.cabId = f.cab.id; pc.passo = 3;
    escolherDiaCliente('2026-12-23');
    igual(pc.passo, 1); verdade(pc.aviso.includes('Químicas'));
    pc.servicos = [f.sv('Corte degradê').id]; pc.passo = 3;
    escolherDiaCliente('2026-12-23');
    igual(pc.passo, 4);
  });
  teste('dias fechados aparecem desabilitados', () => {
    const f = cliFx(); pc.servicos = [f.sv('Corte degradê').id]; pc.cabId = f.cab.id;
    const h = htmlPassoDia('2026-12-20T08:00');
    verdade(/disabled[^>]*title="Barbearia fechada"/.test(h));
  });
  teste('sem preferência só lista cabeleireiros que fazem os serviços', () => {
    const f = cliFx();
    const leo = db.salvar('cabeleireiros', Object.assign(clonar(f.cab), { id: undefined, nome: 'Léo', servicos: [f.sv('Pezinho').id] })).registro;
    pc.servicos = [f.sv('Corte degradê').id];
    const h = htmlPassoCabeleireiro();
    verdade(h.includes('Rafael Souza')); verdade(!h.includes('Léo')); verdade(!h.includes('Sem preferência'));
    db.salvar('cabeleireiros', Object.assign(clonar(f.cab), { id: undefined, nome: 'Bia' }));
    verdade(htmlPassoCabeleireiro().includes('Sem preferência'));
    verdade(leo.id);
  });
  teste('cancelar com menos de 48h avisa que perde o sinal', () => {
    const f = cliFx(); preencherAte6(f);
    const ag = enviarPedidoCliente(AG).agendamento;
    aceitar(db, ag.id, { agora: AG }, 'F'); registrarSinal(db, ag.id, { valor: 45 }, 'F');
    verdade(htmlConfirmarCancelamento(ag.id, '2026-12-01T12:00').includes('não é devolvido'));
    verdade(!htmlConfirmarCancelamento(ag.id, '2026-11-25T12:00').includes('não é devolvido'));
  });
  teste('comprovante grande com cota estourada mostra mensagem', () => {
    const f = cliFx(memStorage({ limite: 60000 }));
    preencherAte6(f, { comprovante: 'data:image/jpeg;base64,' + 'A'.repeat(80000) });
    const r = enviarPedidoCliente(AG);
    igual(r.ok, false); verdade(r.erro.includes('espaço'));
  });
  teste('entrar na fila pela página', () => {
    const f = cliFx(); preencherAte6(f, { passo: 4, periodo: 'tarde' });
    const r = entrarFilaCliente();
    igual(r.ok, true); igual(db.lista('fila')[0].periodo, 'tarde');
  });
})();
