import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chaveProduto } from '../scripts/chave-produto.mjs';

test('produto com EAN usa o EAN', () => {
  assert.equal(chaveProduto({ ean: '7896264671048', descricao: 'MAC SEMOLA' }), '7896264671048');
});

test('granel usa descrição normalizada sem sufixos de peso', () => {
  assert.equal(chaveProduto({ descricao: 'CABECA TAMBAQUI AGRANEL' }), 'd:cabeca tambaqui');
  assert.equal(chaveProduto({ descricao: 'TOMATE' }), chaveProduto({ descricao: 'Tomate KG' }));
  assert.equal(chaveProduto({ descricao: 'PIMENTA DE CHEIRO A GRANEL' }), 'd:pimenta de cheiro');
  assert.equal(chaveProduto({ ean: '', descricao: 'ALFACE UND' }), 'd:alface');
});
