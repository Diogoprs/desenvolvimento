/* ================== FILA DE ESPERA ==================
   Regra do usuário: quando abre uma vaga e há alguém na fila que cabe nela, o sistema coloca
   sozinho o primeiro da fila no horário e sugere a mensagem para avisá-lo. Se ninguém da fila
   cabe, sugere o post no Status. Nada é enviado sem o cabeleireiro tocar. */

function entrarFila(db, d, quem) {
  if (!telefoneValido(d.telefone)) return { ok: false, erro: 'Informe o WhatsApp com DDD' };
  if (!d.servicos || !d.servicos.length) return { ok: false, erro: 'Escolha pelo menos um serviço' };
  const cli = garantirCliente(db, { telefone: d.telefone, nome: d.nome });
  if (!cli) return { ok: false, erro: ERRO_SEM_ESPACO };
  const r = db.salvar('fila', {
    clienteId: cli.id, data: d.data, cabId: d.cabId || null, periodo: d.periodo || 'manha',
    servicos: d.servicos, pagamento: d.pagamento || db.config().regras.pagamentoPadraoFila || 'sinal',
    situacao: 'aguardando', agendamentoId: null, quem: quem || ''
  });
  return r.ok ? { ok: true, registro: r.registro } : { ok: false, erro: ERRO_SEM_ESPACO };
}

function periodoBate(periodo, hora) {
  if (/^\d\d:\d\d$/.test(periodo)) return periodo === hora;
  const m = paraMin(hora);
  if (periodo === 'manha') return m < 720;
  if (periodo === 'tarde') return m >= 720 && m < 1080;
  if (periodo === 'noite') return m >= 1080;
  return true;
}
const NOMES_PERIODO = { manha: 'manhã', tarde: 'tarde', noite: 'noite' };
const fmtPeriodo = p => NOMES_PERIODO[p] || ('às ' + p);

/** Quem da fila cabe nessa vaga, na ordem de entrada. */
function candidatosParaVaga(db, vaga, agora = agoraLocal()) {
  const data = vaga.inicio.slice(0, 10), hora = vaga.inicio.slice(11, 16);
  const cab = db.pegar('cabeleireiros', vaga.cabId);
  if (!cab) return [];
  const cfg = db.config(), ags = db.lista('agendamentos'), bls = db.lista('bloqueios');
  return db.lista('fila')
    .filter(f => f.situacao === 'aguardando' && f.data === data && (!f.cabId || f.cabId === cab.id) && periodoBate(f.periodo, hora))
    .filter(f => validarMarcacao({ data, hora, cab, servicos: _servicos(db, f.servicos), agendamentos: ags, bloqueios: bls, config: cfg, agora, ignorarAntecedencia: true }).ok)
    .sort((a, b) => (a.criado_em || '').localeCompare(b.criado_em || ''));
}

function encaixar(db, filaId, vaga, quem, agora = agoraLocal()) {
  const f = db.pegar('fila', filaId);
  if (!f || f.situacao !== 'aguardando') return { ok: false, erro: 'Essa pessoa não está mais na fila', sugestoes: [] };
  const cli = db.pegar('clientes', f.clienteId);
  const r = agendarDireto(db, {
    telefone: cli.telefone, nome: cli.nome, cabId: vaga.cabId, servicos: f.servicos,
    data: vaga.inicio.slice(0, 10), hora: vaga.inicio.slice(11, 16), pagamento: f.pagamento,
    origem: 'fila', doFila: { filaId: f.id, resposta: 'pendente' }, agora
  }, quem);
  if (!r.ok) return r;
  db.salvar('fila', Object.assign(f, { situacao: 'encaixado', agendamentoId: r.agendamento.id }));
  r.sugestoes.push(sugerir(db, { chave: 'vaga_para_voce', agendamentoId: r.agendamento.id, clienteId: f.clienteId, motivo: 'Vaga passada para quem estava na fila' }));
  return r;
}

/** Chamado sempre que uma vaga abre. */
function tratarVagaAberta(db, vaga, quem, agora = agoraLocal()) {
  const cands = candidatosParaVaga(db, vaga, agora);
  for (const c of cands) {
    const r = encaixar(db, c.id, vaga, quem, agora);
    if (r.ok) return { encaixado: r.agendamento, sugestoes: r.sugestoes };
  }
  const cab = db.pegar('cabeleireiros', vaga.cabId);
  const s = sugerir(db, {
    tipo: 'status', chave: 'desistencia', motivo: 'Abriu vaga e ninguém da fila serve para ela',
    vars: { data: fmtData(vaga.inicio.slice(0, 10)), hora: vaga.inicio.slice(11, 16), cabeleireiro: cab ? cab.nome : '', dia: vaga.inicio.slice(0, 10) }
  });
  return { encaixado: null, sugestoes: [s] };
}

function expirarFila(db, hoje = hojeStr()) {
  db.lista('fila').filter(f => f.situacao === 'aguardando' && f.data < hoje)
    .forEach(f => db.salvar('fila', Object.assign(f, { situacao: 'expirado' })));
}

/** Até quando o horário fica livre a partir de `inicio` (próximo agendamento, bloqueio, almoço ou fim do expediente). */
function fimDoLivre(data, cab, inicio, ags, bls) {
  const ex = cab.expediente[diaSemana(data)];
  const ini = inicio.slice(11, 16);
  let fim = data + 'T' + ex.fim;
  if (ex.almocoIni && ini < ex.almocoIni) fim = data + 'T' + ex.almocoIni;
  for (const ag of ags) {
    const o = ocupacao(ag);
    if (o && o.cabId === cab.id && o.inicio >= inicio && o.inicio < fim) fim = o.inicio;
  }
  for (const b of bls) if (b.cabId === cab.id && b.inicio >= inicio && b.inicio < fim) fim = b.inicio;
  return fim;
}

/** Horários livres de hoje (do agora até o fim do expediente) onde cabe pelo menos o menor serviço. */
function vagasAbertasHoje(db, agora = agoraLocal()) {
  const data = agora.slice(0, 10), cfg = db.config();
  const ativos = db.lista('servicos').filter(s => s.ativo !== false);
  if (!ativos.length) return [];
  const menor = Math.min(...ativos.map(s => s.duracao || 0).filter(Boolean));
  const ags = db.lista('agendamentos'), bls = db.lista('bloqueios');
  const r = [];
  for (const cab of db.lista('cabeleireiros').filter(c => c.ativo !== false)) {
    const livres = slotsLivres({ data, cab, duracao: menor, agendamentos: ags, bloqueios: bls, config: cfg, agora, ignorarAntecedencia: true });
    let fimAtual = '';
    for (const h of livres) {
      const inicio = data + 'T' + h;
      if (inicio < fimAtual) continue;
      fimAtual = fimDoLivre(data, cab, inicio, ags, bls);
      r.push({ cabId: cab.id, inicio, fim: fimAtual });
    }
  }
  return r;
}
