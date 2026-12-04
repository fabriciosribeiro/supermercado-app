import { test } from 'node:test';
import assert from 'node:assert/strict';
import { montarLinhas } from '../scripts/nuvem-linhas.mjs';

const item = { foto_id: 'f1', loja_id: 'rufino_tancredo', data: '2026-12-11', origem: 'placa',
  descricao: 'COXA FGO SADIA KG', ean: null, preco: 12.99, unidade: 'KG', cupom_id: null,
  nome: 'Coxa de frango Sadia', categoria: 'Coxa de frango', marca: 'Sadia' };

test('montarLinhas gera produto pela chave e preço com ref única por foto', () => {
  const { produtos, precos } = montarLinhas({ itens: [item, { ...item, descricao: 'ASA FGO KG', nome: 'Asa', categoria: 'Asa de frango', preco: 9.99 }] });
  assert.deepEqual(produtos.map(p => p.produto_id), ['d:coxa fgo sadia', 'd:asa fgo']);
  assert.equal(produtos[0].ean, null);
  assert.deepEqual(precos.map(p => p.ref), ['N-f1-0', 'N-f1-1']);
  assert.equal(precos[0].descricao_original, 'COXA FGO SADIA KG');
});

test('montarLinhas usa EAN quando houver e não repete produto', () => {
  const e = { ...item, ean: '7891234567890' };
  const { produtos, precos } = montarLinhas({ itens: [e, { ...e, foto_id: 'f2' }] });
  assert.equal(produtos.length, 1);
  assert.equal(produtos[0].produto_id, '7891234567890');
  assert.equal(precos[1].ref, 'N-f2-0');
});

test('montarLinhas recusa item sem categoria ou com unidade inválida', () => {
  assert.throws(() => montarLinhas({ itens: [{ ...item, categoria: '' }] }), /categoria/);
  assert.throws(() => montarLinhas({ itens: [{ ...item, unidade: 'G' }] }), /unidade/);
});

import { montarCupons } from '../scripts/nuvem-linhas.mjs';

const cupom = { cupom_id: 'C-rufino_tancredo-00264666', foto_id: 'f1', loja_id: 'rufino_tancredo', data: '2026-12-04', total: 497.59, numero: '00264666' };

test('montarCupons marca repetido pelo número', () => {
  const r = montarCupons([cupom], [{ cupom_id: 'C10', loja_id: 'rufino_tancredo', data: '2026-12-04', total: 497.59, numero: '00264666' }], []);
  assert.deepEqual(r.novos, []);
  assert.deepEqual(r.repetidos, [cupom.cupom_id]);
});

test('montarCupons marca repetido por loja+data+total quando não há número', () => {
  const semNumero = { ...cupom, numero: null };
  const r = montarCupons([semNumero, { ...semNumero, cupom_id: 'C-x-2', foto_id: 'f2' }], [], []);
  assert.equal(r.novos.length, 1);
  assert.deepEqual(r.repetidos, ['C-x-2']);
});

test('montarCupons copia enviado_por da foto e aceita cupom diferente', () => {
  const r = montarCupons([cupom], [{ cupom_id: 'C9', loja_id: 'rufino_tancredo', data: '2026-12-04', total: 10, numero: '1' }], [{ id: 'f1', enviado_por: 'Ana' }]);
  assert.equal(r.novos.length, 1);
  assert.equal(r.novos[0].enviado_por, 'Ana');
  assert.equal(r.novos[0].numero, '00264666');
});

test('montarLinhas descarta itens de cupom repetido', () => {
  const c = { ...item, origem: 'cupom', cupom_id: 'C-dup' };
  const { precos } = montarLinhas({ itens: [c, { ...item, cupom_id: 'C-ok', origem: 'cupom', descricao: 'ASA FGO KG' }] }, ['C-dup']);
  assert.deepEqual(precos.map(p => p.cupom_id), ['C-ok']);
});
