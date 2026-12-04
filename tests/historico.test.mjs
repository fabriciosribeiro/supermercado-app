import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diaManaus, estouValido, lojaProxima, idasDoHistorico, gastoPorMes, frequentes, seriePrecos } from '../app/logica.js';

const lojas = [
  { loja_id: 'a', nome: 'Loja A', lat: -3.0736, lng: -60.0078 },
  { loja_id: 'b', nome: 'Loja B', lat: -3.0648, lng: -60.0014 },
];
const produtos = [
  { produto_id: 'm1', nome: 'Macarrão Parafuso Estrela', categoria: 'Macarrão' },
  { produto_id: 'm2', nome: 'Macarrão Instantâneo Nissin', categoria: 'Macarrão' },
  { produto_id: 'p1', nome: 'Pão Francês', categoria: 'Pão' },
  { produto_id: 'p2', nome: 'Pão de Forma Brothers', categoria: 'Pão' },
];
const precos = [
  { produto_id: 'm1', loja_id: 'a', data: '2026-09-16', preco: 6.29, unidade: 'UN', origem: 'cupom' },
  { produto_id: 'm1', loja_id: 'a', data: '2026-10-30', preco: 5.99, unidade: 'UN', origem: 'cupom' },
  { produto_id: 'm2', loja_id: 'b', data: '2026-11-21', preco: 2.29, unidade: 'UN', origem: 'cupom' },
  { produto_id: 'm2', loja_id: 'a', data: '2026-10-30', preco: 2.49, unidade: 'UN', origem: 'placa' },
  { produto_id: 'p1', loja_id: 'b', data: '2026-11-04', preco: 14.99, unidade: 'KG', origem: 'cupom' },
  { produto_id: 'p2', loja_id: 'a', data: '2026-10-02', preco: 8.5, unidade: 'UN', origem: 'cupom' },
];
const pego = (texto, pego_em, loja_id, extra = {}) => ({ id: texto + pego_em, texto, pego_por: 'x', pego_em, loja_id, ...extra });

test('diaManaus usa UTC−4', () => {
  assert.equal(diaManaus('2026-12-04T03:30:00Z'), '2026-12-03');
  assert.equal(diaManaus('2026-12-04T15:00:00Z'), '2026-12-04');
});

test('estouValido expira em 3 h', () => {
  const agora = Date.parse('2026-12-04T15:00:00Z');
  assert.equal(estouValido(agora - 2.9 * 3600e3, agora), true);
  assert.equal(estouValido(agora - 3.1 * 3600e3, agora), false);
  assert.equal(estouValido(null, agora), false);
});

test('lojaProxima respeita 300 m', () => {
  assert.equal(lojaProxima({ lat: -3.0727, lng: -60.0078 }, lojas), 'a'); // ~100 m
  assert.equal(lojaProxima({ lat: -3.0826, lng: -60.0078 }, lojas), null); // ~1 km
  assert.equal(lojaProxima({ lat: -3.0727, lng: -60.0078 }, [{ loja_id: 'z', nome: 'Z' }]), null); // loja sem coordenada
});

test('idasDoHistorico agrupa por dia de Manaus e loja', () => {
  const idas = idasDoHistorico([
    pego('Macarrão', '2026-12-04T03:30:00Z', 'a', { categoria: 'Macarrão' }),
    pego('Macarrão', '2026-12-04T15:00:00Z', 'a', { categoria: 'Macarrão' }),
  ], [], produtos, precos, lojas);
  assert.deepEqual(idas.map(i => i.dia), ['2026-12-04', '2026-12-03']);
});

test('idasDoHistorico ignora itens não pegos ou sem pego_em', () => {
  const idas = idasDoHistorico([
    { id: '1', texto: 'Macarrão', pego_por: null, pego_em: null },
    { id: '2', texto: 'Macarrão', pego_por: 'x', pego_em: null },
  ], [], produtos, precos, lojas);
  assert.equal(idas.length, 0);
});

test('idasDoHistorico estima com o preço da loja da ida', () => {
  const [ida] = idasDoHistorico([pego('Macarrão Parafuso', '2026-12-04T15:00:00Z', 'a', { produto_id: 'm1' })], [], produtos, precos, lojas);
  assert.equal(ida.valor, 5.99);
  assert.equal(ida.estimado, true);
  assert.equal(ida.loja_nome, 'Loja A');
});

test('idasDoHistorico sem preço na loja usa o mais barato geral', () => {
  const [ida] = idasDoHistorico([pego('Macarrão Nissin', '2026-12-04T15:00:00Z', null, { produto_id: 'm2' })], [], produtos, precos, lojas);
  assert.equal(ida.valor, 2.29);
  assert.equal(ida.loja_id, null);
});

test('item sem preço conta como sem_valor', () => {
  const [ida] = idasDoHistorico([pego('Detergente', '2026-12-04T15:00:00Z', 'a')], [], produtos, precos, lojas);
  assert.equal(ida.valor, 0);
  assert.equal(ida.sem_valor, 1);
});

test('cupom cobre todas as idas do dia (regra A)', () => {
  const idas = idasDoHistorico([
    pego('Macarrão', '2026-12-04T15:00:00Z', null, { categoria: 'Macarrão' }),
    pego('Pão de forma', '2026-12-04T16:00:00Z', 'b', { produto_id: 'p2' }),
  ], [{ cupom_id: 'C1', loja_id: 'a', data: '2026-12-04', total: 100 }], produtos, precos, lojas);
  const doDia = idas.filter(i => i.dia === '2026-12-04');
  assert.equal(doDia.reduce((s, i) => s + i.valor, 0), 100);
  assert.ok(doDia.every(i => !i.estimado));
  assert.equal(doDia.filter(i => i.coberta_por_cupom).length, 2);
  assert.equal(doDia.find(i => i.loja_id === 'a').cupons.length, 1);
});

test('cupom sem ida vira ida só com cupom', () => {
  const idas = idasDoHistorico([], [{ cupom_id: 'C1', loja_id: 'b', data: '2026-11-21', total: '137.06' }], produtos, precos, lojas);
  assert.equal(idas.length, 1);
  assert.equal(idas[0].valor, 137.06);
  assert.equal(idas[0].itens.length, 0);
  assert.equal(idas[0].estimado, false);
});

test('dois cupons no mesmo dia e loja somam', () => {
  const idas = idasDoHistorico([], [
    { cupom_id: 'C1', loja_id: 'b', data: '2026-11-21', total: 10 },
    { cupom_id: 'C2', loja_id: 'b', data: '2026-11-21', total: 5.5 },
  ], produtos, precos, lojas);
  assert.equal(idas.length, 1);
  assert.equal(idas[0].valor, 15.5);
});

test('gastoPorMes separa cupom e estimado', () => {
  const idas = idasDoHistorico([
    pego('Macarrão Parafuso', '2026-12-04T15:00:00Z', 'a', { produto_id: 'm1' }),
  ], [
    { cupom_id: 'C1', loja_id: 'b', data: '2026-12-01', total: 50 },
    { cupom_id: 'C2', loja_id: 'b', data: '2026-11-21', total: 20 },
  ], produtos, precos, lojas);
  assert.deepEqual(gastoPorMes(idas), [
    { mes: '2026-12', cupom: 50, estimado: 5.99 },
    { mes: '2026-11', cupom: 20, estimado: 0 },
  ]);
});

test('frequentes agrupa ignorando caixa e acento e calcula dias', () => {
  const r = frequentes([
    pego('Café', '2026-11-20T15:00:00Z', 'a'),
    pego('cafe', '2026-12-01T15:00:00Z', 'a'),
    pego('Leite', '2026-12-03T15:00:00Z', 'a'),
    { id: 'n', texto: 'Arroz', pego_por: null, pego_em: null },
  ], '2026-12-04');
  assert.deepEqual(r, [
    { texto: 'cafe', vezes: 2, ultima: '2026-12-01', dias: 3 },
    { texto: 'Leite', vezes: 1, ultima: '2026-12-03', dias: 1 },
  ]);
});

test('seriePrecos separa KG e UN e pega o menor por loja e data', () => {
  const s = seriePrecos(['p1', 'p2', 'm1', 'm2'], precos, produtos, lojas);
  assert.deepEqual(s.map(x => x.unidade).sort(), ['KG', 'UN']);
  const un = s.find(x => x.unidade === 'UN');
  const lojaA = un.lojas.find(l => l.loja_id === 'a');
  assert.deepEqual(lojaA.pontos.map(p => [p.data, p.preco]), [['2026-09-16', 6.29], ['2026-10-02', 8.5], ['2026-10-30', 2.49]]);
  assert.equal(lojaA.pontos[2].origem, 'placa');
  assert.equal(lojaA.pontos[2].nome, 'Macarrão Instantâneo Nissin');
  assert.equal(lojaA.loja_nome, 'Loja A');
});
