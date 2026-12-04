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
