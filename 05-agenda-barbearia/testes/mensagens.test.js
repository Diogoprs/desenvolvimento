(() => {
  const AG = '2026-12-01T08:00';
  teste('linkWhats normaliza e codifica', () => {
    verdade(linkWhats('(11) 9 0000-1234', 'Olá João & cia').startsWith('https://wa.me/5511900001234?text=Ol%C3%A1%20Jo%C3%A3o%20%26%20cia'));
    verdade(linkWhats('+55 11 90000-1234', 'x').startsWith('https://wa.me/5511900001234?'));
  });
  teste('preencher troca variáveis e mantém desconhecidas', () => {
    igual(preencher('Oi {nome}, {xyz}!', { nome: 'Ana' }), 'Oi Ana, {xyz}!');
  });
  teste('link vazio vira telefone', () => {
    const f = fx(); const cfg = f.db.config();
    cfg.estabelecimento.whats = '11900001234'; f.db.salvarConfig(cfg);
    igual(linkAgendamento(f.db), 'chame no WhatsApp (11) 90000-1234');
    cfg.linkAgendamento = 'https://rafael.netlify.app/agendar'; f.db.salvarConfig(cfg);
    igual(linkAgendamento(f.db), 'https://rafael.netlify.app/agendar');
  });
  teste('mensagem editada em config substitui o padrão', () => {
    const f = fx(); const cfg = f.db.config();
    cfg.mensagens.confirmado = 'Fechado, {nome}!'; f.db.salvarConfig(cfg);
    igual(textoMensagem(f.db, 'confirmado'), 'Fechado, {nome}!');
    igual(textoMensagem(f.db, 'recusado'), MENSAGENS_PADRAO.recusado.texto);
  });
  teste('todas as chaves do padrão existem', () => {
    ['pedido_recebido', 'aceito_pix', 'confirmado', 'recusado', 'proposta', 'remarcado', 'cancelado', 'desistencia_recebida', 'desistencia_retido',
     'lembrete_vespera', 'lembrete_2h', 'confirmar_presenca', 'lembrete_sinal', 'vaga_para_voce', 'obrigado', 'falta', 'aniversario',
     'fidelidade_premio', 'ausencia_whatsapp', 'saudacao_whatsapp'].forEach(k => verdade(MENSAGENS_PADRAO[k] && MENSAGENS_PADRAO[k].texto, k));
    verdade(MENSAGENS_PADRAO.confirmar_presenca.texto.endsWith('Responda *1* para confirmar ou *2* para desmarcar.'));
  });
  teste('mensagemPara monta texto do agendamento', () => {
    const f = fx(); const cfg = f.db.config(); cfg.estabelecimento.pix = 'pix@rafael'; f.db.salvarConfig(cfg);
    const r = solicitar(f.db, { telefone: '11999990001', nome: 'Ana', cabId: f.cab.id, servicos: [f.sv('Corte degradê').id], data: '2026-12-02', hora: '10:00', pagamento: 'sinal', agora: AG }, 'Ana');
    const m = mensagemPara(f.db, r.agendamento, 'aceito_pix');
    verdade(m.texto.includes('Ana')); verdade(m.texto.includes('02/12')); verdade(m.texto.includes('10:00'));
    verdade(m.texto.includes('R$ 45,00')); verdade(m.texto.includes('pix@rafael'));
    verdade(m.url.startsWith('https://wa.me/5511999990001?text='));
  });
  teste('mensagem para a barbearia vai ao WhatsApp do estabelecimento', () => {
    const f = fx(); const cfg = f.db.config(); cfg.estabelecimento.whats = '11900001234'; f.db.salvarConfig(cfg);
    const r = solicitar(f.db, { telefone: '11999990001', nome: 'Ana', cabId: f.cab.id, servicos: [f.sv('Corte degradê').id], data: '2026-12-02', hora: '10:00', pagamento: 'sinal', agora: AG }, 'Ana');
    verdade(mensagemParaBarbearia(f.db, r.agendamento).url.startsWith('https://wa.me/5511900001234?'));
  });
  teste('mensagemDaSugestao usa vars da sugestão sem agendamento', () => {
    const f = fx(); const c = garantirCliente(f.db, { telefone: '11999990009', nome: 'Zé' });
    const s = sugerir(f.db, { chave: 'aniversario', clienteId: c.id, vars: {} });
    verdade(mensagemDaSugestao(f.db, s).texto.includes('Zé'));
  });
})();
teste('linha que fica vazia (só emoji) some da mensagem', () => {
  const f = fx();
  const r = agendarDireto(f.db, { telefone: '11999990001', nome: 'Ana', cabId: f.cab.id, servicos: [f.sv('Corte degradê').id], data: '2026-12-02', hora: '10:00', agora: '2026-12-01T08:00' }, 'F');
  const t = mensagemPara(f.db, r.agendamento, 'confirmado').texto;
  verdade(!/\n📍\s*\n/.test(t), t);
  const cfg = f.db.config(); cfg.estabelecimento.endereco = 'Rua A, 1'; f.db.salvarConfig(cfg);
  verdade(mensagemPara(f.db, r.agendamento, 'confirmado').texto.includes('📍 Rua A, 1'));
});
