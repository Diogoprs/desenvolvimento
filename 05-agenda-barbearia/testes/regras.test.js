(() => {
  const agora = '2026-12-01T08:00';
  const base = () => {
    const f = fx();
    return Object.assign(f, {
      degrade: f.sv('Corte degradê'), sobrancelha: f.sv('Sobrancelha'),
      comboBarba: f.sv('Corte + sobrancelha e barba'), progressiva: f.sv('Corte + progressiva')
    });
  };

  teste('dia fechado e folga', () => {
    const { cfg, cab } = base();
    igual(motivoDiaFechado('2026-12-25', cfg, cab, agora), 'Barbearia fechada');
    igual(motivoDiaFechado('2026-12-06', cfg, cab, agora), 'Folga'); // domingo
    igual(motivoDiaFechado('2026-12-02', cfg, cab, agora), null);
    igual(motivoDiaFechado('2026-11-30', cfg, cab, agora), 'Dia já passou');
    igual(motivoDiaFechado('2027-01-20', cfg, cab, agora), 'Fora da agenda aberta');
  });
  teste('agendaAte limita os dias', () => {
    const { cfg, cab } = base();
    cfg.regras.agendaAte = '2026-12-10';
    igual(motivoDiaFechado('2026-12-11', cfg, cab, agora), 'Fora da agenda aberta');
    igual(motivoDiaFechado('2026-12-10', cfg, cab, agora), null);
  });
  teste('química bloqueada em 23/12', () => {
    const { cfg, cab, progressiva } = base();
    verdade(categoriaBloqueada('2026-12-23', 'Químicas', cfg));
    verdade(!categoriaBloqueada('2026-12-23', 'Serviços', cfg));
    igual(validarMarcacao({ data: '2026-12-23', hora: '09:00', cab, servicos: [progressiva], agendamentos: [], bloqueios: [], config: cfg, agora }).erro, 'Químicas não são feitas neste dia');
  });
  teste('validarMarcacao: dia fechado, fora do expediente, ocupado e ok', () => {
    const { cfg, cab, degrade } = base();
    const v = (data, hora, ags = []) => validarMarcacao({ data, hora, cab, servicos: [degrade], agendamentos: ags, bloqueios: [], config: cfg, agora });
    igual(v('2026-12-25', '10:00').erro, 'Barbearia fechada');
    igual(v('2026-12-02', '18:30').erro, 'Fora do expediente');
    igual(v('2026-12-02', '11:40').erro, 'Fora do expediente'); // atravessa o almoço
    const ag = { situacao: 'confirmado', cabId: cab.id, inicio: '2026-12-02T10:00', fim: '2026-12-02T10:40' };
    igual(v('2026-12-02', '10:15', [ag]).erro, 'Horário ocupado');
    igual(v('2026-12-02', '10:40', [ag]).ok, true);
  });
  teste('slotsLivres não atravessa almoço nem fim', () => {
    const { cfg, cab } = base();
    const s = slotsLivres({ data: '2026-12-02', cab, duracao: 180, agendamentos: [], bloqueios: [], config: cfg, agora });
    verdade(s.includes('09:00')); verdade(!s.includes('09:15')); verdade(!s.includes('10:00'));
    verdade(s.includes('13:00')); verdade(s.includes('16:00')); verdade(!s.includes('16:15'));
  });
  teste('solicitado segura o horário', () => {
    const { cfg, cab } = base();
    const ag = { situacao: 'solicitado', cabId: cab.id, inicio: '2026-12-02T09:00', fim: '2026-12-02T09:40' };
    const s = slotsLivres({ data: '2026-12-02', cab, duracao: 40, agendamentos: [ag], bloqueios: [], config: cfg, agora });
    verdade(!s.includes('09:00')); verdade(!s.includes('09:15')); verdade(s.includes('09:45'));
  });
  teste('pedido sem preferência segura pelo cabReserva', () => {
    const { cfg, cab } = base();
    const ag = { situacao: 'solicitado', cabId: null, cabReserva: cab.id, inicio: '2026-12-02T09:00', fim: '2026-12-02T09:40' };
    const s = slotsLivres({ data: '2026-12-02', cab, duracao: 40, agendamentos: [ag], bloqueios: [], config: cfg, agora });
    verdade(!s.includes('09:00'));
  });
  teste('proposta segura o horário proposto e não o antigo', () => {
    const { cfg, cab } = base();
    const ag = { situacao: 'proposta', cabId: cab.id, inicio: '2026-12-02T09:00', fim: '2026-12-02T09:40', proposta: { cabId: cab.id, inicio: '2026-12-02T14:00', fim: '2026-12-02T14:40' } };
    const s = slotsLivres({ data: '2026-12-02', cab, duracao: 40, agendamentos: [ag], bloqueios: [], config: cfg, agora });
    verdade(s.includes('09:00')); verdade(!s.includes('14:00'));
  });
  teste('bloqueio e outro cabeleireiro', () => {
    const { cfg, cab } = base();
    const bl = [{ cabId: cab.id, inicio: '2026-12-02T15:00', fim: '2026-12-02T16:00' }];
    const ags = [{ situacao: 'confirmado', cabId: 'outro', inicio: '2026-12-02T09:00', fim: '2026-12-02T10:00' }];
    const s = slotsLivres({ data: '2026-12-02', cab, duracao: 30, agendamentos: ags, bloqueios: bl, config: cfg, agora });
    verdade(s.includes('09:00')); verdade(!s.includes('15:00')); verdade(!s.includes('14:45')); verdade(s.includes('16:00'));
  });
  teste('cancelado e recusado liberam', () => {
    igual(ocupacao({ situacao: 'cancelado', inicio: 'a', fim: 'b' }), null);
    igual(ocupacao({ situacao: 'recusado', inicio: 'a', fim: 'b' }), null);
    igual(ocupacao({ situacao: 'faltou', inicio: 'a', fim: 'b' }), null);
  });
  teste('antecedência mínima no dia de hoje', () => {
    const { cfg, cab } = base();
    const s = slotsLivres({ data: '2026-12-02', cab, duracao: 30, agendamentos: [], bloqueios: [], config: cfg, agora: '2026-12-02T09:20' });
    verdade(!s.includes('10:15')); verdade(s.includes('10:30'));
  });
  teste('duração própria do cabeleireiro', () => {
    const { cab, degrade, sobrancelha } = base();
    igual(duracaoTotal([degrade, sobrancelha], cab), 50);
    cab.duracoes = { [degrade.id]: 30 };
    igual(duracaoTotal([degrade, sobrancelha], cab), 40);
  });
  teste('slotsSemPreferencia junta cabeleireiros', () => {
    const { cfg, cab, degrade } = base();
    const cab2 = Object.assign(clonar(cab), { id: 'c2', nome: 'Outro' });
    const ags = [{ situacao: 'confirmado', cabId: cab.id, inicio: '2026-12-02T09:00', fim: '2026-12-02T09:40' }];
    const s = slotsSemPreferencia({ data: '2026-12-02', cabs: [cab, cab2], servicos: [degrade], agendamentos: ags, bloqueios: [], config: cfg, agora });
    igual(s.find(x => x.hora === '09:00').cabIds, ['c2']);
    igual(s.find(x => x.hora === '10:00').cabIds, [cab.id, 'c2']);
  });
  teste('calcularSinal', () => {
    const { cfg, degrade, sobrancelha, comboBarba } = base();
    igual(calcularSinal([degrade], 'sinal', cfg), 45);
    igual(calcularSinal([degrade, sobrancelha], 'sinal', cfg), 45);
    igual(calcularSinal([comboBarba], 'sinal', cfg), 45);
    igual(calcularSinal([degrade], 'ato', cfg), 0);
    igual(calcularSinal([degrade, sobrancelha], 'total', cfg), 55);
    igual(calcularSinal([sobrancelha], 'sinal', cfg), 0);
    cfg.regras.sinalModo = 'pct'; cfg.regras.sinalValor = 50;
    igual(calcularSinal([degrade, sobrancelha], 'sinal', cfg), 27.5);
    cfg.regras.sinalModo = 'fixo'; cfg.regras.sinalValor = 20;
    igual(calcularSinal([sobrancelha], 'sinal', cfg), 10); // nunca maior que o total
    cfg.regras.sinalModo = 'nenhum';
    igual(calcularSinal([degrade], 'sinal', cfg), 0);
  });
  teste('48h', () => {
    const { cfg } = base();
    const ag = { inicio: '2026-12-03T10:00', sinal: { pago: 45 } };
    igual(avaliarDesistencia(ag, '2026-12-01T09:00', cfg).perdeSinal, false);
    igual(avaliarDesistencia(ag, '2026-12-01T11:00', cfg).perdeSinal, true);
    igual(avaliarDesistencia({ inicio: '2026-12-03T10:00', sinal: { pago: 0 } }, '2026-12-03T09:00', cfg).perdeSinal, false);
  });
})();
