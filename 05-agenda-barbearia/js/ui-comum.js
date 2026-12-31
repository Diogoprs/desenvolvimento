/* ================== TELA DA EQUIPE: PEÇAS COMUNS ==================
   Menu, perfis (PIN), modais, avisos, mensagens sugeridas, backup e rodapé.
   Cada tela fica em TELAS[nome] = { titulo, icone, render(): string } e é preenchida
   pelos arquivos ui-*.js. Os botões chamam funções globais (onclick), como no sistema de água e gás. */

let db = null;
let telaAtual = 'hoje';
const PERFIL_KEY = chaveLocal('barb_perfil_atual');
let _perfilId = null;
try { _perfilId = sessionStorage.getItem(PERFIL_KEY); } catch (e) { _perfilId = null; }

const MENU = ['hoje', 'agenda', 'pedidos', 'fila', 'clientes', 'config'];
const TELAS = {};
MENU.forEach(t => { TELAS[t] = { titulo: t, icone: '•', render: () => '<div class="vazio">Em construção</div>' }; });
const TELAS_CABELEIREIRO = ['hoje', 'agenda', 'pedidos', 'fila', 'clientes'];

/* ---------- perfis ---------- */
function perfilAtual() {
  if (!db || !_perfilId) return null;
  const p = db.config().perfis[_perfilId];
  return p ? Object.assign({ id: _perfilId }, p) : null;
}
function entrar(id, pin) {
  const p = db.config().perfis[id];
  if (!p) return { ok: false, erro: 'Perfil não encontrado' };
  if (p.pin && String(p.pin) !== String(pin || '')) return { ok: false, erro: 'PIN errado' };
  _perfilId = id;
  try { sessionStorage.setItem(PERFIL_KEY, id); } catch (e) { /* sem sessionStorage */ }
  return { ok: true };
}
function sair() {
  _perfilId = null;
  try { sessionStorage.removeItem(PERFIL_KEY); } catch (e) { /* nada */ }
}
function quem() { const p = perfilAtual(); return p ? p.nome : ''; }
function souDono() { const p = perfilAtual(); return !!p && p.tipo === 'proprietario'; }
function meuCabId() { const p = perfilAtual(); return p ? p.cabId : null; }
function pode(tela) {
  const p = perfilAtual();
  if (!p) return false;
  if (p.tipo === 'proprietario') return true;
  if (tela === 'config') return false;
  if (p.telas && p.telas[tela] !== undefined) return !!p.telas[tela];
  return TELAS_CABELEIREIRO.includes(tela);
}
/** O que este perfil enxerga: o dono vê tudo; o cabeleireiro, o que é dele e os pedidos sem preferência. */
function vejoAgendamento(ag) {
  if (souDono()) return true;
  const meu = meuCabId();
  return ag.cabId === meu || (!ag.cabId && ag.semPreferencia) || (ag.proposta && ag.proposta.cabId === meu);
}

/* ---------- avisos e modais ---------- */
function toast(txt) {
  if (typeof document === 'undefined' || window.__MODO_TESTE) return;
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = txt; t.className = 'mostrar';
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.className = ''; }, 3500);
}
function abrirModal(html, { titulo = '' } = {}) {
  if (window.__MODO_TESTE) return;
  fecharModal();
  const m = document.createElement('div');
  m.id = 'modal'; m.className = 'modal-fundo';
  m.innerHTML = '<div class="modal" role="dialog"><div class="modal-topo"><h3>' + esc(titulo) + '</h3>' +
    '<button class="btn-x" onclick="fecharModal()" title="Fechar">✕</button></div><div class="modal-corpo">' + html + '</div></div>';
  m.addEventListener('click', e => { if (e.target === m) fecharModal(); });
  document.body.appendChild(m);
  const primeiro = m.querySelector('input,select,textarea'); if (primeiro) primeiro.focus();
}
function fecharModal() { const m = document.getElementById('modal'); if (m) m.remove(); }
function modalAberto() { return !!document.getElementById('modal'); }
function confirmar(txt) {
  return new Promise(ok => {
    window.__confirmar = v => { fecharModal(); ok(v); };
    abrirModal('<p>' + esc(txt) + '</p><div class="acoes"><button class="btn" onclick="__confirmar(true)">Sim</button>' +
      '<button class="btn sec" onclick="__confirmar(false)">Não</button></div>', { titulo: 'Confirmar' });
  });
}
function bipe() {
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)(); const o = ac.createOscillator();
    o.frequency.value = 880; o.connect(ac.destination); o.start(); setTimeout(() => { o.stop(); ac.close(); }, 250);
  } catch (e) { /* sem som */ }
}

/* ---------- WhatsApp e mensagens sugeridas ---------- */
function abrirWhats(url) { if (!window.__MODO_TESTE) window.open(url, '_blank'); }
function botaoWhats(ag, chave, rotulo = 'WhatsApp', lembrete = '') {
  const m = mensagemPara(db, ag, chave);
  return '<a class="btn whats" href="' + esc(m.url) + '" target="_blank" rel="noopener" title="Abre o WhatsApp com a mensagem pronta: ' + esc(m.texto.slice(0, 120)) + '"' +
    (lembrete ? ' onclick="marcarLembrete(db,\'' + ag.id + '\',\'' + lembrete + '\');setTimeout(render,300)"' : '') + '>📲 ' + esc(rotulo) + '</a>';
}
function cartaoSugestao(s) {
  const cli = s.clienteId ? db.pegar('clientes', s.clienteId) : null;
  if (s.tipo === 'status') {
    return '<div class="sug status" id="sug-' + s.id + '"><div class="sug-motivo">📣 ' + esc(s.motivo || 'Sugestão de post') + '</div>' +
      '<div class="sug-texto">Post no Status: <b>' + esc(NOMES_POST[s.chave] || s.chave) + '</b>' + (s.vars && s.vars.hora ? ' — ' + esc(s.vars.data + ' às ' + s.vars.hora) : '') + '</div>' +
      '<div class="acoes"><button class="btn ouro" onclick="postarSugestao(\'' + s.id + '\')" title="Gera a imagem e abre o compartilhar. No celular escolha WhatsApp → Meu status.">📣 Postar no Status</button>' +
      '<button class="btn sec" onclick="dispensarSugestao(\'' + s.id + '\')" title="Tira esta sugestão da lista">Dispensar</button></div></div>';
  }
  const m = mensagemDaSugestao(db, s);
  return '<div class="sug" id="sug-' + s.id + '"><div class="sug-motivo">📩 ' + esc(s.motivo || 'Mensagem sugerida') + (cli ? ' · <b>' + esc(cli.nome || fmtTelefone(cli.telefone)) + '</b>' : '') + '</div>' +
    '<div class="sug-texto">' + esc(m.texto).replace(/\n/g, '<br>') + '</div>' +
    '<div class="acoes"><a class="btn whats" href="' + esc(m.url) + '" target="_blank" rel="noopener" onclick="enviarSugestao(\'' + s.id + '\')" title="Abre o WhatsApp com este texto; é só tocar em enviar">📲 Enviar no WhatsApp</a>' +
    '<button class="btn sec" onclick="dispensarSugestao(\'' + s.id + '\')" title="Não enviar esta mensagem">Dispensar</button></div></div>';
}
function enviarSugestao(id) { marcarSugestao(db, id, 'enviada'); setTimeout(() => { const el = document.getElementById('sug-' + id); if (el) el.remove(); if (!modalAberto()) render(); }, 300); }
function dispensarSugestao(id) { marcarSugestao(db, id, 'dispensada'); const el = document.getElementById('sug-' + id); if (el) el.remove(); if (!modalAberto()) render(); }
async function postarSugestao(id) {
  const s = db.pegar('sugestoes', id); if (!s) return;
  await postar(s.chave, s.vars || {});
  marcarSugestao(db, id, 'enviada');
  const el = document.getElementById('sug-' + id); if (el) el.remove();
  if (!modalAberto()) render();
}
async function postar(tipo, vars) {
  toast('Gerando a imagem…');
  const blob = await gerarPost(db, tipo, vars);
  const r = await compartilharPost(blob, 'status-' + tipo + '.png');
  if (r === 'baixado') toast('Imagem baixada. Envie para o celular e poste no Status do WhatsApp.');
}

/** Mostra o resultado de uma ação: erro, ou as mensagens sugeridas desse momento. */
function aplicarAcao(res, { aoTerminar } = {}) {
  if (!res) return res;
  if (!res.ok) { toast(res.erro || 'Não foi possível'); return res; }
  const sug = (res.sugestoes || []).filter(Boolean);
  let html = '';
  if (res.encaixado) {
    const cli = db.pegar('clientes', res.encaixado.clienteId) || {};
    html += '<div class="aviso ok">🔁 A vaga das <b>' + res.encaixado.inicio.slice(11, 16) + '</b> passou para <b>' + esc(cli.nome || fmtTelefone(cli.telefone)) + '</b>, que estava na fila de espera. Avise com a mensagem abaixo.</div>';
  }
  if (sug.length) html += sug.map(cartaoSugestao).join('');
  if (html) abrirModal(html + '<p class="dica-txt">Se não enviar agora, a mensagem fica em <b>Hoje → Mensagens a enviar</b>.</p>', { titulo: 'Mensagem sugerida' });
  else fecharModal();
  if (aoTerminar) aoTerminar();
  render();
  return res;
}

/* ---------- backup ---------- */
function exportarBackup() {
  const blob = new Blob([db.exportar()], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = 'backup-agenda-' + agoraLocal().replace(/[T:]/g, '-') + '.json';
  document.body.appendChild(a); a.click(); a.remove();
}
function importarBackup(input) {
  const f = input.files && input.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = async () => {
    if (!(await confirmar('Isso troca TODOS os dados atuais pelos do arquivo. Continuar?'))) return;
    const res = db.importar(r.result);
    toast(res.ok ? 'Backup restaurado' : res.erro); render();
  };
  r.readAsText(f);
}

/* ---------- aparência ---------- */
function aplicarCores() {
  const c = db.config().estabelecimento.cores, s = document.documentElement.style;
  s.setProperty('--fundo', c.fundo); s.setProperty('--destaque', c.destaque);
  s.setProperty('--dourado', c.dourado); s.setProperty('--texto', c.texto);
}
function cabecalhoMarca() {
  const e = db.config().estabelecimento;
  return e.logo ? '<img class="logo" src="' + esc(e.logo) + '" alt="">' : '<div class="marca-nome">💈 ' + esc(e.nome) + '</div>';
}
function rodape() {
  return '<footer class="rodape">Sistema desenvolvido por <a href="' + DESENVOLVEDOR.pagina + '" target="_blank" rel="noopener">' + esc(DESENVOLVEDOR.nome) + '</a></footer>';
}

/* ---------- navegação ---------- */
function contadorMenu(t) {
  if (t === 'pedidos') { const n = db.lista('agendamentos').filter(a => a.situacao === 'solicitado' && vejoAgendamento(a)).length; return n ? '<span class="emblema">' + n + '</span>' : ''; }
  if (t === 'hoje') { const n = sugestoesPendentes(db).length; return n ? '<span class="emblema ouro">' + n + '</span>' : ''; }
  return '';
}
function irPara(t) {
  if (!pode(t)) { toast('Seu perfil não tem acesso a esta tela'); return; }
  telaAtual = t; document.body.classList.remove('menu-aberto'); render(); window.scrollTo(0, 0);
}
function render() {
  if (window.__MODO_TESTE || typeof document === 'undefined') return;
  const app = document.getElementById('app'); if (!app) return;
  const p = perfilAtual();
  if (!p) { app.innerHTML = telaEntrar(); return; }
  if (!pode(telaAtual)) telaAtual = 'hoje';
  aplicarCores();
  const menu = MENU.filter(pode).map(t => '<button class="item' + (t === telaAtual ? ' ativo' : '') + '" onclick="irPara(\'' + t + '\')" title="' + esc(TELAS[t].dica || TELAS[t].titulo) + '">' +
    '<span class="ic">' + TELAS[t].icone + '</span>' + esc(TELAS[t].titulo) + contadorMenu(t) + '</button>').join('');
  let corpo;
  try { corpo = TELAS[telaAtual].render(); }
  catch (e) { console.error(e); corpo = '<div class="aviso erro">Erro ao montar a tela: ' + esc(e.message) + '</div>'; }
  app.innerHTML =
    '<aside class="menu">' + cabecalhoMarca() + '<nav>' + menu + '</nav>' +
    '<div class="menu-pe">' + (!souDono() && p.cabId ? '<button class="item" onclick="abrirMeuExpediente()" title="Mudar seus dias, horários e a duração dos seus serviços">⏰ Meu expediente</button>' : '') +
    '<button class="item" onclick="abrirLinkCliente()" title="Abre a página onde o cliente marca o horário">🌐 Página do cliente</button>' +
    '<button class="item" onclick="sair();render()" title="Sair e trocar de perfil">🚪 Sair (' + esc(p.nome.split(' ')[0]) + ')</button></div></aside>' +
    '<div class="menu-veu" onclick="document.body.classList.remove(\'menu-aberto\')"></div>' +
    '<main><header class="topo"><button class="btn-menu" onclick="document.body.classList.toggle(\'menu-aberto\')" title="Menu">☰</button>' +
    '<h1>' + TELAS[telaAtual].icone + ' ' + esc(TELAS[telaAtual].titulo) + '</h1></header>' +
    '<div class="conteudo">' + corpo + '</div>' + rodape() + '</main>';
}
function abrirLinkCliente() { window.open(location.pathname + '?agendar', '_blank'); }

function telaEntrar() {
  const perfis = db.config().perfis;
  const botoes = Object.keys(perfis).map(id => '<button class="perfil" onclick="pedirPin(\'' + id + '\')" title="Entrar como ' + esc(perfis[id].nome) + '">' +
    '<span class="ic">' + (perfis[id].tipo === 'proprietario' ? '👑' : '✂️') + '</span><b>' + esc(perfis[id].nome) + '</b><small>' + (perfis[id].tipo === 'proprietario' ? 'Proprietário' : 'Cabeleireiro') + '</small></button>').join('');
  return '<div class="entrar">' + cabecalhoMarca() + '<h2>Quem está usando?</h2><div class="perfis">' + botoes + '</div>' +
    '<p class="dica-txt">Clientes marcam pela <a href="?agendar">página de agendamento</a>.</p>' + rodape() + '</div>';
}
function pedirPin(id) {
  const p = db.config().perfis[id];
  if (!p.pin) { entrar(id, ''); render(); return; }
  abrirModal('<label>PIN de ' + esc(p.nome) + '<input id="pin" type="password" inputmode="numeric" maxlength="8" onkeydown="if(event.key===\'Enter\')confirmarPin(\'' + id + '\')"></label>' +
    '<div class="acoes"><button class="btn" onclick="confirmarPin(\'' + id + '\')">Entrar</button></div>', { titulo: 'Digite o PIN' });
}
function confirmarPin(id) {
  const r = entrar(id, document.getElementById('pin').value);
  if (!r.ok) { toast(r.erro); return; }
  fecharModal(); render();
}

/* ---------- atualização automática (pedidos que chegam pela página do cliente) ---------- */
let _ultimosPedidos = null;
function verificarNovidades() {
  if (!perfilAtual()) return;
  const ids = db.lista('agendamentos').filter(a => a.situacao === 'solicitado' && vejoAgendamento(a)).map(a => a.id);
  const novos = _ultimosPedidos ? ids.filter(i => !_ultimosPedidos.includes(i)) : [];
  _ultimosPedidos = ids;
  if (novos.length) { bipe(); toast('🛒 ' + (novos.length > 1 ? novos.length + ' pedidos novos' : 'Pedido novo') + ' pela página do cliente!'); }
  const digitando = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
  if (!modalAberto() && !digitando) render();
}
function iniciarEquipe() {
  db = criarDb(); semear(db);
  // atalho pelo endereço: index.html#entrar=<perfil>&tela=<tela>&data=<AAAA-MM-DD> (só para perfil sem PIN)
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('entrar')) { const p = db.config().perfis[h.get('entrar')]; if (p && !p.pin) entrar(h.get('entrar'), ''); }
  if (h.get('tela') && TELAS[h.get('tela')]) telaAtual = h.get('tela');
  if (h.get('data')) agendaVisao.data = h.get('data');
  render();
  verificarNovidades();
  setInterval(verificarNovidades, 30000);
  window.addEventListener('storage', e => { if (e.key && e.key.startsWith('barb_')) verificarNovidades(); });
}
