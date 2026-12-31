import test from 'node:test';
import assert from 'node:assert/strict';
import { combinar, comparar } from './combinar.mjs';

const vaga = { area: 'dados', titulo: 'Engenheiro de Dados', descricao: 'Migração para Databricks', palavras: ['PySpark', 'C#'], niveis: ['Sênior'], contratos: ['PJ'], modalidades: ['Remoto'], disponibilidade: 'Até 30 dias' };
const pessoa = { id: 1, area: 'dados', palavras: ['pyspark', 'DATABRICKS', 'Java'], niveis: ['Sênior'], contratos: ['PJ', 'CLT'], modalidades: ['Remoto'], disponibilidade: 'Imediata' };

test('explica por que combinou, sem ligar para maiúsculas', () => {
  assert.deepEqual(comparar(vaga, pessoa), { id: 1, motivos: ['nível', 'contrato', 'local de trabalho', 'disponibilidade'], palavras: ['pyspark', 'DATABRICKS'], pontos: 8 });
});
test('área e contrato são obrigatórios', () => {
  assert.equal(comparar(vaga, { ...pessoa, area: 'suporte' }), null);
  assert.equal(comparar(vaga, { ...pessoa, contratos: ['CLT'] }), null);
});
test('sem nível e sem palavra em comum, não combina', () => {
  assert.equal(comparar(vaga, { ...pessoa, niveis: ['Júnior'], palavras: ['Java'] }), null);
});
test('compara palavras inteiras', () => {
  assert.deepEqual(comparar(vaga, { ...pessoa, palavras: ['C', 'Dado', 'c#', ' '] }).palavras, ['c#']);
});
test('mostra primeiro quem mais combina', () => {
  const outra = { ...pessoa, id: 2, palavras: [], disponibilidade: 'Mais de 30 dias' };
  assert.deepEqual(combinar(vaga, [outra, pessoa]).map((m) => m.id), [1, 2]);
});
