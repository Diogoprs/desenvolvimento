import test from 'node:test';
import assert from 'node:assert/strict';
import { codigoPix, crc16 } from './pix.mjs';
import { matriz, qrSvg } from './qrcode.mjs';

const dados = { chave: 'pix@exemplo.test', nome: 'Loja São José', cidade: 'São Paulo', valor: 25, identificador: 'PEDIDO001' };

test('o CRC bate com o valor de referência do algoritmo', () => assert.equal(crc16('123456789'), '29B1'));

test('monta o código com valor, textos sem acento e CRC no fim', () => {
  const pix = codigoPix(dados);
  assert.match(pix, /540525\.00/);
  assert.match(pix, /5913Loja Sao Jose6009Sao Paulo/);
  assert.equal(pix.slice(-4), crc16(pix.slice(0, -4)));
});

test('recusa valor zerado e identificador inválido', () => {
  assert.throws(() => codigoPix({ ...dados, valor: 0 }), /maior que zero/);
  assert.throws(() => codigoPix({ ...dados, identificador: 'pedido 1' }), /Identificador/);
});

test('o QR code cresce com o texto e recusa texto longo demais', () => {
  assert.equal(matriz('oi').length, 21);
  assert.ok(matriz(codigoPix(dados)).length > 21);
  assert.throws(() => matriz('x'.repeat(500)), /longo demais/);
  assert.match(qrSvg('oi'), /^<svg /);
});
