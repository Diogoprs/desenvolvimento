/* ================== ESTABELECIMENTO ==================
   "id" separa os dados de cada estabelecimento no navegador (não mude depois de começar a usar). */
const ESTABELECIMENTO = { id: 'rafael', nome: 'Barbearia Rafael Souza', slogan: '' };
const chaveLocal = k => ESTABELECIMENTO.id ? k + ':' + ESTABELECIMENTO.id : k;

const DESENVOLVEDOR = { nome: 'Diogo Pereira dos Santos', pagina: 'https://github.com/Diogoprs' };

/* ================== UTILITÁRIOS ================== */
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
function agoraISO() { return new Date().toISOString(); }
const p2 = n => String(n).padStart(2, '0');
function hojeStr(d = new Date()) {
  return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
}
/** Data e hora local agora, no formato 'YYYY-MM-DDTHH:MM'. */
function agoraLocal(d = new Date()) {
  return hojeStr(d) + 'T' + p2(d.getHours()) + ':' + p2(d.getMinutes());
}
function paraMin(hhmm) { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; }
function deMin(n) { return p2(Math.floor(n / 60)) + ':' + p2(n % 60); }
/* Datas tratadas em UTC internamente só para fazer contas, sem efeito de fuso/horário de verão. */
function _paraUTC(dt) {
  const [d, t = '00:00'] = dt.split('T');
  const [a, me, di] = d.split('-').map(Number); const [h, mi] = t.split(':').map(Number);
  return Date.UTC(a, me - 1, di, h, mi);
}
function _deUTC(ms) {
  const d = new Date(ms);
  return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()) + 'T' + p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes());
}
function somarMin(dt, min) { return _deUTC(_paraUTC(dt) + min * 60000); }
function somarDias(data, dias) { return somarMin(data + 'T00:00', dias * 1440).slice(0, 10); }
function diaSemana(data) { return new Date(_paraUTC(data)).getUTCDay(); }
function diffMin(a, b) { return Math.round((_paraUTC(b) - _paraUTC(a)) / 60000); }
function fmtData(data) { const [, m, d] = data.split('-'); return d + '/' + m; }
function fmtDataHora(dt) { return fmtData(dt.slice(0, 10)) + ' às ' + dt.slice(11, 16); }
const NOMES_DIA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
function fmtDiaSemana(data) { return NOMES_DIA[diaSemana(data)]; }
function fmtMoeda(n) {
  return 'R$ ' + Number(n || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
function normalizarTelefone(txt) {
  let d = String(txt || '').replace(/\D/g, '');
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2);
  d = d.replace(/^0+/, ''); // "011 9..." → "11 9..." (zero do DDD)
  return d;
}
/** Telefone brasileiro com DDD: 10 dígitos (fixo) ou 11 (celular). */
function telefoneValido(txt) { const d = normalizarTelefone(txt); return d.length === 10 || d.length === 11; }
function fmtTelefone(tel) {
  const d = normalizarTelefone(tel);
  if (d.length === 11) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7);
  if (d.length === 10) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6);
  return d;
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const clonar = o => JSON.parse(JSON.stringify(o));

/* ================== DADOS (localStorage) ==================
   Cada coleção fica numa chave própria. Toda leitura vem direto do storage (sem cache),
   para que a tela da equipe e a página do cliente, abertas em abas diferentes, não
   apaguem o que a outra gravou. */
const COLECOES = ['cabeleireiros', 'servicos', 'clientes', 'bloqueios', 'agendamentos', 'fila', 'sugestoes'];

function criarDb(storage = localStorage, id = ESTABELECIMENTO.id) {
  const chave = col => (id ? 'barb_' + col + ':' + id : 'barb_' + col);
  const ler = col => {
    try { return JSON.parse(storage.getItem(chave(col)) || '[]'); } catch (e) { return []; }
  };
  const gravar = (col, valor) => {
    try { storage.setItem(chave(col), JSON.stringify(valor)); return { ok: true }; }
    catch (e) { return { ok: false, erro: 'sem_espaco' }; }
  };
  const db = {
    todos(col) { return ler(col); },
    lista(col) { return ler(col).filter(r => !r.excluido); },
    pegar(col, rid) { return ler(col).find(r => r.id === rid && !r.excluido) || null; },
    salvar(col, obj) {
      const arr = ler(col);
      const reg = Object.assign({}, obj, { atualizado_em: agoraISO(), excluido: !!obj.excluido });
      if (!reg.id) reg.id = uid();
      if (!reg.criado_em) reg.criado_em = reg.atualizado_em;
      const i = arr.findIndex(r => r.id === reg.id);
      if (i >= 0) arr[i] = reg; else arr.push(reg);
      const g = gravar(col, arr);
      return g.ok ? { ok: true, registro: reg } : { ok: false, erro: g.erro };
    },
    remover(col, rid) {
      const r = ler(col).find(x => x.id === rid);
      if (!r) return { ok: false, erro: 'nao_encontrado' };
      return db.salvar(col, Object.assign(r, { excluido: true }));
    },
    config() {
      let c = null;
      try { c = JSON.parse(storage.getItem(chave('config')) || 'null'); } catch (e) { c = null; }
      const padrao = typeof CONFIG_PADRAO !== 'undefined' ? clonar(CONFIG_PADRAO) : {};
      return mesclarConfig(padrao, c || {});
    },
    salvarConfig(cfg) {
      try { storage.setItem(chave('config'), JSON.stringify(cfg)); return { ok: true }; }
      catch (e) { return { ok: false, erro: 'sem_espaco' }; }
    },
    temConfig() { return !!storage.getItem(chave('config')); },
    exportar() {
      const o = { sistema: 'agenda-barbearia', versao: 1, estabelecimento: id, gerado_em: agoraISO(), config: db.config() };
      COLECOES.forEach(c => { o[c] = ler(c); });
      return JSON.stringify(o);
    },
    importar(json) {
      let o;
      try { o = JSON.parse(json); } catch (e) { return { ok: false, erro: 'Arquivo inválido' }; }
      if (!o || o.sistema !== 'agenda-barbearia') return { ok: false, erro: 'Este arquivo não é um backup da agenda' };
      for (const c of COLECOES) { const g = gravar(c, o[c] || []); if (!g.ok) return g; }
      return db.salvarConfig(o.config || {});
    }
  };
  return db;
}
/** Junta a config salva com a padrão (campos novos da padrão aparecem sem apagar o que foi salvo). */
function mesclarConfig(padrao, salvo) {
  if (Array.isArray(padrao) || Array.isArray(salvo)) return salvo !== undefined ? salvo : padrao;
  if (typeof padrao !== 'object' || padrao === null) return salvo !== undefined ? salvo : padrao;
  const r = Object.assign({}, padrao);
  for (const k in salvo) r[k] = (k in padrao) ? mesclarConfig(padrao[k], salvo[k]) : salvo[k];
  return r;
}

/* ================== CLIENTES (o telefone é a chave) ================== */
function clientePorTelefone(db, tel) {
  const t = normalizarTelefone(tel);
  return t ? db.lista('clientes').find(c => c.telefone === t) || null : null;
}
function garantirCliente(db, { telefone, nome }) {
  const t = normalizarTelefone(telefone);
  const c = clientePorTelefone(db, t);
  if (c) {
    if (!c.nome && nome) { const r = db.salvar('clientes', Object.assign(c, { nome: nome.trim() })); return r.ok ? r.registro : c; }
    return c;
  }
  const novo = { telefone: t, nome: (nome || '').trim(), aniversario: '', obs: '', credito: 0 };
  let r = db.salvar('clientes', novo);
  // sem espaço: tenta liberar os comprovantes de atendimentos encerrados e grava de novo
  if (!r.ok && typeof limparComprovantes === 'function' && limparComprovantes(db)) r = db.salvar('clientes', novo);
  return r.ok ? r.registro : null; // null = não coube no navegador
}
