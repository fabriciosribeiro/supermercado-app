import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passosTutorial, comprasDoMes, idasDoHistorico } from '../app/logica.js';

test('tutorial do link da casa termina explicando o Histórico', () => {
  const p = passosTutorial({ completa: true });
  assert.ok(p.length >= 4);
  assert.match(p.at(-1).titulo, /Histórico/);
  for (const passo of p) assert.ok(passo.titulo && passo.texto);
});

test('tutorial do visitante não fala do Histórico, que ele não vê', () => {
  const p = passosTutorial({ completa: false });
  assert.ok(!p.some(x => /Histórico/.test(x.titulo + x.texto)));
  assert.equal(p.length, passosTutorial({ completa: true }).length - 1);
});

test('comprasDoMes traz só as compras daquele mês, mais recentes primeiro', () => {
  const lojas = [{ loja_id: 'a', nome: 'Loja A' }, { loja_id: 'b', nome: 'Loja B' }];
  const idas = idasDoHistorico([], [
    { cupom_id: 'C1', loja_id: 'a', data: '2026-12-01', total: 50 },
    { cupom_id: 'C2', loja_id: 'b', data: '2026-11-21', total: 20 },
    { cupom_id: 'C3', loja_id: 'b', data: '2026-12-03', total: 30 },
  ], [], [], lojas);
  assert.deepEqual(comprasDoMes(idas, '2026-12').map(i => [i.dia, i.loja_nome, i.valor]),
    [['2026-12-03', 'Loja B', 30], ['2026-12-01', 'Loja A', 50]]);
  assert.deepEqual(comprasDoMes(idas, '2026-10'), []);
});

test('primeira tela avisa que é versão de teste', () => {
  for (const completa of [true, false]) {
    const [p] = passosTutorial({ completa });
    assert.match(p.titulo + p.texto, /versão de teste/i);
  }
});
