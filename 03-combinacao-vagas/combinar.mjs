// Compara vagas e candidatos campo a campo e explica o motivo. É uma sugestão de leitura, não uma decisão.
export const PRAZOS = ['Imediata', 'Até 15 dias', 'Até 30 dias', 'Mais de 30 dias'];

const simples = (t) => ` ${String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').trim()} `;
const comum = (a, b) => a.some((x) => b.includes(x));

// Área e contrato são obrigatórios. Depois, precisa combinar no nível ou em alguma palavra-chave.
export function comparar(vaga, candidato) {
  if (candidato.area !== vaga.area || !comum(vaga.contratos, candidato.contratos)) return null;
  const chaves = vaga.palavras.map(simples);
  const textoDaVaga = simples(`${vaga.titulo} ${vaga.descricao}`);
  const palavras = candidato.palavras.filter((p) => simples(p).trim() && (chaves.includes(simples(p)) || textoDaVaga.includes(simples(p))));
  const nivel = comum(vaga.niveis, candidato.niveis);
  if (!nivel && !palavras.length) return null;

  const local = comum(vaga.modalidades, candidato.modalidades);
  const prazo = PRAZOS.includes(candidato.disponibilidade) && PRAZOS.indexOf(candidato.disponibilidade) <= PRAZOS.indexOf(vaga.disponibilidade);
  const motivos = [nivel && 'nível', 'contrato', local && 'local de trabalho', prazo && 'disponibilidade'].filter(Boolean);
  const pontos = (nivel ? 3 : 0) + (local ? 2 : 0) + (prazo ? 1 : 0) + Math.min(palavras.length, 5);
  return { id: candidato.id, motivos, palavras, pontos };
}

export const combinar = (vaga, candidatos, maximo = 50) => candidatos
  .map((c) => comparar(vaga, c)).filter(Boolean)
  .sort((a, b) => b.pontos - a.pontos).slice(0, maximo);
