/* ================== TELA AGENDA ================== */
const agendaVisao = { modo: 'dia', data: hojeStr(), cabId: '' };
const ALTURA_SLOT = 30; // px por 15 minutos

function cabsVisiveis() {
  const todos = db.lista('cabeleireiros').filter(c => c.ativo !== false);
  return souDono() ? todos : todos.filter(c => c.id === meuCabId());
}

function renderAgenda(agora = agoraLocal()) {
  const cabs = cabsVisiveis();
  if (!cabs.length) return '<div class="vazio">Nenhum cabeleireiro cadastrado. Cadastre em Configurações.</div>';
  if (agendaVisao.cabId && !cabs.some(c => c.id === agendaVisao.cabId)) agendaVisao.cabId = '';
  const d = agendaVisao.data;
  let h = '<div class="agenda-nav">' +
    '<button class="btn sec peq" onclick="moverAgenda(-1)" title="Dia anterior">◀</button>' +
    '<button class="btn sec peq" onclick="agendaVisao.data=hojeStr();render()" title="Voltar para hoje">Hoje</button>' +
    '<button class="btn sec peq" onclick="moverAgenda(1)" title="Próximo dia">▶</button>' +
    '<input type="date" value="' + d + '" onchange="agendaVisao.data=this.value;render()" title="Escolher a data">' +
    '<b>' + fmtDiaSemana(d) + ', ' + fmtData(d) + '</b>' +
    '<span style="flex:1"></span>' +
    '<button class="btn ' + (agendaVisao.modo === 'dia' ? '' : 'sec') + ' peq" onclick="agendaVisao.modo=\'dia\';render()" title="Ver o dia de todos">Dia</button>' +
    '<button class="btn ' + (agendaVisao.modo === 'semana' ? '' : 'sec') + ' peq" onclick="agendaVisao.modo=\'semana\';render()" title="Ver a semana de um cabeleireiro">Semana</button></div>';
  if (cabs.length > 1) {
    h += '<div class="abas">' + (agendaVisao.modo === 'dia' ? '<button class="aba' + (!agendaVisao.cabId ? ' ativa' : '') + '" onclick="agendaVisao.cabId=\'\';render()">Todos</button>' : '') +
      cabs.map(c => '<button class="aba' + (agendaVisao.cabId === c.id || (agendaVisao.modo === 'semana' && !agendaVisao.cabId && c === cabs[0]) ? ' ativa' : '') + '" onclick="agendaVisao.cabId=\'' + c.id + '\';render()">' + esc(c.nome) + '</button>').join('') + '</div>';
  }
  const cfg = db.config();
  const restr = categoriasBloqueadas(d, cfg);
  if (restr.length) h += '<div class="aviso">⚠️ Neste dia não são feitas: <b>' + esc(restr.join(', ')) + '</b></div>';
  if (agendaVisao.modo === 'semana') {
    const cab = cabs.find(c => c.id === agendaVisao.cabId) || cabs[0];
    return h + renderSemana(cab, agora);
  }
  const mostrar = agendaVisao.cabId ? cabs.filter(c => c.id === agendaVisao.cabId) : cabs;
  const colunas = Math.min(mostrar.length, 4);
  return h + '<div class="grade-dia" style="grid-template-columns:repeat(' + colunas + ',minmax(240px,1fr))">' + mostrar.map(c => colunaDia(c, d, agora)).join('') + '</div>' +
    '<p class="dica-txt">Toque num horário livre para marcar um cliente ou bloquear. Toque num agendamento para ver as opções.</p>';
}
function moverAgenda(n) { agendaVisao.data = somarDias(agendaVisao.data, agendaVisao.modo === 'semana' ? 7 * n : n); render(); }

function colunaDia(cab, data, agora) {
  const cfg = db.config();
  const motivo = motivoDiaFechado(data, cfg, cab, data + 'T00:00');
  const titulo = '<h3>' + esc(cab.nome) + '</h3>';
  if (motivo) return '<div class="coluna">' + titulo + '<div class="fechado-msg">🚫 ' + esc(motivo) + '</div></div>';
  const ex = cab.expediente[diaSemana(data)];
  const ini = paraMin(ex.ini), fim = paraMin(ex.fim);
  let slots = '';
  for (let m = ini; m < fim; m += 15) {
    const almoco = ex.almocoIni && m >= paraMin(ex.almocoIni) && m < paraMin(ex.almocoFim);
    const inicio = data + 'T' + deMin(m);
    slots += '<div class="slot' + (m % 60 === 0 ? ' cheia' : '') + (almoco ? ' almoco' : '') + '"' +
      (almoco ? ' title="Almoço"' : ' onclick="abrirMarcar(\'' + cab.id + '\',\'' + inicio + '\')" title="Marcar ou bloquear às ' + deMin(m) + '"') +
      '><span class="h">' + deMin(m) + '</span>' + (almoco && m === paraMin(ex.almocoIni) ? 'almoço' : '') + '</div>';
  }
  const pos = (i, f) => {
    const a = Math.max(paraMin(i.slice(11, 16)), ini), b = Math.min(paraMin(f.slice(11, 16)), fim);
    const linhas = Math.max(1, Math.ceil((b - a) / 15));
    return { top: (a - ini) / 15 * ALTURA_SLOT, linhas };
  };
  let blocos = '';
  for (const ag of db.lista('agendamentos')) {
    const o = ocupacao(ag);
    if (!o || o.cabId !== cab.id || o.inicio.slice(0, 10) !== data) continue;
    const cli = db.pegar('clientes', ag.clienteId) || {};
    const p = pos(o.inicio, o.fim);
    blocos += '<div class="bloco ' + ag.situacao + '" data-linhas="' + p.linhas + '" style="top:' + p.top + 'px;height:' + (p.linhas * ALTURA_SLOT - 2) + 'px" onclick="abrirAgendamento(\'' + ag.id + '\')" title="' + esc(NOMES_SITUACAO[ag.situacao]) + '">' +
      '<b>' + o.inicio.slice(11, 16) + ' ' + esc(cli.nome || '') + '</b><br>' + esc(nomeServicos(ag.servicos)) + '</div>';
  }
  for (const b of db.lista('bloqueios')) {
    if (b.cabId !== cab.id || b.inicio.slice(0, 10) !== data) continue;
    const p = pos(b.inicio, b.fim);
    blocos += '<div class="bloco bloqueio" data-linhas="' + p.linhas + '" style="top:' + p.top + 'px;height:' + (p.linhas * ALTURA_SLOT - 2) + 'px" onclick="abrirBloqueio(\'' + b.id + '\')" title="Horário bloqueado">🔒 ' + esc(b.motivo || 'Bloqueado') + '</div>';
  }
  return '<div class="coluna">' + titulo + '<div class="linhas">' + slots + blocos + '</div></div>';
}

function renderSemana(cab, agora) {
  const cfg = db.config();
  // começa na segunda-feira da semana da data escolhida
  const d0 = somarDias(agendaVisao.data, -((diaSemana(agendaVisao.data) + 6) % 7));
  let h = '<div class="semana">';
  for (let i = 0; i < 7; i++) {
    const data = somarDias(d0, i);
    const motivo = motivoDiaFechado(data, cfg, cab, data + 'T00:00');
    const ags = db.lista('agendamentos').filter(a => { const o = ocupacao(a); return o && o.cabId === cab.id && o.inicio.slice(0, 10) === data; })
      .sort((a, b) => ocupacao(a).inicio.localeCompare(ocupacao(b).inicio));
    h += '<div class="cartao dia-sem"><h3><a href="#" onclick="agendaVisao.modo=\'dia\';agendaVisao.data=\'' + data + '\';agendaVisao.cabId=\'' + cab.id + '\';render();return false">' + fmtDiaSemana(data) + ', ' + fmtData(data) + '</a></h3>' +
      (motivo ? '<div class="dica-txt">🚫 ' + esc(motivo) + '</div>' :
        ags.length ? '<ul class="lista-simples">' + ags.map(a => {
          const cli = db.pegar('clientes', a.clienteId) || {};
          return '<li onclick="abrirAgendamento(\'' + a.id + '\')" style="cursor:pointer"><span><b>' + ocupacao(a).inicio.slice(11, 16) + '</b> ' + esc(cli.nome || '') + ' · ' + esc(nomeServicos(a.servicos)) + '</span><span class="selo ' + a.situacao + '">' + NOMES_SITUACAO[a.situacao] + '</span></li>';
        }).join('') + '</ul>' : '<div class="dica-txt">Nenhum agendamento.</div>') + '</div>';
  }
  return h + '</div>';
}

/* ---------- marcar direto / bloquear ---------- */
function htmlMarcar(cabId, inicio) {
  const cab = db.pegar('cabeleireiros', cabId);
  const data = inicio.slice(0, 10), cfg = db.config();
  const servs = db.lista('servicos').filter(s => s.ativo !== false && (cab.servicos || []).includes(s.id) && !categoriaBloqueada(data, s.categoria, cfg))
    .sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
  const porCat = {};
  servs.forEach(s => (porCat[s.categoria] = porCat[s.categoria] || []).push(s));
  const formas = Object.keys(NOMES_PAGAMENTO);
  return '<p><b>' + esc(cab.nome) + '</b> · ' + fmtDiaSemana(data) + ', ' + fmtData(data) + ' às <b>' + inicio.slice(11, 16) + '</b></p>' +
    '<div class="linha-form"><label>Telefone (WhatsApp)<input id="m-tel" inputmode="tel" placeholder="(11) 90000-0000" oninput="acharClienteMarcar()"></label>' +
    '<label>Nome<input id="m-nome"></label></div><div id="m-cli" class="dica-txt"></div>' +
    '<label>Serviços</label>' + Object.keys(porCat).map(cat => '<div class="dica-txt" style="margin-top:8px">' + esc(cat) + '</div>' +
      porCat[cat].map(s => '<label class="chk"><input type="checkbox" class="m-serv" value="' + s.id + '"> ' + esc(s.nome) + ' — ' + fmtMoeda(s.preco) + ' · ' + duracaoServico(s, cab) + ' min</label>').join('')).join('') +
    '<label>Pagamento<select id="m-pag">' + ['ato'].concat(formas.filter(f => f !== 'ato')).map(f => '<option value="' + f + '">' + NOMES_PAGAMENTO[f] + '</option>').join('') + '</select></label>' +
    '<div class="acoes"><button class="btn" onclick="confirmarMarcar(\'' + cabId + '\',\'' + inicio + '\')">✅ Marcar</button>' +
    '<button class="btn sec" onclick="abrirBloquear(\'' + cabId + '\',\'' + inicio + '\')" title="Bloquear este horário (folga, compromisso)">🔒 Bloquear horário</button></div>';
}
function abrirMarcar(cabId, inicio) { abrirModal(htmlMarcar(cabId, inicio), { titulo: 'Marcar horário' }); }
function acharClienteMarcar() {
  const c = clientePorTelefone(db, document.getElementById('m-tel').value);
  const el = document.getElementById('m-cli');
  if (c) { el.textContent = 'Cliente encontrado: ' + (c.nome || 'sem nome') + (c.credito > 0 ? ' · crédito ' + fmtMoeda(c.credito) : ''); if (!document.getElementById('m-nome').value) document.getElementById('m-nome').value = c.nome || ''; }
  else el.textContent = '';
}
function confirmarMarcar(cabId, inicio) {
  const servicos = [...document.querySelectorAll('.m-serv:checked')].map(i => i.value);
  aplicarAcao(agendarDireto(db, {
    telefone: document.getElementById('m-tel').value, nome: document.getElementById('m-nome').value,
    cabId, servicos, data: inicio.slice(0, 10), hora: inicio.slice(11, 16), pagamento: document.getElementById('m-pag').value
  }, quem()));
}
function abrirBloquear(cabId, inicio) {
  const cab = db.pegar('cabeleireiros', cabId), ex = cab.expediente[diaSemana(inicio.slice(0, 10))];
  abrirModal('<p>Bloquear a agenda de <b>' + esc(cab.nome) + '</b> em ' + fmtData(inicio.slice(0, 10)) + '</p>' +
    '<div class="linha-form"><label>Das<input id="b-ini" type="time" step="900" value="' + inicio.slice(11, 16) + '"></label>' +
    '<label>Até<input id="b-fim" type="time" step="900" value="' + (ex ? ex.fim : deMin(paraMin(inicio.slice(11, 16)) + 60)) + '"></label></div>' +
    '<label>Motivo<input id="b-mot" placeholder="Ex.: médico, folga"></label>' +
    '<div class="acoes"><button class="btn" onclick="confirmarBloqueio(\'' + cabId + '\',\'' + inicio.slice(0, 10) + '\')">🔒 Bloquear</button></div>', { titulo: 'Bloquear horário' });
}
function confirmarBloqueio(cabId, data) {
  const ini = data + 'T' + document.getElementById('b-ini').value, fim = data + 'T' + document.getElementById('b-fim').value;
  if (fim <= ini) { toast('O fim precisa ser depois do início'); return; }
  if (conflita({ cabId, inicio: ini, fim }, db.lista('agendamentos'), [])) { toast('Já existe agendamento nesse intervalo. Remarque ou cancele antes.'); return; }
  db.salvar('bloqueios', { cabId, inicio: ini, fim, motivo: document.getElementById('b-mot').value });
  fecharModal(); render();
}
function abrirBloqueio(id) {
  const b = db.pegar('bloqueios', id);
  abrirModal('<p>🔒 ' + esc(b.motivo || 'Bloqueado') + '<br>' + fmtData(b.inicio.slice(0, 10)) + ', ' + b.inicio.slice(11, 16) + ' – ' + b.fim.slice(11, 16) + '</p>' +
    '<div class="acoes"><button class="btn perigo" onclick="db.remover(\'bloqueios\',\'' + id + '\');fecharModal();render()">Desbloquear</button></div>', { titulo: 'Horário bloqueado' });
}

/* ---------- abrir um agendamento ---------- */
function acoesPorSituacao(ag) {
  switch (ag.situacao) {
    case 'solicitado': return (!ag.cabId ? ['pegar'] : []).concat(['aceitar', 'outro', 'recusar']);
    case 'aguardando_sinal': return ['sinal', 'credito', 'remarcar', 'cancelar', botaoWhats(ag, 'lembrete_sinal', 'Lembrar do sinal')];
    case 'confirmado': return ['concluir', 'falta', 'remarcar', 'cancelar', 'whats'].concat(ag.pagamento === 'ato' && ag.presenca === 'pendente' ? ['confirmou'] : []);
    case 'proposta': return ['aceitouProposta', 'recusar'];
    default: return ['whats'];
  }
}
function abrirAgendamento(id) {
  const ag = db.pegar('agendamentos', id);
  const acoes = acoesPorSituacao(ag).concat(ag.doFila && ag.doFila.resposta === 'pendente' ? ['filaOk', 'naoQuis'] : []);
  const hist = (ag.historico || []).slice().reverse().map(x => '<li><span>' + esc(x.acao) + (x.obs ? ' — ' + esc(x.obs) : '') + '</span><small class="dica-txt">' + esc(x.quem) + ' · ' + new Date(x.quando).toLocaleString('pt-BR') + '</small></li>').join('');
  abrirModal(cardAgendamento(ag, { acoes }) + '<details><summary>Histórico</summary><div class="corpo"><ul class="lista-simples">' + hist + '</ul></div></details>', { titulo: 'Agendamento' });
}

TELAS.agenda = { titulo: 'Agenda', icone: '📅', dica: 'Agenda do dia e da semana', render: () => renderAgenda() };
