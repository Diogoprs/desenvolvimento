/* ================== CONFIGURAÇÕES (só o proprietário) ================== */

/* ---------- lógica (testável) ---------- */
function salvarServicoDados(s) {
  const novo = !s.id;
  const reg = db.salvar('servicos', Object.assign({ ativo: true, contaComoCorte: false, sinalProprio: null, ordem: db.lista('servicos').length }, s,
    { preco: Number(s.preco || 0), duracao: Number(s.duracao || 0), sinalProprio: s.sinalProprio === '' || s.sinalProprio == null ? null : Number(s.sinalProprio) })).registro;
  if (novo) db.lista('cabeleireiros').forEach(c => { c.servicos = (c.servicos || []).concat(reg.id); db.salvar('cabeleireiros', c); });
  return reg;
}
function salvarCabeleireiroDados(d) {
  const novo = !d.id;
  const base = novo ? { ativo: true, foto: '', comissao: 0, servicos: db.lista('servicos').map(s => s.id), expediente: clonar(EXPEDIENTE_PADRAO), duracoes: {} } : db.pegar('cabeleireiros', d.id);
  const pin = d.pin; delete d.pin;
  const c = db.salvar('cabeleireiros', Object.assign(base, d, { comissao: Number(d.comissao ?? base.comissao ?? 0) })).registro;
  const cfg = db.config();
  let pid = Object.keys(cfg.perfis).find(k => cfg.perfis[k].cabId === c.id);
  if (!pid) { pid = 'p' + uid(); cfg.perfis[pid] = { nome: c.nome, tipo: 'cabeleireiro', pin: '', cabId: c.id, telas: {} }; }
  cfg.perfis[pid].nome = c.nome;
  if (pin !== undefined) cfg.perfis[pid].pin = String(pin || '');
  db.salvarConfig(cfg);
  return c;
}
function salvarExpedienteDados(cabId, expediente, duracoes) {
  const c = db.pegar('cabeleireiros', cabId);
  c.expediente = Object.assign({}, c.expediente, expediente);
  c.duracoes = Object.assign({}, c.duracoes, duracoes);
  Object.keys(c.duracoes).forEach(k => { if (!c.duracoes[k]) delete c.duracoes[k]; });
  return db.salvar('cabeleireiros', c).registro;
}
function restaurarMensagem(chave) {
  const cfg = db.config(); delete cfg.mensagens[chave]; db.salvarConfig(cfg);
}
function mudarConfig(fn) { const cfg = db.config(); fn(cfg); const r = db.salvarConfig(cfg); if (!r.ok) toast('Sem espaço para guardar'); return r; }

/* ---------- tela ---------- */
const DIAS_CURTOS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
function renderConfig() {
  if (!souDono()) return '<div class="vazio">Só o proprietário mexe nas Configurações. Para mudar seu expediente, use o botão abaixo.<div class="acoes" style="justify-content:center"><button class="btn" onclick="abrirMeuExpediente()">⏰ Meu expediente</button></div></div>';
  const cfg = db.config(), e = cfg.estabelecimento, r = cfg.regras;
  const det = (titulo, corpo, aberto) => '<details' + (aberto ? ' open' : '') + '><summary>' + titulo + '</summary><div class="corpo">' + corpo + '</div></details>';
  let h = '';
  // Estabelecimento
  h += det('🏪 Estabelecimento',
    '<div class="linha-form"><label>Nome<input value="' + esc(e.nome) + '" onchange="mudarConfig(c=>c.estabelecimento.nome=this.value);render()"></label>' +
    '<label>Slogan<input value="' + esc(e.slogan) + '" onchange="mudarConfig(c=>c.estabelecimento.slogan=this.value)"></label></div>' +
    '<div class="linha-form"><label>WhatsApp da barbearia<input inputmode="tel" value="' + esc(fmtTelefone(e.whats)) + '" onchange="mudarConfig(c=>c.estabelecimento.whats=normalizarTelefone(this.value))"></label>' +
    '<label>Chave PIX<input value="' + esc(e.pix) + '" onchange="mudarConfig(c=>c.estabelecimento.pix=this.value)"></label></div>' +
    '<label>Endereço<input value="' + esc(e.endereco) + '" onchange="mudarConfig(c=>c.estabelecimento.endereco=this.value)"></label>' +
    '<label>Logo<input type="file" accept="image/*" onchange="trocarLogo(this)"></label>' + (e.logo ? '<img src="' + esc(e.logo) + '" style="max-height:80px;margin-top:8px"> <button class="btn sec peq" onclick="mudarConfig(c=>c.estabelecimento.logo=\'\');render()">Tirar logo</button>' : '') +
    '<label>Cores</label><div class="linha-form">' + [['fundo', 'Fundo'], ['destaque', 'Destaque'], ['dourado', 'Dourado'], ['texto', 'Texto']].map(([k, n]) =>
      '<label>' + n + '<input type="color" value="' + esc(e.cores[k]) + '" onchange="mudarConfig(c=>c.estabelecimento.cores.' + k + '=this.value);render()"></label>').join('') + '</div>' +
    '<button class="btn sec peq" onclick="mudarConfig(c=>c.estabelecimento.cores=clonar(CONFIG_PADRAO.estabelecimento.cores));render()">Voltar às cores das artes</button>', true);
  // Link
  const linkLocal = location.href.split('?')[0].split('#')[0] + '?agendar';
  h += det('🌐 Página de agendamento do cliente',
    '<label>Link que vai nas mensagens e nos posts (o endereço do site, quando publicar)<input value="' + esc(cfg.linkAgendamento) + '" placeholder="https://…" onchange="mudarConfig(c=>c.linkAgendamento=this.value.trim())"></label>' +
    '<p class="dica-txt">Enquanto estiver vazio, as mensagens dizem "chame no WhatsApp ' + esc(fmtTelefone(e.whats) || '(telefone)') + '". Até publicar o site, a página do cliente só funciona neste computador.</p>' +
    '<div class="acoes"><button class="btn" onclick="abrirLinkCliente()">Abrir página do cliente</button><button class="btn sec" onclick="navigator.clipboard.writeText(\'' + esc(cfg.linkAgendamento || linkLocal) + '\');toast(\'Link copiado\')">Copiar link</button></div>');
  // Cabeleireiros
  h += det('💈 Cabeleireiros',
    db.lista('cabeleireiros').map(c => '<div class="cartao"><div class="linha1"><b>' + esc(c.nome) + '</b>' + (c.ativo === false ? '<span class="selo cancelado">inativo</span>' : '') + '</div>' +
      '<div class="info">' + DIAS_CURTOS.map((d, i) => c.expediente[i] ? d + ' ' + c.expediente[i].ini + '–' + c.expediente[i].fim : '').filter(Boolean).join(' · ') + '</div>' +
      '<div class="acoes"><button class="btn sec peq" onclick="abrirCabeleireiro(\'' + c.id + '\')">Editar</button><button class="btn sec peq" onclick="abrirExpediente(\'' + c.id + '\')">⏰ Expediente e durações</button></div></div>').join('') +
    '<button class="btn" onclick="abrirCabeleireiro(\'\')">➕ Novo cabeleireiro</button>');
  // Serviços
  const porCat = {};
  db.lista('servicos').sort((a, b) => (a.ordem || 0) - (b.ordem || 0)).forEach(s => (porCat[s.categoria] = porCat[s.categoria] || []).push(s));
  h += det('✂️ Serviços e preços', Object.keys(porCat).map(cat => '<h4>' + esc(cat) + '</h4><ul class="lista-simples">' + porCat[cat].map(s =>
    '<li style="cursor:pointer" onclick="abrirServico(\'' + s.id + '\')"><span>' + (s.ativo === false ? '🚫 ' : '') + esc(s.nome) + ' <small class="dica-txt">' + s.duracao + ' min</small></span><b class="preco">' + fmtMoeda(s.preco) + '</b></li>').join('') + '</ul>').join('') +
    '<button class="btn" onclick="abrirServico(\'\')">➕ Novo serviço</button>');
  // Regras
  const cats = [...new Set(CATEGORIAS.concat(db.lista('servicos').map(s => s.categoria)))];
  h += det('📋 Regras da agenda',
    '<div class="linha-form"><label>Sinal para marcar<select onchange="mudarConfig(c=>c.regras.sinalModo=this.value);render()">' +
      [['corte', 'Valor do corte'], ['pct', 'Porcentagem do total'], ['fixo', 'Valor fixo'], ['nenhum', 'Sem sinal']].map(([v, n]) => '<option value="' + v + '"' + (r.sinalModo === v ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></label>' +
      (r.sinalModo === 'pct' || r.sinalModo === 'fixo' ? '<label>' + (r.sinalModo === 'pct' ? 'Porcentagem (%)' : 'Valor (R$)') + '<input type="number" value="' + r.sinalValor + '" onchange="mudarConfig(c=>c.regras.sinalValor=+this.value)"></label>' : '') +
      '<label>Sem devolução se desistir com menos de (horas)<input type="number" value="' + r.horasDesistencia + '" onchange="mudarConfig(c=>c.regras.horasDesistencia=+this.value)"></label></div>' +
    '<div class="linha-form"><label>Prazo para pagar o sinal (horas)<input type="number" value="' + r.prazoSinalHoras + '" onchange="mudarConfig(c=>c.regras.prazoSinalHoras=+this.value)"></label>' +
      '<label>Antecedência mínima para marcar (min)<input type="number" value="' + r.antecedenciaMin + '" onchange="mudarConfig(c=>c.regras.antecedenciaMin=+this.value)"></label>' +
      '<label>Quem paga na hora confirma até (min antes)<input type="number" value="' + r.prazoConfirmacaoMin + '" onchange="mudarConfig(c=>c.regras.prazoConfirmacaoMin=+this.value)"></label></div>' +
    '<label>Formas de pagamento que o cliente pode escolher</label>' + Object.keys(NOMES_PAGAMENTO).map(k => '<label class="chk"><input type="checkbox"' + (r.formasPagamento[k] ? ' checked' : '') + ' onchange="mudarConfig(c=>c.regras.formasPagamento.' + k + '=this.checked)"> ' + NOMES_PAGAMENTO[k] + '</label>').join('') +
    '<h4>Agenda aberta</h4><div class="linha-form"><label>Cliente marca até quantos dias à frente<input type="number" value="' + r.diasFrente + '" onchange="mudarAgendaAberta(c=>c.regras.diasFrente=+this.value)"></label>' +
      '<label>Ou até a data (opcional)<input type="date" value="' + esc(r.agendaAte || '') + '" onchange="mudarAgendaAberta(c=>c.regras.agendaAte=this.value||null)"></label></div>' +
    '<h4>Dias fechados</h4><ul class="lista-simples">' + r.diasFechados.slice().sort().map(d => '<li><span>' + fmtDiaSemana(d) + ', ' + fmtData(d) + '/' + d.slice(0, 4) + '</span><button class="btn sec peq" onclick="mudarConfig(c=>c.regras.diasFechados=c.regras.diasFechados.filter(x=>x!==\'' + d + '\'));render()">Tirar</button></li>').join('') + '</ul>' +
      '<div class="acoes"><input type="date" id="nf-data" style="width:auto"><button class="btn sec" onclick="addDiaFechado()">➕ Fechar este dia</button></div>' +
    '<h4>Dias sem uma categoria (ex.: sem químicas)</h4><ul class="lista-simples">' + r.restricoes.map((x, i) => '<li><span>' + fmtData(x.data) + '/' + x.data.slice(0, 4) + ' — sem <b>' + esc(x.categoria) + '</b></span><button class="btn sec peq" onclick="mudarConfig(c=>c.regras.restricoes.splice(' + i + ',1));render()">Tirar</button></li>').join('') + '</ul>' +
      '<div class="acoes"><input type="date" id="nr-data" style="width:auto"><select id="nr-cat" style="width:auto">' + cats.map(c => '<option>' + esc(c) + '</option>').join('') + '</select><button class="btn sec" onclick="addRestricao()">➕ Adicionar</button></div>');
  // Mensagens
  h += det('📩 Mensagens prontas (WhatsApp)',
    '<p class="dica-txt">Variáveis: {nome} {data} {dia} {hora} {servico} {cabeleireiro} {valor} {sinal} {pix} {link} {barbearia} {endereco} {comoPagar}</p>' +
    '<div class="aviso">Para responder sozinho quando você demora: no app <b>WhatsApp Business</b> → Ferramentas comerciais → <b>Mensagem de ausência</b> e <b>Mensagem de saudação</b>. Copie os textos abaixo e cole lá.</div>' +
    Object.keys(MENSAGENS_PADRAO).map(k => '<label>' + esc(MENSAGENS_PADRAO[k].titulo) + (cfg.mensagens[k] ? ' <small>(editada)</small>' : '') +
      '<textarea onchange="mudarConfig(c=>c.mensagens[\'' + k + '\']=this.value)">' + esc(textoMensagem(db, k)) + '</textarea></label>' +
      '<div class="acoes" style="margin-top:4px">' + (k.endsWith('_whatsapp') ? '<button class="btn sec peq" onclick="navigator.clipboard.writeText(preencher(textoMensagem(db,\'' + k + '\'),varsBase(db)));toast(\'Texto copiado\')">📋 Copiar pronto</button>' : '') +
      (cfg.mensagens[k] ? '<button class="btn sec peq" onclick="restaurarMensagem(\'' + k + '\');render()">Restaurar padrão</button>' : '') + '</div>').join(''));
  // Posts
  h += det('📣 Posts do Status',
    '<p class="dica-txt">Variáveis: {data} {hora} {cabeleireiro} {periodo} {datas} {texto} {link} {barbearia}</p>' +
    Object.keys(POSTS_PADRAO).map(k => { const p = Object.assign({}, POSTS_PADRAO[k], cfg.posts[k] || {});
      return '<div class="cartao"><b>' + NOMES_POST[k] + '</b><label>Título<input value="' + esc(p.titulo) + '" onchange="mudarConfig(c=>{c.posts[\'' + k + '\']=Object.assign({},POSTS_PADRAO[\'' + k + '\'],c.posts[\'' + k + '\'],{titulo:this.value})})"></label>' +
        '<label>Texto<textarea onchange="mudarConfig(c=>{c.posts[\'' + k + '\']=Object.assign({},POSTS_PADRAO[\'' + k + '\'],c.posts[\'' + k + '\'],{texto:this.value})})">' + esc(p.texto) + '</textarea></label>' +
        '<div class="acoes"><button class="btn sec peq" onclick="previaPost(\'' + k + '\')">👁 Prévia</button><button class="btn ouro peq" onclick="abrirPostar(\'' + k + '\')">📣 Postar</button>' +
        (cfg.posts[k] ? '<button class="btn sec peq" onclick="mudarConfig(c=>delete c.posts[\'' + k + '\']);render()">Restaurar padrão</button>' : '') + '</div></div>'; }).join(''));
  // Perfis
  h += det('🔐 Perfis e PIN', Object.keys(cfg.perfis).map(id => { const p = cfg.perfis[id];
    return '<div class="cartao"><b>' + esc(p.nome) + '</b> <small class="dica-txt">' + (p.tipo === 'proprietario' ? 'Proprietário' : 'Cabeleireiro') + '</small>' +
      '<label>PIN (deixe vazio para entrar sem PIN)<input type="password" inputmode="numeric" maxlength="8" value="' + esc(p.pin) + '" onchange="mudarConfig(c=>c.perfis[\'' + id + '\'].pin=this.value)"></label>' +
      (p.tipo === 'cabeleireiro' ? '<label>Telas liberadas</label>' + MENU.filter(t => t !== 'config').map(t => '<label class="chk"><input type="checkbox"' + (p.telas[t] === false ? '' : (p.telas[t] || TELAS_CABELEIREIRO.includes(t)) ? ' checked' : '') +
        ' onchange="mudarConfig(c=>c.perfis[\'' + id + '\'].telas[\'' + t + '\']=this.checked)"> ' + esc(TELAS[t].titulo) + '</label>').join('') : '') + '</div>'; }).join(''));
  // Backup
  h += det('💾 Backup', '<p class="dica-txt">Os dados ficam só neste navegador. Faça backup toda semana e guarde o arquivo no celular ou no e-mail.</p>' +
    '<div class="acoes"><button class="btn" onclick="exportarBackup()">⬇ Baixar backup</button><label class="btn sec" style="margin:0">⬆ Restaurar backup<input type="file" accept=".json" style="display:none" onchange="importarBackup(this)"></label>' +
    '<button class="btn sec" onclick="acLimparComprovantes()" title="Apaga as fotos de comprovante de atendimentos já concluídos, cancelados ou recusados, para liberar espaço">🧹 Limpar comprovantes antigos</button></div>');
  return h;
}

/* ---------- ações ---------- */
function trocarLogo(input) {
  const f = input.files && input.files[0]; if (!f) return;
  reduzirImagem(f, 400, 0.85, 'image/png').then(url => { if (mudarConfig(c => c.estabelecimento.logo = url).ok) render(); });
}
function sugerirPostModal(tipo, vars, motivo) {
  aplicarAcao({ ok: true, sugestoes: [sugerir(db, { tipo: 'status', chave: tipo, vars, motivo })] });
}
function addDiaFechado() {
  const d = document.getElementById('nf-data').value; if (!d) { toast('Escolha o dia'); return; }
  const ocupados = db.lista('agendamentos').filter(a => ATIVAS.includes(a.situacao) && a.inicio.slice(0, 10) === d).length;
  mudarConfig(c => { if (!c.regras.diasFechados.includes(d)) c.regras.diasFechados.push(d); });
  if (ocupados) toast('Atenção: já existem ' + ocupados + ' agendamento(s) nesse dia. Remarque ou cancele.');
  const datas = db.config().regras.diasFechados.filter(x => x >= hojeStr()).sort().map(fmtData).join(', ').replace(/, ([^,]*)$/, ' e $1');
  sugerirPostModal('agenda_fechada', { datas }, 'Dia fechado cadastrado');
}
function addRestricao() {
  const d = document.getElementById('nr-data').value, cat = document.getElementById('nr-cat').value;
  if (!d) { toast('Escolha o dia'); return; }
  mudarConfig(c => c.regras.restricoes.push({ data: d, categoria: cat })); render();
}
function mudarAgendaAberta(fn) {
  mudarConfig(fn);
  const r = db.config().regras, ate = r.agendaAte || somarDias(hojeStr(), r.diasFrente);
  sugerirPostModal('agenda_aberta', { periodo: 'de ' + fmtData(hojeStr()) + ' a ' + fmtData(ate) }, 'Agenda aberta atualizada');
}
async function previaPost(tipo) {
  const blob = await gerarPost(db, tipo, { data: fmtData(hojeStr()), hora: '10:00', cabeleireiro: (db.lista('cabeleireiros')[0] || {}).nome || '', periodo: 'esta semana', datas: '25/12 e 01/01', texto: 'Seu aviso aqui' });
  abrirModal('<img src="' + URL.createObjectURL(blob) + '" style="width:100%;border-radius:10px">', { titulo: 'Prévia do post' });
}
function abrirPostar(tipo) {
  const campos = { agenda_aberta: [['periodo', 'Período', 'de 20/12 a 31/12']], agenda_fechada: [['datas', 'Datas', '25/12 e 01/01']],
    vaga_disponivel: [['data', 'Data', fmtData(hojeStr())], ['hora', 'Hora', ''], ['cabeleireiro', 'Cabeleireiro', '']],
    desistencia: [['data', 'Data', fmtData(hojeStr())], ['hora', 'Hora', ''], ['cabeleireiro', 'Cabeleireiro', '']], aviso: [['texto', 'Texto do aviso', '']] }[tipo];
  window.__postar = () => { const v = {}; campos.forEach(([k]) => { v[k] = document.getElementById('pp-' + k).value; }); fecharModal(); postar(tipo, v); };
  abrirModal(campos.map(([k, n, ph]) => '<label>' + n + '<input id="pp-' + k + '" placeholder="' + esc(ph) + '" value="' + esc(ph) + '"></label>').join('') +
    '<div class="acoes"><button class="btn ouro" onclick="__postar()">📣 Gerar e postar</button></div>', { titulo: NOMES_POST[tipo] });
}

function abrirServico(id) {
  const s = id ? db.pegar('servicos', id) : { nome: '', categoria: 'Serviços', preco: 0, duracao: 30, ativo: true, contaComoCorte: false, sinalProprio: null };
  const cats = [...new Set(CATEGORIAS.concat(db.lista('servicos').map(x => x.categoria)))];
  window.__servico = () => {
    const v = k => document.getElementById('s-' + k);
    if (!v('nome').value.trim()) { toast('Informe o nome'); return; }
    salvarServicoDados(Object.assign({}, id ? s : {}, { nome: v('nome').value.trim(), categoria: v('cat').value.trim() || 'Serviços', preco: v('preco').value, duracao: v('dur').value,
      ativo: v('ativo').checked, contaComoCorte: v('corte').checked, sinalProprio: v('sinal').value }));
    fecharModal(); render();
  };
  abrirModal('<label>Nome<input id="s-nome" value="' + esc(s.nome) + '"></label>' +
    '<div class="linha-form"><label>Categoria<input id="s-cat" list="cats" value="' + esc(s.categoria) + '"><datalist id="cats">' + cats.map(c => '<option value="' + esc(c) + '">').join('') + '</datalist></label>' +
    '<label>Preço (R$)<input id="s-preco" type="number" step="0.01" value="' + s.preco + '"></label><label>Duração (min)<input id="s-dur" type="number" step="5" value="' + s.duracao + '"></label></div>' +
    '<label class="chk"><input id="s-ativo" type="checkbox"' + (s.ativo !== false ? ' checked' : '') + '> Ativo (aparece para o cliente)</label>' +
    '<label class="chk"><input id="s-corte" type="checkbox"' + (s.contaComoCorte ? ' checked' : '') + '> É um corte (o preço vale como sinal)</label>' +
    '<label>Sinal próprio (R$, para combos e químicas)<input id="s-sinal" type="number" step="0.01" value="' + (s.sinalProprio ?? '') + '"></label>' +
    '<div class="acoes"><button class="btn" onclick="__servico()">Salvar</button></div>', { titulo: id ? 'Editar serviço' : 'Novo serviço' });
}
function abrirCabeleireiro(id) {
  const c = id ? db.pegar('cabeleireiros', id) : { nome: '', whats: '', ativo: true, comissao: 0, servicos: db.lista('servicos').map(s => s.id) };
  const cfg = db.config(); const perfil = Object.values(cfg.perfis).find(p => p.cabId === id) || { pin: '' };
  window.__cab = () => {
    const v = k => document.getElementById('c-' + k);
    if (!v('nome').value.trim()) { toast('Informe o nome'); return; }
    salvarCabeleireiroDados(Object.assign(id ? { id } : {}, { nome: v('nome').value.trim(), whats: normalizarTelefone(v('whats').value), ativo: v('ativo').checked, comissao: v('com').value,
      servicos: [...document.querySelectorAll('.c-serv:checked')].map(i => i.value), pin: v('pin').value }));
    fecharModal(); render();
  };
  abrirModal('<div class="linha-form"><label>Nome<input id="c-nome" value="' + esc(c.nome) + '"></label><label>WhatsApp<input id="c-whats" value="' + esc(fmtTelefone(c.whats)) + '"></label></div>' +
    '<div class="linha-form"><label>Comissão (%)<input id="c-com" type="number" value="' + (c.comissao || 0) + '"></label><label>PIN de entrada<input id="c-pin" type="password" inputmode="numeric" maxlength="8" value="' + esc(perfil.pin) + '"></label></div>' +
    '<label class="chk"><input id="c-ativo" type="checkbox"' + (c.ativo !== false ? ' checked' : '') + '> Ativo (aparece na agenda e para o cliente)</label>' +
    '<label>Serviços que faz</label>' + db.lista('servicos').sort((a, b) => (a.ordem || 0) - (b.ordem || 0)).map(s => '<label class="chk"><input type="checkbox" class="c-serv" value="' + s.id + '"' + ((c.servicos || []).includes(s.id) ? ' checked' : '') + '> ' + esc(s.nome) + '</label>').join('') +
    '<div class="acoes"><button class="btn" onclick="__cab()">Salvar</button></div>', { titulo: id ? 'Editar cabeleireiro' : 'Novo cabeleireiro' });
}
function htmlExpediente(cabId) {
  const c = db.pegar('cabeleireiros', cabId);
  return DIAS_CURTOS.map((d, i) => { const ex = c.expediente[i];
    return '<div class="cartao" style="padding:10px"><label class="chk"><input type="checkbox" class="ex-on" data-dia="' + i + '"' + (ex ? ' checked' : '') + '> <b>' + NOMES_DIA[i] + '</b></label>' +
      '<div class="linha-form">' + [['ini', 'Início', '09:00'], ['fim', 'Fim', '19:00'], ['almocoIni', 'Almoço de', '12:00'], ['almocoFim', 'até', '13:00']].map(([k, n, pd]) =>
        '<label>' + n + '<input type="time" step="900" class="ex-' + k + '" data-dia="' + i + '" value="' + (ex ? ex[k] || '' : pd) + '"></label>').join('') + '</div></div>'; }).join('') +
    '<h4>Duração dos serviços (min) — deixe vazio para usar a padrão</h4>' + _servicos(db, c.servicos).map(s => '<label class="chk" style="justify-content:space-between">' + esc(s.nome) + ' <input type="number" step="5" class="ex-dur" data-id="' + s.id + '" placeholder="' + s.duracao + '" value="' + (c.duracoes[s.id] || '') + '" style="width:90px"></label>').join('') +
    '<div class="acoes"><button class="btn" onclick="salvarExpedienteTela(\'' + cabId + '\')">Salvar</button></div>';
}
function abrirExpediente(cabId) { abrirModal(htmlExpediente(cabId), { titulo: 'Expediente de ' + db.pegar('cabeleireiros', cabId).nome }); }
function abrirMeuExpediente() { if (meuCabId()) abrirExpediente(meuCabId()); }
function salvarExpedienteTela(cabId) {
  const ex = {}, dur = {};
  for (let i = 0; i < 7; i++) {
    const on = document.querySelector('.ex-on[data-dia="' + i + '"]').checked;
    const v = k => document.querySelector('.ex-' + k + '[data-dia="' + i + '"]').value;
    if (!on) { ex[i] = null; continue; }
    if (!v('ini') || !v('fim') || v('fim') <= v('ini')) { toast('Confira o horário de ' + NOMES_DIA[i]); return; }
    ex[i] = { ini: v('ini'), fim: v('fim'), almocoIni: v('almocoIni') || '', almocoFim: v('almocoFim') || '' };
  }
  document.querySelectorAll('.ex-dur').forEach(i => { dur[i.dataset.id] = Number(i.value) || 0; });
  salvarExpedienteDados(cabId, ex, dur); fecharModal(); toast('Expediente salvo'); render();
}

TELAS.config = { titulo: 'Configurações', icone: '⚙️', dica: 'Serviços, preços, regras, mensagens e posts', render: () => renderConfig() };
function acLimparComprovantes() {
  confirmar('Apagar as fotos de comprovante de atendimentos já concluídos, cancelados ou recusados? (Faça um backup antes, se quiser guardá-las.)').then(ok => {
    if (!ok) return;
    toast(limparComprovantes(db) + ' comprovante(s) apagado(s)'); render();
  });
}
