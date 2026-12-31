/* ================== REGRAS DA AGENDA ==================
   Funções puras: recebem os dados e devolvem a resposta, sem ler nem gravar nada. */

const SITUACOES_QUE_OCUPAM = ['solicitado', 'aguardando_sinal', 'confirmado', 'concluido'];

function duracaoServico(s, cab) {
  return (cab && cab.duracoes && cab.duracoes[s.id]) || s.duracao || 0;
}
function duracaoTotal(servicos, cab) {
  return servicos.reduce((t, s) => t + duracaoServico(s, cab), 0);
}
function valorTotal(servicos) {
  return Math.round(servicos.reduce((t, s) => t + Number(s.preco || 0), 0) * 100) / 100;
}

/** Por que não dá para marcar nesse dia (ou null se dá). `agora` = 'YYYY-MM-DDTHH:MM'. */
function motivoDiaFechado(data, config, cab, agora = agoraLocal()) {
  const r = config.regras;
  const hoje = agora.slice(0, 10);
  if (data < hoje) return 'Dia já passou';
  if ((r.diasFechados || []).includes(data)) return 'Barbearia fechada';
  const limite = r.agendaAte || somarDias(hoje, r.diasFrente || 30);
  if (data > limite) return 'Fora da agenda aberta';
  if (cab && (!cab.expediente || !cab.expediente[diaSemana(data)])) return 'Folga';
  return null;
}

function categoriaBloqueada(data, categoria, config) {
  return (config.regras.restricoes || []).some(r => r.data === data && r.categoria === categoria);
}
function categoriasBloqueadas(data, config) {
  return (config.regras.restricoes || []).filter(r => r.data === data).map(r => r.categoria);
}

/** Horário que o agendamento segura, ou null se não segura nenhum. */
function ocupacao(ag) {
  if (!ag) return null;
  if (ag.situacao === 'proposta' && ag.proposta)
    return { cabId: ag.proposta.cabId, inicio: ag.proposta.inicio, fim: ag.proposta.fim };
  if (!SITUACOES_QUE_OCUPAM.includes(ag.situacao)) return null;
  return { cabId: ag.cabId ?? ag.cabReserva, inicio: ag.inicio, fim: ag.fim };
}

const _sobrepoe = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;

function conflita({ cabId, inicio, fim, ignorarId }, agendamentos, bloqueios) {
  for (const ag of agendamentos || []) {
    if (ag.excluido || (ignorarId && ag.id === ignorarId)) continue;
    const o = ocupacao(ag);
    if (o && o.cabId === cabId && _sobrepoe(inicio, fim, o.inicio, o.fim)) return true;
  }
  for (const b of bloqueios || []) {
    if (b.excluido) continue;
    if (b.cabId === cabId && _sobrepoe(inicio, fim, b.inicio, b.fim)) return true;
  }
  return false;
}

/** O serviço inteiro cabe no expediente do dia, sem pegar o almoço? */
function cabeNoExpediente(data, inicioMin, duracao, cab) {
  const ex = cab && cab.expediente && cab.expediente[diaSemana(data)];
  if (!ex) return false;
  const fimMin = inicioMin + duracao;
  if (inicioMin < paraMin(ex.ini) || fimMin > paraMin(ex.fim)) return false;
  if (ex.almocoIni && ex.almocoFim && _sobrepoe(inicioMin, fimMin, paraMin(ex.almocoIni), paraMin(ex.almocoFim))) return false;
  return true;
}

function slotsLivres({ data, cab, duracao, agendamentos, bloqueios, config, agora = agoraLocal(), ignorarId, ignorarAntecedencia }) {
  if (!duracao || motivoDiaFechado(data, config, cab, agora)) return [];
  const ex = cab.expediente[diaSemana(data)];
  const grade = config.regras.grade || 15;
  const minimo = ignorarAntecedencia ? agora : somarMin(agora, config.regras.antecedenciaMin || 0);
  const r = [];
  for (let m = paraMin(ex.ini); m + duracao <= paraMin(ex.fim); m += grade) {
    if (!cabeNoExpediente(data, m, duracao, cab)) continue;
    const inicio = data + 'T' + deMin(m);
    if (inicio < minimo) continue;
    if (conflita({ cabId: cab.id, inicio, fim: somarMin(inicio, duracao), ignorarId }, agendamentos, bloqueios)) continue;
    r.push(deMin(m));
  }
  return r;
}

/** Horários em que pelo menos um cabeleireiro que faz todos os serviços está livre. */
function slotsSemPreferencia({ data, cabs, servicos, agendamentos, bloqueios, config, agora, ignorarId }) {
  const mapa = {};
  for (const cab of cabs) {
    if (!cab.ativo && cab.ativo !== undefined) continue;
    if (cab.servicos && !servicos.every(s => cab.servicos.includes(s.id))) continue;
    const livres = slotsLivres({ data, cab, duracao: duracaoTotal(servicos, cab), agendamentos, bloqueios, config, agora, ignorarId });
    for (const h of livres) (mapa[h] = mapa[h] || []).push(cab.id);
  }
  return Object.keys(mapa).sort().map(hora => ({ hora, cabIds: mapa[hora] }));
}

function validarMarcacao({ data, hora, cab, servicos, agendamentos, bloqueios, config, agora = agoraLocal(), ignorarId, ignorarAntecedencia }) {
  if (!cab) return { ok: false, erro: 'Escolha o cabeleireiro' };
  if (!servicos || !servicos.length) return { ok: false, erro: 'Escolha pelo menos um serviço' };
  const motivo = motivoDiaFechado(data, config, cab, agora);
  if (motivo) return { ok: false, erro: motivo };
  const bloqueada = servicos.find(s => categoriaBloqueada(data, s.categoria, config));
  if (bloqueada) return { ok: false, erro: bloqueada.categoria + ' não são feitas neste dia' };
  if (cab.servicos && !servicos.every(s => cab.servicos.includes(s.id)))
    return { ok: false, erro: cab.nome + ' não faz um dos serviços escolhidos' };
  const duracao = duracaoTotal(servicos, cab);
  if (!cabeNoExpediente(data, paraMin(hora), duracao, cab)) return { ok: false, erro: 'Fora do expediente' };
  const inicio = data + 'T' + hora;
  const minimo = ignorarAntecedencia ? agora : somarMin(agora, config.regras.antecedenciaMin || 0);
  if (inicio < minimo) return { ok: false, erro: 'Esse horário já passou ou está muito em cima da hora' };
  const fim = somarMin(inicio, duracao);
  if (conflita({ cabId: cab.id, inicio, fim, ignorarId }, agendamentos, bloqueios)) return { ok: false, erro: 'Horário ocupado' };
  return { ok: true, inicio, fim, duracao };
}

/** Valor que o cliente paga antes para garantir o horário. */
function calcularSinal(servicos, pagamento, config) {
  const total = valorTotal(servicos);
  if (pagamento === 'ato') return 0;
  if (pagamento === 'total') return total;
  const r = config.regras;
  let v = 0;
  if (r.sinalModo === 'corte') {
    v = Math.max(0, ...servicos.map(s => s.contaComoCorte ? Number(s.preco) : Number(s.sinalProprio || 0)));
  } else if (r.sinalModo === 'pct') {
    v = total * Number(r.sinalValor || 0) / 100;
  } else if (r.sinalModo === 'fixo') {
    v = Number(r.sinalValor || 0);
  }
  return Math.round(Math.min(v, total) * 100) / 100;
}

/** Regra das 48h: se o cliente desistir agora, perde o sinal? */
function avaliarDesistencia(ag, agora, config) {
  const horasAntes = diffMin(agora, ag.inicio) / 60;
  const pago = (ag.sinal && ag.sinal.pago) || 0;
  return { horasAntes, perdeSinal: pago > 0 && horasAntes < config.regras.horasDesistencia };
}
