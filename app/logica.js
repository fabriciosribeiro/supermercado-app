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

// ---------- histórico (v2) ----------

const HORA = 3600e3;

// Dia no fuso de Manaus (UTC−4), para agrupar compras e datar placas.
export const diaManaus = iso => new Date(Date.parse(iso) - 4 * HORA).toISOString().slice(0, 10);

// "Estou no:" vale por 3 h depois de escolhido.
export const estouValido = (escolhidoEm, agora) => escolhidoEm != null && agora - escolhidoEm < 3 * HORA;

function metros(a, b) {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371e3 * Math.asin(Math.sqrt(h));
}

export function lojaProxima(pos, lojas) {
  let melhor = null;
  let dist = 300;
  for (const l of lojas) {
    if (l.lat == null || l.lng == null) continue;
    const d = metros(pos, l);
    if (d <= dist) { dist = d; melhor = l.loja_id; }
  }
  return melhor;
}

const centavos = v => Math.round(v * 100) / 100;

// Estimativa de um item comprado: preço na loja da ida, senão o mais barato conhecido; quantidade 1 (UN ou kg).
function estimar(item, lojaId, produtos, precos, lojas) {
  const linhas = comparacao(resolverItem(item, produtos), precos, produtos, lojas);
  const daLoja = linhas.filter(l => l.loja_id === lojaId);
  return (daLoja.length ? daLoja : linhas.filter(l => l.barato))[0]?.preco ?? null;
}

export function idasDoHistorico(itens, cupons, produtos, precos, lojas) {
  const nomeLoja = id => (id ? lojas.find(l => l.loja_id === id)?.nome ?? id : 'Loja não informada');
  const idas = new Map();
  const ida = (dia, loja_id) => {
    const k = `${dia}|${loja_id ?? ''}`;
    if (!idas.has(k)) idas.set(k, { dia, loja_id, loja_nome: nomeLoja(loja_id), itens: [], cupons: [], valor: 0, estimado: true, sem_valor: 0, coberta_por_cupom: false });
    return idas.get(k);
  };
  for (const item of itens) {
    if (!item.pego_por || !item.pego_em) continue;
    const i = ida(diaManaus(item.pego_em), item.loja_id ?? null);
    i.itens.push(item);
    const v = estimar(item, i.loja_id, produtos, precos, lojas);
    if (v == null) i.sem_valor++;
    else i.valor = centavos(i.valor + v);
  }
  // Regra A: um cupom cobre todas as idas do seu dia; o valor do dia passa a ser o dos cupons.
  const diasComCupom = new Set(cupons.map(c => c.data));
  for (const i of idas.values()) {
    if (!diasComCupom.has(i.dia)) continue;
    Object.assign(i, { valor: 0, estimado: false, coberta_por_cupom: true });
  }
  for (const c of cupons) {
    const i = ida(c.data, c.loja_id);
    i.cupons.push(c);
    Object.assign(i, { valor: centavos(i.valor + Number(c.total)), estimado: false, coberta_por_cupom: false });
  }
  return [...idas.values()].sort((a, b) => b.dia.localeCompare(a.dia) || a.loja_nome.localeCompare(b.loja_nome));
}

export function gastoPorMes(idas) {
  const meses = new Map();
  for (const i of idas) {
    const mes = i.dia.slice(0, 7);
    const m = meses.get(mes) ?? { mes, cupom: 0, estimado: 0 };
    if (i.estimado) m.estimado = centavos(m.estimado + i.valor);
    else m.cupom = centavos(m.cupom + i.valor);
    meses.set(mes, m);
  }
  return [...meses.values()].sort((a, b) => b.mes.localeCompare(a.mes));
}

export function frequentes(itens, hoje) {
  const grupos = new Map();
  for (const item of itens) {
    if (!item.pego_por || !item.pego_em) continue;
    const k = normalizar(item.texto);
    const dia = diaManaus(item.pego_em);
    const g = grupos.get(k) ?? { texto: item.texto, vezes: 0, ultima: '' };
    g.vezes++;
    if (dia >= g.ultima) Object.assign(g, { ultima: dia, texto: item.texto });
    grupos.set(k, g);
  }
  return [...grupos.values()]
    .map(g => ({ ...g, dias: Math.round((Date.parse(hoje) - Date.parse(g.ultima)) / (24 * HORA)) }))
    .sort((a, b) => b.vezes - a.vezes || a.dias - b.dias);
}

// Série do gráfico: por unidade e loja, o menor preço de cada data.
export function seriePrecos(ids, precos, produtos, lojas) {
  const alvo = new Set(ids);
  const nomeProd = new Map(produtos.map(p => [p.produto_id, p.nome]));
  const porUnidade = new Map();
  for (const p of precos) {
    if (!alvo.has(p.produto_id)) continue;
    const u = porUnidade.get(p.unidade) ?? new Map();
    porUnidade.set(p.unidade, u);
    const l = u.get(p.loja_id) ?? new Map();
    u.set(p.loja_id, l);
    const atual = l.get(p.data);
    if (!atual || Number(p.preco) < atual.preco) {
      l.set(p.data, { data: p.data, preco: Number(p.preco), origem: p.origem, nome: nomeProd.get(p.produto_id) ?? p.produto_id });
    }
  }
  return [...porUnidade].map(([unidade, porLoja]) => ({
    unidade,
    lojas: [...porLoja].map(([loja_id, pontos]) => ({
      loja_id,
      loja_nome: lojas.find(l => l.loja_id === loja_id)?.nome ?? loja_id,
      pontos: [...pontos.values()].sort((a, b) => a.data.localeCompare(b.data)),
    })),
  }));
}

// Compras (idas) de um mês 'AAAA-MM', mais recentes primeiro.
export function comprasDoMes(idas, mes) {
  return idas.filter(i => i.dia.startsWith(mes + '-')).sort((a, b) => b.dia.localeCompare(a.dia));
}

// Tutorial do primeiro acesso. O passo do Histórico só aparece para quem tem o link da casa.
export function passosTutorial({ completa }) {
  const passos = [
    { icone: '🛒', titulo: 'Lista compartilhada', texto: 'O que alguém adiciona aparece na hora para todos que usam este link.' },
    { icone: '➕', titulo: 'Adicionar e comparar', texto: 'Digite o item no campo "+ adicionar item…". Toque no nome dele para ver o preço em cada mercado. A ★ mostra onde está mais barato.' },
    { icone: '📍', titulo: 'Estou no:', texto: 'No mercado, escolha a loja em "Estou no:". A lista separa o que tem preço ali do que é mais barato em outro lugar.' },
    { icone: '✅', titulo: 'Marcar o que pegou', texto: 'Toque no quadradinho ao pegar o item. O app pergunta em que loja você está e, se permitir, sugere a mais perto.' },
    { icone: '📷', titulo: 'Fotos de cupom e placa', texto: 'Na aba Fotos, mande o cupom fiscal ou a placa de preço. Todo dia às 18h os preços da lista são atualizados com elas.' },
  ];
  if (completa) passos.push({ icone: '📊', titulo: 'Histórico', texto: 'Veja quanto a casa gastou por mês. Toque num mês para ver cada compra: data, loja e valor.' });
  return passos;
}
