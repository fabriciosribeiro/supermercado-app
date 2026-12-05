import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nomesNovos, mensagemAviso } from '../scripts/aviso.mjs';

test('nomesNovos ignora caixa e acento e não repete', () => {
  assert.deepEqual(nomesNovos(['fabricio', 'Ana', 'ana', ' Fabrício '], ['Fabrício']), ['Ana']);
});

test('mensagemAviso devolve null sem novidades', () => {
  assert.equal(mensagemAviso({ resumo: '', novos: [], totalPessoas: 2 }), null);
  assert.equal(mensagemAviso({ resumo: '  \n', novos: [], totalPessoas: 2 }), null);
});

test('mensagemAviso lista novos e total de pessoas', () => {
  const m = mensagemAviso({ resumo: '', novos: ['Ana', 'Bia'], totalPessoas: 4 });
  assert.match(m, /^🛒 Lista da casa/);
  assert.match(m, /Ana, Bia/);
  assert.match(m, /4 pessoas/);
});

test('mensagemAviso traz o resumo das fotos', () => {
  const m = mensagemAviso({ resumo: '3 fotos processadas', novos: [], totalPessoas: 2 });
  assert.match(m, /3 fotos processadas/);
  assert.doesNotMatch(m, /pessoas/);
});

test('mensagemAviso diz quem enviou as fotos, com a quantidade de cada um', () => {
  const m = mensagemAviso({ resumo: '3 fotos processadas', novos: [], totalPessoas: 2, enviadores: ['Ana', 'Fabrício', 'ana', 'Ana'] });
  assert.match(m, /Fotos enviadas por: Ana \(3\), Fabrício \(1\)/);
});

test('mensagemAviso sem fotos não fala de quem enviou', () => {
  const m = mensagemAviso({ resumo: '', novos: ['Bia'], totalPessoas: 3, enviadores: [] });
  assert.doesNotMatch(m, /enviadas por/);
});
