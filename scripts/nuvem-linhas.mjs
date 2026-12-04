import { chaveProduto } from './chave-produto.mjs';

// Converte o lançamento escrito pelo agente agendado em linhas de produtos e precos.
export function montarLinhas({ itens }) {
  const produtos = new Map();
  const precos = [];
  const porFoto = {};
  for (const i of itens) {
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
