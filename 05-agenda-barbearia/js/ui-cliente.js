/* ================== PÁGINA PÚBLICA DO CLIENTE (index.html?agendar) ==================
   Até existir banco de dados, funciona só no mesmo navegador da equipe (os dados ficam no localStorage). */
const CLIENTE_EU_KEY = chaveLocal('barb_cliente_eu');
let pc = null; // estado da página: passo atual e escolhas do cliente

function novoPedidoCliente() {
  let eu = {};
  try { eu = JSON.parse(localStorage.getItem(CLIENTE_EU_KEY) || '{}'); } catch (e) { eu = {}; }
  pc = { passo: 1, view: 'agendar', servicos: [], cabId: null, data: '', hora: '', periodo: 'manha', nome: eu.nome || '', telefone: eu.telefone || '',
    pagamento: '', comprovante: null, aceite: false, aviso: '', modoFila: false, enviando: false, agId: null };
}
function lembrarCliente() {
  try { localStorage.setItem(CLIENTE_EU_KEY, JSON.stringify({ nome: pc.nome, telefone: pc.telefone })); } catch (e) { /* sem espaço */ }
}

/* ---------- imagens (comprovante e logo) ---------- */
function reduzirImagem(file, maxLado = 1000, qualidade = 0.6, tipo = 'image/jpeg') {
  return new Promise((ok, erro) => {
    {
      const src = URL.createObjectURL(file);
      const img = new Image();
      img.onerror = () => { URL.revokeObjectURL(src); erro(new Error('Arquivo não é uma imagem')); };
      img.onload = () => {
        URL.revokeObjectURL(src);
        let lado = maxLado, q = qualidade, url = '';
        for (let tentativa = 0; tentativa < 6; tentativa++) {
          const esc = Math.min(1, lado / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * esc); c.height = Math.round(img.height * esc);
          const x = c.getContext('2d');
          if (tipo === 'image/jpeg') { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); }
          x.drawImage(img, 0, 0, c.width, c.height);
          url = c.toDataURL(tipo, q);
          if (tipo !== 'image/jpeg' || url.length * 0.75 <= 150 * 1024) break;
          if (q > 0.5) q = 0.5; else lado = Math.round(lado * 0.75);
        }
        ok(url);
      };
      img.src = src;
    }
  });
}

/* ---------- regras da página ---------- */
function servicosEscolhidos() { return _servicos(db, pc.servicos); }
function cabsQueFazem(servs) {
  return db.lista('cabeleireiros').filter(c => c.ativo !== false && servs.every(s => (c.servicos || []).includes(s.id)));
}
function formasLiberadas() {
  const f = db.config().regras.formasPagamento;
  return Object.keys(NOMES_PAGAMENTO).filter(k => f[k]);
}
function horariosCliente(agora = agoraLocal()) {
  const servs = servicosEscolhidos(), cfg = db.config(), ags = db.lista('agendamentos'), bls = db.lista('bloqueios');
  if (pc.cabId) {
    const cab = db.pegar('cabeleireiros', pc.cabId);
    return slotsLivres({ data: pc.data, cab, duracao: duracaoTotal(servs, cab), agendamentos: ags, bloqueios: bls, config: cfg, agora });
  }
  return slotsSemPreferencia({ data: pc.data, cabs: cabsQueFazem(servs), servicos: servs, agendamentos: ags, bloqueios: bls, config: cfg, agora }).map(o => o.hora);
}
function motivoDiaCliente(data, agora) {
  const cfg = db.config();
  const cabs = pc.cabId ? [db.pegar('cabeleireiros', pc.cabId)] : cabsQueFazem(servicosEscolhidos());
  const motivos = cabs.map(c => motivoDiaFechado(data, cfg, c, agora));
  if (motivos.some(m => m === null)) return null;
  return motivos[0] || 'Fechado';
}

/* ---------- navegação entre passos ---------- */
function irPasso(n) { pc.passo = n; pc.aviso = ''; renderCliente(); window.scrollTo && window.scrollTo(0, 0); }
function alternarServico(id) {
  const i = pc.servicos.indexOf(id);
  if (i >= 0) pc.servicos.splice(i, 1); else pc.servicos.push(id);
  pc.aviso = ''; renderCliente();
}
function escolherCabCliente(id) { pc.cabId = id || null; pc.data = ''; pc.hora = ''; irPasso(3); }
function escolherDiaCliente(data) {
  pc.data = data; pc.hora = '';
  const bloq = servicosEscolhidos().filter(s => categoriaBloqueada(data, s.categoria, db.config()));
  if (bloq.length) {
    pc.passo = 1;
    pc.aviso = 'No dia ' + fmtData(data) + ' não são feitas ' + [...new Set(bloq.map(s => s.categoria))].join(', ') + '. Tire esse serviço ou escolha outro dia.';
    renderCliente(); return;
  }
  irPasso(4);
}
function escolherHoraCliente(h) { pc.hora = h; pc.modoFila = false; irPasso(5); }
function irParaFila() { pc.modoFila = true; pc.hora = ''; irPasso(5); }

function enviarPedidoCliente(agora = agoraLocal()) {
  if (pc.enviando) return { ok: false, erro: 'Enviando…' };
  pc.enviando = true;
  let r;
  try {
    r = solicitar(db, { telefone: pc.telefone, nome: pc.nome, cabId: pc.cabId, servicos: pc.servicos, data: pc.data, hora: pc.hora,
      pagamento: pc.pagamento, comprovante: pc.pagamento !== 'ato' ? pc.comprovante : null, origem: 'site', agora }, pc.nome);
  } catch (e) {
    r = { ok: false, erro: 'Não foi possível enviar o pedido. Tente de novo.' };
  } finally {
    pc.enviando = false; // o botão nunca fica travado
  }
  if (!r.ok) {
    if (r.erro === 'Horário ocupado') { pc.passo = 4; pc.hora = ''; pc.aviso = 'Esse horário acabou de ser ocupado por outra pessoa. Escolha outro, por favor.'; }
    else pc.aviso = r.erro;
    renderCliente(); return r;
  }
  lembrarCliente();
  pc.agId = r.agendamento.id; pc.passo = 7; pc.aviso = '';
  renderCliente();
  return r;
}
function entrarFilaCliente() {
  const r = entrarFila(db, { telefone: pc.telefone, nome: pc.nome, data: pc.data, cabId: pc.cabId, periodo: pc.periodo, servicos: pc.servicos,
    pagamento: pc.pagamento || db.config().regras.pagamentoPadraoFila }, pc.nome);
  if (!r.ok) { pc.aviso = r.erro; renderCliente(); return r; }
  lembrarCliente(); pc.passo = 7; pc.agId = null; renderCliente();
  return r;
}
async function anexarComprovanteCliente(input, agId) {
  const f = input.files && input.files[0]; if (!f) return;
  try {
    const url = await reduzirImagem(f);
    if (agId) {
      const r = anexarComprovante(db, agId, { comprovante: url }, pc.nome);
      toast(r.ok ? 'Comprovante enviado ✅' : r.erro);
    } else pc.comprovante = url;
    renderCliente();
  } catch (e) { toast(e.message); }
}

/* ---------- desenho dos passos ---------- */
function htmlPassoServicos() {
  const porCat = {};
  db.lista('servicos').filter(s => s.ativo !== false && cabsQueFazem([s]).length).sort((a, b) => (a.ordem || 0) - (b.ordem || 0))
    .forEach(s => (porCat[s.categoria] = porCat[s.categoria] || []).push(s));
  const total = valorTotal(servicosEscolhidos());
  return '<h2>Escolha o serviço</h2>' + Object.keys(porCat).map(cat => '<h3 style="color:var(--dourado)">' + esc(cat) + '</h3>' +
    porCat[cat].map(s => '<button class="opcao' + (pc.servicos.includes(s.id) ? ' sel' : '') + '" onclick="alternarServico(\'' + s.id + '\')"><span>' + (pc.servicos.includes(s.id) ? '✅ ' : '') + esc(s.nome) +
      '<small>' + s.duracao + ' min</small></span><span class="preco">' + fmtMoeda(s.preco) + '</span></button>').join('')).join('') +
    '<div class="barra-baixo"><button class="btn" ' + (pc.servicos.length ? '' : 'disabled') + ' onclick="irPasso(2)">Continuar' + (total ? ' · ' + fmtMoeda(total) : '') + '</button></div>';
}
function htmlPassoCabeleireiro() {
  const cabs = cabsQueFazem(servicosEscolhidos());
  return '<h2>Com quem?</h2>' + cabs.map(c => '<button class="opcao" onclick="escolherCabCliente(\'' + c.id + '\')"><span>💈 ' + esc(c.nome) + '</span></button>').join('') +
    (cabs.length > 1 ? '<button class="opcao" onclick="escolherCabCliente(\'\')"><span>🎲 Sem preferência<small>O primeiro que estiver livre</small></span></button>' : '') +
    (cabs.length ? '' : '<div class="vazio">Nenhum cabeleireiro faz todos esses serviços juntos. Volte e escolha menos serviços.</div>') +
    '<div class="barra-baixo"><button class="btn sec" onclick="irPasso(1)">Voltar</button></div>';
}
function htmlPassoDia(agora = agoraLocal()) {
  const cfg = db.config(), hoje = agora.slice(0, 10);
  const limite = cfg.regras.agendaAte || somarDias(hoje, cfg.regras.diasFrente);
  let dias = '';
  for (let d = hoje; d <= limite; d = somarDias(d, 1)) {
    const motivo = motivoDiaCliente(d, agora);
    const restr = categoriasBloqueadas(d, cfg);
    dias += '<button class="dia' + (pc.data === d ? ' sel' : '') + '"' + (motivo ? ' disabled title="' + esc(motivo) + '"' : ' onclick="escolherDiaCliente(\'' + d + '\')"') + '>' +
      '<small>' + fmtDiaSemana(d).slice(0, 3) + '</small><b>' + d.slice(8) + '</b><small>' + esc(motivo || (restr.length ? 'sem ' + restr.join(', ').toLowerCase() : d.slice(5, 7) + '/' + d.slice(0, 4))) + '</small></button>';
  }
  return '<h2>Qual dia?</h2><div class="dias">' + dias + '</div><div class="barra-baixo"><button class="btn sec" onclick="irPasso(2)">Voltar</button></div>';
}
function htmlPassoHora() {
  const horas = horariosCliente();
  return '<h2>Horário — ' + fmtDiaSemana(pc.data) + ', ' + fmtData(pc.data) + '</h2>' +
    (horas.length ? '<div class="horas">' + horas.map(h => '<button class="hora-btn" onclick="escolherHoraCliente(\'' + h + '\')">' + h + '</button>').join('') + '</div>'
      : '<div class="vazio">Não sobrou horário neste dia 😕</div>') +
    '<div class="cartao" style="margin-top:16px"><b>Não achou um bom horário?</b><p class="dica-txt">Entre na fila de espera: se alguém desistir, a vaga é sua e avisamos no WhatsApp.</p>' +
    '<label>Período que você prefere<select onchange="pc.periodo=this.value">' + [['manha', 'Manhã'], ['tarde', 'Tarde'], ['noite', 'Noite']].map(([v, n]) => '<option value="' + v + '"' + (pc.periodo === v ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></label>' +
    '<div class="acoes"><button class="btn ouro" onclick="irParaFila()">⏳ Entrar na fila de espera</button></div></div>' +
    '<div class="barra-baixo"><button class="btn sec" onclick="irPasso(3)">Voltar</button></div>';
}
function htmlPassoDados() {
  return '<h2>Seus dados</h2><label>Nome<input id="cl-nome" value="' + esc(pc.nome) + '" autocomplete="name" oninput="pc.nome=this.value"></label>' +
    '<label>WhatsApp com DDD<input id="cl-tel" inputmode="tel" autocomplete="tel" placeholder="(11) 90000-0000" value="' + esc(pc.telefone) + '" oninput="pc.telefone=this.value"></label>' +
    '<p class="dica-txt">Usamos seu WhatsApp só para confirmar o horário.</p>' +
    '<div class="barra-baixo"><button class="btn sec" onclick="irPasso(4)">Voltar</button><button class="btn" onclick="if(!pc.nome.trim()||!telefoneValido(pc.telefone)){toast(\'Preencha o nome e o WhatsApp com DDD\')}else irPasso(6)">Continuar</button></div>';
}
function htmlPassoPagamento() {
  const cfg = db.config(), servs = servicosEscolhidos(), total = valorTotal(servs), r = cfg.regras;
  const formas = formasLiberadas();
  if (!pc.pagamento || !formas.includes(pc.pagamento)) pc.pagamento = formas[0] || 'ato';
  const cabNome = pc.cabId ? db.pegar('cabeleireiros', pc.cabId).nome : 'Sem preferência';
  const sinal = calcularSinal(servs, pc.pagamento, cfg);
  const resumo = '<table class="resumo"><tr><td>Serviço</td><td><b>' + esc(servs.map(s => s.nome).join(' + ')) + '</b></td></tr>' +
    '<tr><td>Com</td><td>' + esc(cabNome) + '</td></tr><tr><td>Quando</td><td>' + fmtDiaSemana(pc.data) + ', ' + fmtData(pc.data) + (pc.modoFila ? ' · fila de espera (' + fmtPeriodo(pc.periodo) + ')' : ' às <b>' + pc.hora + '</b>') + '</td></tr>' +
    '<tr><td>Total</td><td class="preco">' + fmtMoeda(total) + '</td></tr><tr><td>Nome</td><td>' + esc(pc.nome) + ' · ' + esc(fmtTelefone(pc.telefone)) + '</td></tr></table>';
  const opcoes = formas.map(k => { const v = calcularSinal(servs, k, cfg);
    return '<button class="opcao' + (pc.pagamento === k ? ' sel' : '') + '" onclick="pc.pagamento=\'' + k + '\';renderCliente()"><span>' + (pc.pagamento === k ? '🔘 ' : '⚪ ') + NOMES_PAGAMENTO[k] +
      '<small>' + (k === 'ato' ? 'Paga no dia. Confirme a presença até ' + r.prazoConfirmacaoMin + ' min antes.' : 'PIX antes, com comprovante') + '</small></span>' + (k !== 'ato' ? '<span class="preco">' + fmtMoeda(v) + '</span>' : '') + '</button>'; }).join('');
  const pix = pc.pagamento !== 'ato' && !pc.modoFila ? '<div class="cartao"><b>PIX de ' + fmtMoeda(sinal) + '</b><p>Chave: <b>' + esc(cfg.estabelecimento.pix || 'pergunte no WhatsApp') + '</b> ' +
    (cfg.estabelecimento.pix ? '<button class="btn sec peq" onclick="navigator.clipboard.writeText(\'' + esc(cfg.estabelecimento.pix).replace(/'/g, '') + '\');toast(\'Chave copiada\')">📋 Copiar</button>' : '') + '</p>' +
    '<label>Anexar comprovante (pode mandar depois pelo WhatsApp)<input type="file" accept="image/*" onchange="anexarComprovanteCliente(this)"></label>' +
    (pc.comprovante ? '<img class="comprovante-mini" src="' + pc.comprovante + '"><div class="dica-txt">✅ Comprovante anexado</div>' : '') + '</div>' : '';
  const regras = '<div class="regras">📌 <b>Regras</b><br>' + (pc.pagamento === 'ato' ? '• Confirme sua presença até ' + r.prazoConfirmacaoMin + ' minutos antes do horário.<br>' : '• O valor antecipado garante o seu horário.<br>') +
    '• Em caso de falta ou desistência com menos de ' + r.horasDesistencia + 'h antes, o valor pago não é devolvido.</div>' +
    '<label class="chk"><input type="checkbox"' + (pc.aceite ? ' checked' : '') + ' onchange="pc.aceite=this.checked;renderCliente()"> Li e concordo com as regras</label>';
  const botao = pc.modoFila ? '<button class="btn ouro" ' + (pc.aceite ? '' : 'disabled') + ' onclick="this.disabled=true;entrarFilaCliente()">⏳ Entrar na fila</button>'
    : '<button class="btn" ' + (pc.aceite ? '' : 'disabled') + ' onclick="this.disabled=true;enviarPedidoCliente()">✅ Enviar pedido</button>';
  return '<h2>' + (pc.modoFila ? 'Fila de espera' : 'Confirme o pedido') + '</h2>' + resumo + '<h3>Como prefere pagar' + (pc.modoFila ? ' quando a vaga sair' : '') + '?</h3>' + opcoes + pix + regras +
    '<div class="barra-baixo"><button class="btn sec" onclick="irPasso(5)">Voltar</button>' + botao + '</div>';
}
function htmlPassoPronto() {
  if (!pc.agId) return '<div class="aviso ok" style="text-align:center"><h2>⏳ Você está na fila!</h2><p>Se abrir uma vaga em ' + fmtData(pc.data) + ' (' + fmtPeriodo(pc.periodo) + '), avisamos no seu WhatsApp.</p></div>' +
    '<div class="acoes"><button class="btn sec" onclick="novoPedidoCliente();renderCliente()">Fazer outro pedido</button><button class="btn sec" onclick="pc.view=\'meus\';renderCliente()">Meus horários</button></div>';
  const ag = db.pegar('agendamentos', pc.agId);
  const m = mensagemParaBarbearia(db, ag);
  return '<div class="aviso ok" style="text-align:center"><h2>✅ Pedido enviado!</h2><p>Aguarde a confirmação da barbearia no seu WhatsApp.</p></div>' +
    (db.config().estabelecimento.whats ? '<a class="btn whats" style="width:100%;margin:10px 0" href="' + esc(m.url) + '" target="_blank" rel="noopener">📲 Avisar a barbearia no WhatsApp</a>' : '') +
    '<div class="acoes"><button class="btn sec" onclick="pc.view=\'meus\';renderCliente()">Meus horários</button><button class="btn sec" onclick="novoPedidoCliente();renderCliente()">Fazer outro pedido</button></div>';
}

/* ---------- meus horários ---------- */
const SITUACAO_CLIENTE = { solicitado: '⏳ Aguardando a barbearia aceitar', aguardando_sinal: '💰 Aceito — falta o pagamento antecipado', confirmado: '✅ Confirmado',
  proposta: '🕑 A barbearia propôs outro horário (veja no WhatsApp)', concluido: '✔ Atendido', faltou: 'Faltou', cancelado: 'Cancelado', recusado: 'Não foi possível atender' };
function htmlMeusHorarios(agora = agoraLocal()) {
  const cli = clientePorTelefone(db, pc.telefone);
  let h = '<h2>Meus horários</h2><label>Seu WhatsApp<input inputmode="tel" value="' + esc(pc.telefone) + '" onchange="pc.telefone=this.value;renderCliente()"></label>';
  if (!cli) return h + '<div class="vazio">Nenhum horário encontrado para este telefone.</div>' + '<div class="acoes"><button class="btn" onclick="pc.view=\'agendar\';renderCliente()">Agendar</button></div>';
  const ags = db.lista('agendamentos').filter(a => a.clienteId === cli.id && (ATIVAS.includes(a.situacao) || a.inicio >= somarDias(agora.slice(0, 10), -30) + 'T00:00'))
    .sort((a, b) => b.inicio.localeCompare(a.inicio));
  h += ags.map(a => '<div class="cartao ag ' + a.situacao + '"><div class="linha1"><span class="hora">' + fmtDiaSemana(a.inicio.slice(0, 10)) + ', ' + fmtDataHora(a.inicio) + '</span></div>' +
    '<div>' + esc(nomeServicos(a.servicos)) + ' · ' + esc(nomeCab(a.cabId || a.cabReserva)) + '</div><div class="info">' + SITUACAO_CLIENTE[a.situacao] + '</div>' +
    (ATIVAS.includes(a.situacao) && a.inicio > agora ? '<div class="acoes">' +
      (a.pagamento !== 'ato' && a.sinal.pago < a.sinal.exigido ? '<label class="btn ouro peq" style="margin:0">📎 Enviar comprovante<input type="file" accept="image/*" style="display:none" onchange="anexarComprovanteCliente(this,\'' + a.id + '\')"></label>' : '') +
      '<button class="btn perigo peq" onclick="abrirModal(htmlConfirmarCancelamento(\'' + a.id + '\'),{titulo:\'Desmarcar\'})">Desmarcar</button></div>' : '') + '</div>').join('') || '<div class="vazio">Nenhum horário.</div>';
  const fila = db.lista('fila').filter(f => f.clienteId === cli.id && f.situacao === 'aguardando');
  if (fila.length) h += '<h3>Na fila de espera</h3>' + fila.map(f => '<div class="cartao">' + fmtData(f.data) + ' · ' + esc(fmtPeriodo(f.periodo)) + ' · ' + esc(nomeServicos(f.servicos)) + '</div>').join('');
  return h + '<div class="acoes"><button class="btn" onclick="novoPedidoCliente();renderCliente()">Agendar outro</button></div>';
}
function htmlConfirmarCancelamento(id, agora = agoraLocal()) {
  const ag = db.pegar('agendamentos', id), cfg = db.config();
  const av = avaliarDesistencia(ag, agora, cfg);
  return '<p>Desmarcar o horário de <b>' + fmtDataHora(ag.inicio) + '</b>?</p>' +
    (av.perdeSinal ? '<div class="aviso erro">Faltam menos de ' + cfg.regras.horasDesistencia + 'h para o horário: pela regra, o valor pago (' + fmtMoeda(ag.sinal.pago) + ') não é devolvido.</div>'
      : ag.sinal.pago > 0 ? '<div class="aviso">O valor pago será devolvido ou fica como crédito. Combine com a barbearia no WhatsApp.</div>' : '') +
    '<div class="acoes"><button class="btn perigo" onclick="confirmarCancelamentoCliente(\'' + id + '\')">Sim, desmarcar</button><button class="btn sec" onclick="fecharModal()">Não</button></div>';
}
function confirmarCancelamentoCliente(id) {
  const ag = db.pegar('agendamentos', id);
  const av = avaliarDesistencia(ag, agoraLocal(), db.config());
  const r = cancelar(db, id, { por: 'cliente', destinoSinal: av.perdeSinal ? 'reter' : 'devolver' }, pc.nome || 'cliente');
  fecharModal(); toast(r.ok ? 'Horário desmarcado' : r.erro); renderCliente();
}

/* ---------- montagem ---------- */
function renderCliente() {
  if (window.__MODO_TESTE || typeof document === 'undefined') return;
  const app = document.getElementById('app'); if (!app) return;
  aplicarCores();
  const e = db.config().estabelecimento;
  const topo = '<div class="cli-topo">' + cabecalhoMarca() + (e.slogan ? '<div class="dica-txt">' + esc(e.slogan) + '</div>' : '') +
    '<div class="acoes" style="justify-content:center"><button class="aba' + (pc.view === 'agendar' ? ' ativa' : '') + '" onclick="pc.view=\'agendar\';renderCliente()">✂️ Agendar</button>' +
    '<button class="aba' + (pc.view === 'meus' ? ' ativa' : '') + '" onclick="pc.view=\'meus\';renderCliente()">📋 Meus horários</button></div></div>';
  let corpo;
  if (pc.view === 'meus') corpo = htmlMeusHorarios();
  else {
    const passos = '<div class="passos">' + [1, 2, 3, 4, 5, 6].map(n => '<span class="' + (n <= pc.passo ? 'feito' : '') + '"></span>').join('') + '</div>';
    const html = { 1: htmlPassoServicos, 2: htmlPassoCabeleireiro, 3: htmlPassoDia, 4: htmlPassoHora, 5: htmlPassoDados, 6: htmlPassoPagamento, 7: htmlPassoPronto }[pc.passo]();
    corpo = (pc.passo < 7 ? passos : '') + (pc.aviso ? '<div class="aviso erro">' + esc(pc.aviso) + '</div>' : '') + html;
  }
  app.innerHTML = '<div class="cli">' + topo + corpo + rodape() + '</div>';
}
function iniciarPaginaCliente() {
  db = criarDb(); semear(db);
  document.title = db.config().estabelecimento.nome + ' — Agende seu horário';
  novoPedidoCliente();
  renderCliente();
  window.addEventListener('storage', e => { if (e.key && e.key.startsWith('barb_') && pc.view === 'meus' && !modalAberto()) renderCliente(); });
}
