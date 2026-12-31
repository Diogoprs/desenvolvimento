/* ================== DADOS INICIAIS (Barbearia Rafael Souza) ==================
   Tabela de preços e regras de exemplo.
   As durações são uma estimativa inicial: cada cabeleireiro ajusta as suas. */
const CONFIG_PADRAO = {
  estabelecimento: {
    nome: 'Barbearia Rafael Souza', slogan: '', whats: '', pix: '', endereco: '', logo: '',
    cores: { fundo: '#141414', destaque: '#C8102E', dourado: '#D4A017', texto: '#FFFFFF' }
  },
  linkAgendamento: '',
  regras: {
    sinalModo: 'corte', sinalValor: 0,
    horasDesistencia: 48, prazoSinalHoras: 2, antecedenciaMin: 60,
    diasFrente: 30, agendaAte: null,
    diasFechados: ['2026-12-25', '2027-01-01'],
    restricoes: [
      { data: '2026-12-23', categoria: 'Químicas' },
      { data: '2026-12-24', categoria: 'Químicas' },
      { data: '2026-12-31', categoria: 'Químicas' }
    ],
    prazoConfirmacaoMin: 40, avisoConfirmacaoMin: 120, alertaPedidoHoras: 2,
    formasPagamento: { sinal: true, total: true, ato: true },
    pagamentoPadraoFila: 'sinal',
    grade: 15
  },
  mensagens: {},
  posts: {},
  perfis: {}
};

const CATEGORIAS = ['Serviços', 'Combos', 'Químicas'];

// [nome, categoria, preço, duração em minutos, conta como corte, sinal próprio]
const SERVICOS_INICIAIS = [
  ['Corte 1 pente em tudo', 'Serviços', 35, 30, true, null],
  ['Corte degradê', 'Serviços', 45, 40, true, null],
  ['Corte só na tesoura', 'Serviços', 40, 40, true, null],
  ['Barba desenhada', 'Serviços', 35, 30, false, null],
  ['Cavanhaque', 'Serviços', 25, 20, false, null],
  ['Raspar toda a barba', 'Serviços', 20, 20, false, null],
  ['Pezinho', 'Serviços', 10, 10, false, null],
  ['Sobrancelha', 'Serviços', 10, 10, false, null],
  ['Pigmentação artificial', 'Serviços', 5, 10, false, null],
  ['Pigmentação perfil c/ tinta', 'Serviços', 15, 20, false, null],
  ['Pigmentação barba c/ tinta', 'Serviços', 15, 20, false, null],
  ['Penteado', 'Serviços', 25, 15, false, null],
  ['Hidratação', 'Serviços', 25, 30, false, null],
  ['Limpeza de pele', 'Serviços', 30, 40, false, null],
  ['Epilação de nariz/orelha', 'Serviços', 25, 15, false, null],
  ['Corte + sobrancelha', 'Combos', 50, 45, false, 45],
  ['Corte + sobrancelha e bigode', 'Combos', 60, 50, false, 45],
  ['Corte + sobrancelha e cavanhaque', 'Combos', 70, 55, false, 45],
  ['Corte + sobrancelha e barba', 'Combos', 80, 60, false, 45],
  ['Corte + pigmentação', 'Químicas', 80, 60, false, 45],
  ['Corte + relaxamento', 'Químicas', 75, 90, false, 45],
  ['Corte + luzes / reflexos', 'Químicas', 110, 150, false, 45],
  ['Corte + luzes calculadas', 'Químicas', 100, 150, false, 45],
  ['Corte + nevou / platinado', 'Químicas', 150, 180, false, 45],
  ['Corte + reconstrução do nevou', 'Químicas', 80, 90, false, 45],
  ['Corte + colorir o cabelo', 'Químicas', 80, 90, false, 45],
  ['Corte + botox', 'Químicas', 120, 120, false, 45],
  ['Corte + luzes + progressiva', 'Químicas', 230, 240, false, 45],
  ['Corte + progressiva', 'Químicas', 150, 150, false, 45]
];

const EXPEDIENTE_PADRAO = (() => {
  const dia = { ini: '09:00', fim: '19:00', almocoIni: '12:00', almocoFim: '13:00' };
  return { 0: null, 1: null, 2: { ...dia }, 3: { ...dia }, 4: { ...dia }, 5: { ...dia }, 6: { ...dia } };
})();

/** Preenche a barbearia na primeira vez (não faz nada se já houver serviços). */
function semear(db) {
  if (db.lista('servicos').length) return false;
  const ids = SERVICOS_INICIAIS.map(([nome, categoria, preco, duracao, contaComoCorte, sinalProprio], ordem) =>
    db.salvar('servicos', { nome, categoria, preco, duracao, ativo: true, contaComoCorte, sinalProprio, ordem }).registro.id);
  const cab = db.salvar('cabeleireiros', {
    nome: 'Rafael Souza', whats: '', foto: '', ativo: true, servicos: ids, comissao: 0,
    expediente: clonar(EXPEDIENTE_PADRAO), duracoes: {}
  }).registro;
  const cfg = db.config();
  cfg.perfis = { rafael: { nome: 'Rafael Souza', tipo: 'proprietario', pin: '', cabId: cab.id, telas: {} } };
  db.salvarConfig(cfg);
  return true;
}
