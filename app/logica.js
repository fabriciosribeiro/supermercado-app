// Lógica pura da lista: sem rede e sem DOM, para poder testar com node --test.

export function normalizar(s) {
  return String(s ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Singular simples para casar "ovos" com "Ovo", "bananas" com "Banana".
const singular = w => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);
const palavras = s => normalizar(s).split(' ').filter(Boolean).map(singular).join(' ');

// Palavras que transformam o item em outro produto ("leite em pó" não é "leite").
const VARIANTES = ['po', 'condensado', 'coco', 'fermentado'];

// Como a gente fala → categoria da base (chaves já normalizadas e no singular).
const SINONIMOS = {
  'quiboa': 'agua sanitaria',
  'coxa': 'coxa de frango',
  'coxinha da assa': 'coxinha da asa',
  'coxinha das asa': 'coxinha da asa',
  'coxinha das assa': 'coxinha da asa',
  'file de frango': 'peito de frango',
  'plastico filme': 'filme pvc',
  'sabao liquido': 'lava roupa',
  'coloral': 'colorau',
  'espuma magica': 'esponja',
  'tapioca': 'goma de tapioca',
  'goma': 'goma de tapioca',
};

function categoriaDoTexto(texto, produtos) {
  let t = ' ' + palavras(texto) + ' ';
  for (const [de, para] of Object.entries(SINONIMOS)) t = t.replace(' ' + de + ' ', ' ' + para + ' ');
  const variantes = VARIANTES.filter(v => t.includes(' ' + v + ' '));
  let melhor = null;
  for (const cat of new Set(produtos.map(p => p.categoria).filter(Boolean))) {
    const c = palavras(cat);
    if (variantes.some(v => !(' ' + c + ' ').includes(' ' + v + ' '))) continue;
    if (c && t.includes(' ' + c + ' ') &&(!melhor || c.length > palavras(melhor).length)) melhor = cat;
  }
  return melhor;
}

export function resolverItem(item, produtos) {
  if (item.produto_id) return [item.produto_id];
  const cat = item.categoria || categoriaDoTexto(item.texto, produtos);
  if (!cat) return [];
  return produtos.filter(p => p.categoria === cat).map(p => p.produto_id);
}

export function comparacao(ids, precos, produtos, lojas) {
  const alvo = new Set(ids);
  const ultimo = new Map();
  for (const p of precos) {
    if (!alvo.has(p.produto_id)) continue;
    const k = `${p.produto_id}|${p.loja_id}|${p.origem}`;
    const atual = ultimo.get(k);
    if (!atual || p.data > atual.data) ultimo.set(k, p);
  }
  const nomeProd = new Map(produtos.map(p => [p.produto_id, p.nome]));
  const nomeLoja = new Map(lojas.map(l => [l.loja_id, l.nome]));
  const linhas = [...ultimo.values()]
    .map(p => ({
      produto_id: p.produto_id,
      nome: nomeProd.get(p.produto_id) ?? p.produto_id,
      loja_id: p.loja_id,
      loja_nome: nomeLoja.get(p.loja_id) ?? p.loja_id,
      preco: Number(p.preco),
      unidade: p.unidade,
      data: p.data,
      origem: p.origem,
      barato: false,
    }))
    .sort((a, b) => a.unidade.localeCompare(b.unidade) || a.preco - b.preco);
  const vistas = new Set();
  for (const l of linhas) {
    if (!vistas.has(l.unidade)) { l.barato = true; vistas.add(l.unidade); }
  }
  return linhas;
}

export function resumoLojas(itens, produtos, precos, lojas) {
  const conta = new Map();
  for (const item of itens) {
    if (item.pego_por) continue;
    const melhor = comparacao(resolverItem(item, produtos), precos, produtos, lojas).find(l => l.barato);
    if (!melhor) continue;
    const r = conta.get(melhor.loja_id) ?? { loja_id: melhor.loja_id, loja_nome: melhor.loja_nome, qtd: 0 };
    r.qtd++;
    conta.set(melhor.loja_id, r);
  }
  return [...conta.values()].sort((a, b) => b.qtd - a.qtd || a.loja_nome.localeCompare(b.loja_nome));
}

export function sugestoes(texto, produtos, termos) {
  const t = normalizar(texto);
  if (!t) return [];
  const casa = s => normalizar(s).includes(t);
  const cats = [...new Set(produtos.map(p => p.categoria).filter(Boolean))]
    .filter(casa).sort((a, b) => a.localeCompare(b))
    .map(c => ({ tipo: 'categoria', rotulo: c, valor: c }));
  const prods = produtos.filter(p => casa(p.nome))
    .map(p => ({ tipo: 'produto', rotulo: p.nome, valor: p.produto_id }));
  const ts = termos.filter(casa).map(x => ({ tipo: 'termo', rotulo: x, valor: x }));
  return [...cats, ...prods, ...ts].slice(0, 8);
}

// Para quando se está dentro de uma loja: separa o que tem preço registrado nela (com o
// preço dali e o mais barato geral, que pode ser de outra loja) do que não tem.
export function separarPorLoja(itens, lojaId, produtos, precos, lojas) {
  const naLoja = [];
  const fora = [];
  for (const item of itens) {
    const linhas = comparacao(resolverItem(item, produtos), precos, produtos, lojas);
    const daLoja = linhas.filter(l => l.loja_id === lojaId);
    if (!daLoja.length) { fora.push(item); continue; }
    const melhor = linhas.find(l => l.barato);
    const aqui = daLoja.find(l => l.unidade === melhor.unidade) ?? daLoja[0];
    naLoja.push({ item, aqui, melhor });
  }
  return { naLoja, fora };
}

export function ordenarAlfabetica(itens) {
  return [...itens].sort((a, b) => String(a.texto).localeCompare(String(b.texto), 'pt-BR', { sensitivity: 'base' }));
}

export function filtrarItens(itens, busca) {
  const t = normalizar(busca);
  return t ? itens.filter(i => normalizar(i.texto).includes(t)) : itens;
}
