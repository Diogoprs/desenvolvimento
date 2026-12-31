/* ================== TELAS FILA DE ESPERA E CLIENTES ================== */

/* ---------- Fila ---------- */
function renderFila(agora = agoraLocal()) {
  const hoje = agora.slice(0, 10);
  expirarFila(db, hoje);
  const itens = db.lista('fila').filter(f => f.situacao === 'aguardando' && f.data >= hoje && (souDono() || !f.cabId || f.cabId === meuCabId()))
    .sort((a, b) => a.data.localeCompare(b.data) || (a.criado_em || '').localeCompare(b.criado_em || ''));
  let h = '<div class="acoes" style="margin-bottom:14px"><button class="btn" onclick="abrirNovaFila()" title="Colocar um cliente na fila de espera">➕ Colocar na fila</button></div>' +
    '<p class="dica-txt">Quando um horário abre, o sistema passa a vaga sozinho para o primeiro da fila que cabe nela e sugere a mensagem para avisá-lo.</p>';
  if (!itens.length) return h + '<div class="vazio">Ninguém na fila de espera.</div>';
  const porDia = {};
  itens.forEach(f => (porDia[f.data] = porDia[f.data] || []).push(f));
  for (const data of Object.keys(porDia)) {
    h += '<section class="secao"><h2>' + fmtDiaSemana(data) + ', ' + fmtData(data) + '</h2><div class="grade-cards">' +
      porDia[data].map((f, i) => {
        const cli = db.pegar('clientes', f.clienteId) || {};
        return '<div class="cartao"><div class="linha1"><b>' + (i + 1) + 'º · ' + esc(cli.nome || fmtTelefone(cli.telefone)) + '</b><span class="selo">' + esc(fmtPeriodo(f.periodo)) + '</span></div>' +
          '<div class="info">✂️ ' + esc(nomeServicos(f.servicos)) + '</div><div class="info">💈 ' + esc(f.cabId ? nomeCab(f.cabId) : 'Qualquer cabeleireiro') + ' · ' + esc(NOMES_PAGAMENTO[f.pagamento] || '') + '</div>' +
          '<div class="acoes"><button class="btn sec" onclick="abrirEncaixeManual(\'' + f.id + '\')" title="Escolher um horário livre para esta pessoa">📅 Encaixar manualmente</button>' +
          '<a class="btn whats" href="' + esc(linkWhats(cli.telefone, 'Olá, ' + (cli.nome || '').split(' ')[0] + '! Aqui é da ' + db.config().estabelecimento.nome + ', sobre a fila de espera:')) + '" target="_blank" rel="noopener" title="Falar com a pessoa">📲</a>' +
          '<button class="btn perigo" onclick="tirarDaFila(\'' + f.id + '\')" title="Tirar esta pessoa da fila">Tirar</button></div></div>';
      }).join('') + '</div></section>';
  }
  return h;
}
function tirarDaFila(id) { confirmar('Tirar esta pessoa da fila?').then(ok => { if (ok) { db.remover('fila', id); render(); } }); }

function abrirNovaFila() {
  const servs = db.lista('servicos').filter(s => s.ativo !== false).sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
  const cabs = db.lista('cabeleireiros').filter(c => c.ativo !== false);
  abrirModal('<div class="linha-form"><label>Telefone<input id="f-tel" inputmode="tel"></label><label>Nome<input id="f-nome"></label></div>' +
    '<div class="linha-form"><label>Dia<input id="f-data" type="date" value="' + hojeStr() + '"></label>' +
    '<label>Período<select id="f-per"><option value="manha">Manhã</option><option value="tarde">Tarde</option><option value="noite">Noite</option></select></label>' +
    '<label>Horário exato (opcional)<input id="f-hora" type="time" step="900"></label></div>' +
    '<label>Cabeleireiro<select id="f-cab"><option value="">Qualquer um</option>' + cabs.map(c => '<option value="' + c.id + '">' + esc(c.nome) + '</option>').join('') + '</select></label>' +
    '<label>Pagamento quando receber a vaga<select id="f-pag">' + Object.keys(NOMES_PAGAMENTO).map(k => '<option value="' + k + '">' + NOMES_PAGAMENTO[k] + '</option>').join('') + '</select></label>' +
    '<label>Serviços</label>' + servs.map(s => '<label class="chk"><input type="checkbox" class="f-serv" value="' + s.id + '"> ' + esc(s.nome) + ' — ' + fmtMoeda(s.preco) + '</label>').join('') +
    '<div class="acoes"><button class="btn" onclick="confirmarNovaFila()">➕ Colocar na fila</button></div>', { titulo: 'Fila de espera' });
}
function confirmarNovaFila() {
  const v = id => document.getElementById(id).value;
  const r = entrarFila(db, { telefone: v('f-tel'), nome: v('f-nome'), data: v('f-data'), cabId: v('f-cab') || null, periodo: v('f-hora') || v('f-per'),
    servicos: [...document.querySelectorAll('.f-serv:checked')].map(i => i.value), pagamento: v('f-pag') }, quem());
  if (!r.ok) { toast(r.erro); return; }
  fecharModal(); toast('Colocado na fila'); render();
}
function abrirEncaixeManual(filaId) {
  const f = db.pegar('fila', filaId);
  const servs = _servicos(db, f.servicos);
  const cabs = db.lista('cabeleireiros').filter(c => c.ativo !== false && (!f.cabId || c.id === f.cabId));
  const ops = slotsSemPreferencia({ data: f.data, cabs, servicos: servs, agendamentos: db.lista('agendamentos'), bloqueios: db.lista('bloqueios'), config: db.config() });
  abrirModal(ops.length ? '<p>Horários livres em ' + fmtData(f.data) + ':</p><div class="horas">' + ops.map(o =>
    '<button class="hora-btn" onclick="confirmarEncaixe(\'' + filaId + '\',\'' + o.cabIds[0] + '\',\'' + o.hora + '\')">' + o.hora + ' · ' + esc(nomeCab(o.cabIds[0]).split(' ')[0]) + '</button>').join('') + '</div>'
    : '<div class="vazio">Não há horário livre neste dia para esses serviços.</div>', { titulo: 'Encaixar manualmente' });
}
function confirmarEncaixe(filaId, cabId, hora) {
  const f = db.pegar('fila', filaId), cab = db.pegar('cabeleireiros', cabId);
  const inicio = f.data + 'T' + hora;
  aplicarAcao(encaixar(db, filaId, { cabId, inicio, fim: somarMin(inicio, duracaoTotal(_servicos(db, f.servicos), cab)) }, quem()));
}

/* ---------- Clientes ---------- */
let buscaCliente = '';
function buscarClientes(txt) {
  const t = String(txt || '').trim().toLowerCase(), dig = normalizarTelefone(txt);
  return db.lista('clientes').filter(c => !t || (c.nome || '').toLowerCase().includes(t) || (dig.length >= 3 && c.telefone.includes(dig)))
    .sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
}
function faltasDoCliente(id) { return db.lista('agendamentos').filter(a => a.clienteId === id && a.situacao === 'faltou').length; }
function renderClientes() {
  const lista = buscarClientes(buscaCliente);
  return '<input class="busca" placeholder="🔎 Buscar por nome ou telefone" value="' + esc(buscaCliente) + '" oninput="buscaCliente=this.value;clearTimeout(window.__bc);window.__bc=setTimeout(()=>{render();const i=document.querySelector(\'.busca\');i.focus();i.setSelectionRange(i.value.length,i.value.length)},300)">' +
    (lista.length ? '<div class="grade-cards">' + lista.slice(0, 200).map(c => {
      const faltas = faltasDoCliente(c.id);
      return '<div class="cartao" style="cursor:pointer" onclick="abrirFichaCliente(\'' + c.id + '\')"><b>' + esc(c.nome || 'Sem nome') + '</b>' + (faltas >= 2 ? ' <span class="selo faltou">⚠️ ' + faltas + ' faltas</span>' : '') +
        '<div class="info">' + esc(fmtTelefone(c.telefone)) + (c.credito > 0 ? ' · crédito ' + fmtMoeda(c.credito) : '') + '</div></div>';
    }).join('') + '</div>' : '<div class="vazio">Nenhum cliente encontrado.</div>');
}
function htmlFichaCliente(id) {
  const c = db.pegar('clientes', id);
  const ags = db.lista('agendamentos').filter(a => a.clienteId === id).sort((a, b) => b.inicio.localeCompare(a.inicio));
  const faltas = ags.filter(a => a.situacao === 'faltou').length;
  const atendidos = ags.filter(a => a.situacao === 'concluido').length;
  return (faltas >= 2 ? '<div class="aviso erro">⚠️ Este cliente faltou ' + faltas + ' vezes.</div>' : '') +
    '<div class="linha-form"><label>Nome<input id="c-nome" value="' + esc(c.nome) + '"></label><label>Telefone<input id="c-tel" value="' + esc(fmtTelefone(c.telefone)) + '"></label></div>' +
    '<div class="linha-form"><label>Aniversário<input id="c-niver" type="date" value="' + esc(c.aniversario || '') + '"></label><label>Crédito (R$)<input id="c-cred" type="number" step="0.01" value="' + Number(c.credito || 0) + '"></label></div>' +
    '<label>Observações<textarea id="c-obs" placeholder="Ex.: alergia a tinta, prefere máquina 2">' + esc(c.obs || '') + '</textarea></label>' +
    '<p class="dica-txt">' + atendidos + ' atendimentos concluídos · ' + faltas + ' faltas</p>' +
    '<div class="acoes"><button class="btn" onclick="salvarFichaCliente(\'' + id + '\')">Salvar</button>' +
    '<a class="btn whats" href="' + esc(linkWhats(c.telefone, 'Olá, ' + (c.nome || '').split(' ')[0] + '!')) + '" target="_blank" rel="noopener">📲 WhatsApp</a></div>' +
    '<h4>Histórico</h4>' + (ags.length ? '<ul class="lista-simples">' + ags.slice(0, 50).map(a => '<li style="cursor:pointer" onclick="abrirAgendamento(\'' + a.id + '\')"><span>' + fmtDataHora(a.inicio) + ' · ' + esc(nomeServicos(a.servicos)) + '</span><span class="selo ' + a.situacao + '">' + NOMES_SITUACAO[a.situacao] + '</span></li>').join('') + '</ul>' : '<div class="dica-txt">Nenhum agendamento ainda.</div>');
}
function abrirFichaCliente(id) { abrirModal(htmlFichaCliente(id), { titulo: 'Cliente' }); }
function salvarFichaCliente(id) {
  const c = db.pegar('clientes', id);
  const tel = normalizarTelefone(document.getElementById('c-tel').value);
  const outro = clientePorTelefone(db, tel);
  if (outro && outro.id !== id) { toast('Já existe outro cliente com esse telefone'); return; }
  if (tel.length < 8) { toast('Telefone inválido'); return; }
  Object.assign(c, { nome: document.getElementById('c-nome').value.trim(), telefone: tel, aniversario: document.getElementById('c-niver').value,
    credito: Number(document.getElementById('c-cred').value || 0), obs: document.getElementById('c-obs').value });
  db.salvar('clientes', c); fecharModal(); toast('Cliente salvo'); render();
}

TELAS.fila = { titulo: 'Fila de espera', icone: '⏳', dica: 'Quem está esperando uma vaga', render: () => renderFila() };
TELAS.clientes = { titulo: 'Clientes', icone: '👥', dica: 'Cadastro e histórico dos clientes', render: () => renderClientes() };
