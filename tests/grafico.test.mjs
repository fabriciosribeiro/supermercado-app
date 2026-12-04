import { test } from 'node:test';
import assert from 'node:assert/strict';
import { graficoSVG } from '../app/grafico.js';

const serie = {
  unidade: 'UN',
  lojas: [
    { loja_id: 'a', loja_nome: 'Loja A', pontos: [
      { data: '2026-09-16', preco: 6.29, origem: 'cupom', nome: 'Macarrão' },
      { data: '2026-10-30', preco: 5.99, origem: 'placa', nome: 'Macarrão' }] },
    { loja_id: 'b', loja_nome: 'Loja B', pontos: [{ data: '2026-11-21', preco: 2.29, origem: 'cupom', nome: 'Nissin' }] },
  ],
};

test('graficoSVG desenha linha só para loja com 2+ pontos e um ponto por preço', () => {
  const svg = graficoSVG(serie, { ordem: ['a', 'b'] });
  assert.equal((svg.match(/<polyline/g) || []).length, 1);
  assert.equal((svg.match(/data-ponto=/g) || []).length, 3);
});

test('graficoSVG: placa tem marcador vazado e texto de leitura com loja, produto, preço e data', () => {
  const svg = graficoSVG(serie, { ordem: ['a', 'b'] });
  assert.match(svg, /data-ponto="Loja A · Macarrão · R\$\s?5,99 · 30\/10 · oferta"/);
  assert.match(svg, /fill="#fff"/);
});

test('graficoSVG: cor segue a loja (ordem fixa), não a posição na série', () => {
  const s1 = graficoSVG(serie, { ordem: ['a', 'b'] });
  const s2 = graficoSVG({ ...serie, lojas: [serie.lojas[1]] }, { ordem: ['a', 'b'] });
  assert.match(s1, /#f47230/);
  assert.match(s2, /#f47230/);
  assert.doesNotMatch(s2, /#257de0/);
});

test('graficoSVG esmaece as lojas fora do destaque', () => {
  const svg = graficoSVG(serie, { ordem: ['a', 'b'], destaque: 'b' });
  assert.match(svg, /<g class="loja" data-loja="a" opacity="0.3"/);
  assert.match(svg, /<g class="loja" data-loja="b" opacity="1"/);
});

test('graficoSVG traz legenda com os nomes das lojas', () => {
  const svg = graficoSVG(serie, { ordem: ['a', 'b'] });
  assert.match(svg, /class="legenda"[\s\S]*Loja A[\s\S]*Loja B/);
});
