/* ================== POST PARA O STATUS DO WHATSAPP ==================
   O WhatsApp não deixa nenhum sistema postar no Status sozinho. O sistema gera a imagem
   (1080×1920, formato de story) e abre o compartilhar do celular; no computador, baixa o PNG.
   Títulos e textos podem ser editados em Configurações → Posts do Status. */
const POSTS_PADRAO = {
  agenda_aberta: { titulo: 'AGENDA ABERTA', texto: 'Temos horários disponíveis {periodo}.\nGaranta já o seu!\n{link}' },
  agenda_fechada: { titulo: 'BARBEARIA FECHADA', texto: 'Não abriremos nos dias {datas}.\nMarque seu horário com antecedência!\n{link}' },
  vaga_disponivel: { titulo: 'VAGA DISPONÍVEL', texto: '{data} às {hora} com {cabeleireiro}.\nCorre que é por ordem de chegada!\n{link}' },
  desistencia: { titulo: 'CLIENTE DESISTIU!', texto: 'Surgiu uma vaga {data} às {hora} com {cabeleireiro}.\nCorre que é por ordem de chegada!\n{link}' },
  aviso: { titulo: 'COMUNICADO', texto: '{texto}' }
};
const NOMES_POST = { agenda_aberta: 'Agenda aberta', agenda_fechada: 'Agenda / barbearia fechada', vaga_disponivel: 'Vaga disponível', desistencia: 'Cliente desistiu, surgiu vaga', aviso: 'Aviso livre' };

function textosPost(db, tipo, vars) {
  const cfg = db.config();
  const p = Object.assign({}, POSTS_PADRAO[tipo] || POSTS_PADRAO.aviso, (cfg.posts || {})[tipo] || {});
  const v = Object.assign(varsBase(db), vars || {});
  return {
    titulo: preencher(p.titulo, v),
    linhas: preencher(p.texto, v).split('\n').map(s => s.trim()).filter(Boolean)
  };
}

function quebrarLinhas(ctx, texto, largura) {
  const palavras = String(texto).split(/\s+/).filter(Boolean);
  const linhas = []; let atual = '';
  for (const p of palavras) {
    const teste = atual ? atual + ' ' + p : p;
    if (ctx.measureText(teste).width <= largura || !atual) atual = teste;
    else { linhas.push(atual); atual = p; }
  }
  if (atual) linhas.push(atual);
  return linhas;
}

function desenharPost(canvas, { titulo, linhas, cores, logoImg, barbearia, rodape }) {
  const W = 1080, H = 1920;
  canvas.width = W; canvas.height = H;
  const c = canvas.getContext('2d');
  const cor = Object.assign({ fundo: '#141414', destaque: '#C8102E', dourado: '#D4A017', texto: '#FFFFFF' }, cores || {});
  // fundo: degradê do escuro para o vermelho
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, cor.fundo); g.addColorStop(0.55, cor.destaque); g.addColorStop(1, cor.fundo);
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  // moldura dourada
  c.strokeStyle = cor.dourado; c.lineWidth = 10; c.strokeRect(40, 40, W - 80, H - 80);
  c.textAlign = 'center'; c.textBaseline = 'middle';
  // topo: logo ou nome
  let y = 230;
  if (logoImg && logoImg.width) {
    const lado = 300, esc = Math.min(lado / logoImg.width, lado / logoImg.height);
    const w = logoImg.width * esc, h = logoImg.height * esc;
    c.drawImage(logoImg, (W - w) / 2, y - h / 2, w, h); y += h / 2 + 60;
  } else {
    c.fillStyle = cor.texto; c.font = 'bold 64px Georgia, serif';
    quebrarLinhas(c, barbearia || '', 900).forEach(l => { c.fillText(l, W / 2, y); y += 76; });
    y += 30;
  }
  // título em caixa alta com contorno dourado, dentro de uma faixa escura
  c.font = '900 120px Arial Black, Arial, sans-serif';
  const tl = quebrarLinhas(c, String(titulo || '').toUpperCase(), 900);
  const alturaFaixa = tl.length * 135 + 80;
  y = Math.max(y + 40, 620);
  c.fillStyle = 'rgba(0,0,0,.55)'; c.fillRect(70, y, W - 140, alturaFaixa);
  c.strokeStyle = cor.dourado; c.lineWidth = 6; c.strokeRect(70, y, W - 140, alturaFaixa);
  let ty = y + 40 + 135 / 2;
  tl.forEach(l => {
    c.lineWidth = 10; c.strokeStyle = cor.fundo; c.strokeText(l, W / 2, ty);
    c.fillStyle = cor.texto; c.fillText(l, W / 2, ty); ty += 135;
  });
  // linhas do texto
  y += alturaFaixa + 110;
  c.font = 'bold 64px Arial, sans-serif'; c.fillStyle = cor.texto;
  for (const linha of linhas || []) {
    for (const l of quebrarLinhas(c, linha, 900)) { c.fillText(l, W / 2, y); y += 82; }
    y += 24;
    if (y > H - 300) break;
  }
  // rodapé
  if (rodape) {
    c.fillStyle = cor.dourado; c.fillRect(40, H - 230, W - 80, 150);
    c.fillStyle = cor.fundo; c.font = 'bold 50px Arial, sans-serif';
    const rl = quebrarLinhas(c, rodape, 920).slice(0, 2);
    rl.forEach((l, i) => c.fillText(l, W / 2, H - 155 + (i - (rl.length - 1) / 2) * 58));
  }
}

function _carregarImagem(src) {
  return new Promise(ok => { if (!src) return ok(null); const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
}

async function gerarPost(db, tipo, vars) {
  const cfg = db.config();
  const t = textosPost(db, tipo, vars);
  const canvas = document.createElement('canvas');
  const logo = await _carregarImagem(cfg.estabelecimento.logo);
  const contato = cfg.linkAgendamento || (cfg.estabelecimento.whats ? 'WhatsApp ' + fmtTelefone(cfg.estabelecimento.whats) : cfg.estabelecimento.nome);
  // o link já aparece no rodapé: tira a linha que é só o link
  const linhas = t.linhas.filter(l => l !== linkAgendamento(db));
  desenharPost(canvas, { titulo: t.titulo, linhas, cores: cfg.estabelecimento.cores, logoImg: logo, barbearia: cfg.estabelecimento.nome, rodape: contato });
  return new Promise(ok => canvas.toBlob(ok, 'image/png'));
}

async function compartilharPost(blob, nomeArquivo = 'status.png') {
  const arquivo = new File([blob], nomeArquivo, { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [arquivo] })) {
    try { await navigator.share({ files: [arquivo] }); return 'compartilhado'; }
    catch (e) { if (e && e.name === 'AbortError') return 'cancelado'; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = nomeArquivo;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return 'baixado';
}
