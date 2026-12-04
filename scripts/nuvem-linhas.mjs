import { chaveProduto } from './chave-produto.mjs';

// Converte o lançamento escrito pelo agente agendado em linhas de produtos e precos.
// repetidos: cupom_id de cupons já gravados (outra foto do mesmo cupom) — seus itens não entram de novo.
export function montarLinhas({ itens }, repetidos = []) {
  const produtos = new Map();
  const precos = [];
  const porFoto = {};
  for (const i of itens) {
    if (i.cupom_id && repetidos.includes(i.cupom_id)) continue;
    if (!i.categoria) throw new Error(`Sem categoria: ${i.descricao}`);
    if (!['UN', 'KG'].includes(i.unidade)) throw new Error(`unidade inválida (${i.unidade}): ${i.descricao}`);
    if (!(i.preco > 0) || !i.loja_id || !i.data || !['cupom', 'placa'].includes(i.origem)) throw new Error(`Item incompleto: ${JSON.stringify(i)}`);
    const produto_id = chaveProduto({ ean: i.ean, descricao: i.descricao });
    if (!produtos.has(produto_id)) produtos.set(produto_id, { produto_id, nome: i.nome || i.descricao, categoria: i.categoria, marca: i.marca ?? null, ean: i.ean ? String(i.ean) : null });
    const n = porFoto[i.foto_id] = (porFoto[i.foto_id] ?? -1) + 1;
    precos.push({ produto_id, loja_id: i.loja_id, data: i.data, preco: i.preco, unidade: i.unidade, origem: i.origem,
      descricao_original: i.descricao, cupom_id: i.cupom_id ?? null, ref: `N-${i.foto_id}-${n}` });
  }
  return { produtos: [...produtos.values()], precos };
}

// Cupons do lançamento: separa os novos dos repetidos (mesma foto do cupom enviada por duas pessoas).
// Repetido = mesmo número impresso na mesma loja; sem número, mesma loja + data + total.
export function montarCupons(cupons = [], existentes = [], fotos = []) {
  const chave = c => (c.numero ? `n|${c.loja_id}|${String(c.numero).replace(/^0+/, '')}` : `t|${c.loja_id}|${c.data}|${Number(c.total).toFixed(2)}`);
  const chaveTotal = c => `t|${c.loja_id}|${c.data}|${Number(c.total).toFixed(2)}`;
  const vistos = new Set(existentes.flatMap(c => [chave(c), chaveTotal(c)]));
  const novos = [];
  const repetidos = [];
  for (const c of cupons) {
    if (!(Number(c.total) > 0) || !c.cupom_id || !c.loja_id || !c.data) throw new Error(`Cupom incompleto: ${JSON.stringify(c)}`);
    if (vistos.has(chave(c)) || vistos.has(chaveTotal(c))) { repetidos.push(c.cupom_id); continue; }
    vistos.add(chave(c));
    vistos.add(chaveTotal(c));
    novos.push({ cupom_id: c.cupom_id, loja_id: c.loja_id, data: c.data, total: Number(c.total), numero: c.numero ?? null,
      foto_id: c.foto_id ?? null, enviado_por: fotos.find(f => f.id === c.foto_id)?.enviado_por ?? null });
  }
  return { novos, repetidos };
}
