import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizar, resolverItem, comparacao, resumoLojas, sugestoes, separarPorLoja, ordenarAlfabetica, filtrarItens } from '../app/logica.js';

const lojas = [
  { loja_id: 'a', nome: 'Loja A' },
  { loja_id: 'b', nome: 'Loja B' },
];
const produtos = [
  { produto_id: 'm1', nome: 'Macarrão Parafuso Estrela', categoria: 'Macarrão' },
  { produto_id: 'm2', nome: 'Macarrão Instantâneo Nissin', categoria: 'Macarrão' },
  { produto_id: 'p1', nome: 'Pão Francês', categoria: 'Pão' },
  { produto_id: 'p2', nome: 'Pão de Forma Brothers', categoria: 'Pão' },
  { produto_id: 'x1', nome: 'Maçã Fuji', categoria: 'Maçã' },
];
const precos = [
  { produto_id: 'm1', loja_id: 'a', data: '2026-09-16', preco: 6.29, unidade: 'UN', origem: 'cupom' },
  { produto_id: 'm1', loja_id: 'a', data: '2026-10-30', preco: 5.99, unidade: 'UN', origem: 'cupom' },
  { produto_id: 'm2', loja_id: 'b', data: '2026-11-21', preco: 2.29, unidade: 'UN', origem: 'cupom' },
  { produto_id: 'p1', loja_id: 'b', data: '2026-11-04', preco: 14.99, unidade: 'KG', origem: 'cupom' },
  { produto_id: 'p2', loja_id: 'a', data: '2026-10-02', preco: 8.5, unidade: 'UN', origem: 'cupom' },
  { produto_id: 'x1', loja_id: 'b', data: '2026-11-04', preco: 12.99, unidade: 'KG', origem: 'placa' },
];

test('normalizar remove acento, caixa e pontuação', () => {
  assert.equal(normalizar('Maçã  Fuji!'), 'maca fuji');
  assert.equal(normalizar('MAC.INST.NISSIN'), 'mac inst nissin');
});

test('resolverItem por produto_id devolve só ele', () => {
  assert.deepEqual(resolverItem({ texto: 'x', produto_id: 'm1' }, produtos), ['m1']);
});

test('resolverItem por categoria devolve todos da categoria', () => {
  assert.deepEqual(resolverItem({ texto: 'Macarrão', categoria: 'Macarrão' }, produtos).sort(), ['m1', 'm2']);
});

test('resolverItem por texto livre casa categoria ignorando acento', () => {
  assert.deepEqual(resolverItem({ texto: 'macarrao' }, produtos).sort(), ['m1', 'm2']);
  assert.deepEqual(resolverItem({ texto: 'MACA' }, produtos), ['x1']);
});

test('resolverItem texto livre casa por palavra (Pilha AA → Pilha)', () => {
  assert.deepEqual(resolverItem({ texto: 'Pilha AA' }, produtos), []);
  const comPilha = [...produtos, { produto_id: 'pi', nome: 'Pilha Duracell', categoria: 'Pilha' }];
  assert.deepEqual(resolverItem({ texto: 'Pilha AA' }, comPilha), ['pi']);
});

test('comparacao usa só o preço mais recente por produto e loja', () => {
  const linhas = comparacao(['m1'], precos, produtos, lojas);
  assert.equal(linhas.length, 1);
  assert.equal(linhas[0].preco, 5.99);
  assert.equal(linhas[0].loja_nome, 'Loja A');
  assert.equal(linhas[0].barato, true);
});

test('comparacao ordena por preço e marca só o mais barato', () => {
  const linhas = comparacao(['m1', 'm2'], precos, produtos, lojas);
  assert.deepEqual(linhas.map(l => [l.produto_id, l.barato]), [['m2', true], ['m1', false]]);
});

test('comparacao não compara KG com UN: um mais barato por unidade', () => {
  const linhas = comparacao(['p1', 'p2'], precos, produtos, lojas);
  assert.equal(linhas.filter(l => l.barato).length, 2);
});

test('comparacao preserva origem placa', () => {
  assert.equal(comparacao(['x1'], precos, produtos, lojas)[0].origem, 'placa');
});

test('resumoLojas conta loja mais barata só de itens não pegos', () => {
  const itens = [
    { texto: 'macarrão', categoria: 'Macarrão', pego_por: null },
    { texto: 'pão forma', produto_id: 'p2', pego_por: null },
    { texto: 'maçã', categoria: 'Maçã', pego_por: 'Ana' },
    { texto: 'pilha', pego_por: null },
  ];
  assert.deepEqual(resumoLojas(itens, produtos, precos, lojas), [
    { loja_id: 'a', loja_nome: 'Loja A', qtd: 1 },
    { loja_id: 'b', loja_nome: 'Loja B', qtd: 1 },
  ]);
});

test('sugestoes traz categorias antes de produtos e termos, máx 8', () => {
  const s = sugestoes('mac', produtos, ['Macarrão caseiro']);
  const tipos = s.map(x => x.tipo);
  assert.equal(tipos.lastIndexOf('categoria') < tipos.indexOf('produto'), true);
  assert.ok(s.some(x => x.tipo === 'categoria' && x.valor === 'Macarrão'));
  assert.ok(s.some(x => x.tipo === 'produto' && x.valor === 'm1'));
  assert.ok(s.some(x => x.tipo === 'termo'));
  assert.ok(sugestoes('a', produtos, []).length <= 8);
});

test('texto livre com palavra que muda o produto não cai na categoria genérica', () => {
  const ps = [...produtos, { produto_id: 'l1', nome: 'Leite UHT Integral', categoria: 'Leite' }];
  assert.deepEqual(resolverItem({ texto: 'Leite em pó' }, ps), []);
  assert.deepEqual(resolverItem({ texto: 'leite condensado' }, ps), []);
  assert.deepEqual(resolverItem({ texto: 'leite integral' }, ps), ['l1']);
});

test('sinônimos do dia a dia casam com a categoria da base', () => {
  const ps = [
    { produto_id: 'a', nome: 'Água Sanitária Qualybril', categoria: 'Água sanitária' },
    { produto_id: 'f', nome: 'Coxa de Frango', categoria: 'Coxa de frango' },
    { produto_id: 'v', nome: 'Filme PVC', categoria: 'Filme PVC' },
    { produto_id: 'l', nome: 'Lava-Roupas Líquido', categoria: 'Lava-roupas' },
    { produto_id: 'c', nome: 'Colorau', categoria: 'Colorau' },
    { produto_id: 'e', nome: 'Esponja Mágica', categoria: 'Esponja' },
    { produto_id: 'g', nome: 'Goma de Tapioca Select', categoria: 'Goma de tapioca' },
  ];
  for (const [texto, id] of [['Quiboa', 'a'], ['Coxas', 'f'], ['Plástico filme', 'v'],
    ['Sabão líquido', 'l'], ['Coloral', 'c'], ['Espuma mágica', 'e'], ['Tapioca', 'g'], ['Goma', 'g']]) {
    assert.deepEqual(resolverItem({ texto }, ps), [id], texto);
  }
});

test('separarPorLoja: itens com preço na loja escolhida primeiro, com o mais barato de fora', () => {
  const itens = [
    { id: 1, texto: 'macarrão', categoria: 'Macarrão' }, // a: 5,99 ; b: 2,29 (mais barato fora)
    { id: 2, texto: 'pão forma', produto_id: 'p2' },      // só em a
    { id: 3, texto: 'maçã', categoria: 'Maçã' },          // só em b
    { id: 4, texto: 'pilha' },                            // sem registro
  ];
  const r = separarPorLoja(itens, 'a', produtos, precos, lojas);
  assert.deepEqual(r.naLoja.map(x => x.item.id), [1, 2]);
  assert.equal(r.naLoja[0].aqui.preco, 5.99);
  assert.equal(r.naLoja[0].melhor.loja_id, 'b');
  assert.equal(r.naLoja[1].melhor.loja_id, 'a');
  assert.deepEqual(r.fora.map(i => i.id), [3, 4]);
});

test('ordenarAlfabetica ordena pelo texto ignorando acento e caixa, sem alterar a entrada', () => {
  const itens = [{ texto: 'pão' }, { texto: 'Água sanitária' }, { texto: 'maçã' }, { texto: 'Banana' }];
  assert.deepEqual(ordenarAlfabetica(itens).map(i => i.texto), ['Água sanitária', 'Banana', 'maçã', 'pão']);
  assert.equal(itens[0].texto, 'pão');
});

test('filtrarItens acha pelo texto ignorando acento e caixa; busca vazia devolve tudo', () => {
  const itens = [{ texto: 'Pão francês' }, { texto: 'Sabão em pó' }, { texto: 'Maçã' }];
  assert.deepEqual(filtrarItens(itens, 'SABAO').map(i => i.texto), ['Sabão em pó']);
  assert.deepEqual(filtrarItens(itens, 'ao').map(i => i.texto), ['Pão francês', 'Sabão em pó']);
  assert.equal(filtrarItens(itens, '  ').length, 3);
});

test('cortes de frango não se misturam: coxinha da asa ≠ coxa ≠ peito', () => {
  const ps = [
    { produto_id: 'cx', nome: 'Coxa de Frango Sadia', categoria: 'Coxa de frango' },
    { produto_id: 'ca', nome: 'Coxinha da Asa Sadia', categoria: 'Coxinha da asa' },
    { produto_id: 'as', nome: 'Asa de Frango Sadia', categoria: 'Asa de frango' },
    { produto_id: 'pt', nome: 'Filé de Peito de Frango', categoria: 'Peito de frango' },
  ];
  assert.deepEqual(resolverItem({ texto: 'Coxinha das assas' }, ps), ['ca']);
  assert.deepEqual(resolverItem({ texto: 'coxinha da asa' }, ps), ['ca']);
  assert.deepEqual(resolverItem({ texto: 'Coxas' }, ps), ['cx']);
  assert.deepEqual(resolverItem({ texto: 'Filé de frango' }, ps), ['pt']);
  assert.deepEqual(resolverItem({ texto: 'asa de frango' }, ps), ['as']);
});
