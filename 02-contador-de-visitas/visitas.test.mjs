import test from 'node:test';
import assert from 'node:assert/strict';
import { lerOrigem, lerVisita } from './visitas.mjs';

const site = { paginas: ['/', '/contato/'], site: 'www.exemplo.test' };
const visita = { pagina: '/', origem: 'https://www.google.com/', entrada: true, navegador: 'Mozilla/5.0' };

test('reconhece de onde a visita veio', () => {
  assert.equal(lerOrigem('https://www.google.com.br/busca', 'x'), 'Google');
  assert.equal(lerOrigem('https://lnkd.in/abc', 'x'), 'LinkedIn');
  assert.equal(lerOrigem('https://naolinkedin.com/', 'x'), 'Outros sites');
  assert.equal(lerOrigem('texto qualquer', 'x'), 'Outros sites');
  assert.equal(lerOrigem('', 'x'), 'Direto');
});
test('separa a chegada ao site da navegação interna', () => {
  assert.deepEqual(lerVisita(visita, site), { pagina: '/', origem: 'Google', entrada: true });
  assert.equal(lerVisita({ ...visita, entrada: false }, site).origem, 'Navegação');
});
test('não conta robô, navegador vazio nem página desconhecida', () => {
  assert.equal(lerVisita({ ...visita, navegador: 'Googlebot/2.1' }, site), null);
  assert.equal(lerVisita({ ...visita, navegador: undefined }, site), null);
  assert.equal(lerVisita({ ...visita, pagina: '/outra/' }, site), null);
});
