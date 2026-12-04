// Importa dados/precos-mercado/dados.json + dados/categorias.json para o Supabase (idempotente).
// Uso: node --env-file=.env scripts/importar.mjs
import { readFileSync } from 'node:fs';
import { chaveProduto } from './chave-produto.mjs';

const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) throw new Error('Faltam SUPABASE_URL / SUPABASE_SERVICE_KEY no .env');

const dados = JSON.parse(readFileSync(new URL('../dados/precos-mercado/dados.json', import.meta.url)));
const cats = JSON.parse(readFileSync(new URL('../dados/categorias.json', import.meta.url)));

async function upsert(tabela, linhas, onConflict, resolucao = 'merge-duplicates') {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${tabela}?on_conflict=${onConflict}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: `resolution=${resolucao},return=minimal`,
    },
    body: JSON.stringify(linhas),
  });
  if (!r.ok) throw new Error(`${tabela}: ${r.status} ${await r.text()}`);
  console.log(`${tabela}: ${linhas.length} linhas`);
}

const precos = [];
for (const i of dados.itens_cupom) {
  precos.push({
    produto_id: chaveProduto({ ean: i.ean, descricao: i.descricao_cupom }),
    loja_id: i.loja_id, data: i.data, preco: i.preco_unitario,
    unidade: i.unidade, origem: 'cupom', descricao_original: i.descricao_cupom,
    cupom_id: i.cupom_id, ref: `${i.cupom_id}-${i.seq}`,
  });
}
dados.precos_gondola.forEach((g, n) => {
  precos.push({
    produto_id: chaveProduto({ descricao: g.descricao }),
    loja_id: g.loja_id, data: g.data_foto, preco: g.preco,
    unidade: g.unidade, origem: 'placa', descricao_original: g.descricao,
    cupom_id: null, ref: `G-${g.loja_id}-${g.data_foto}-${n}`,
  });
});

const faltando = [...new Set(precos.map(p => p.produto_id))].filter(k => !cats[k]);
if (faltando.length) throw new Error('Sem categoria em dados/categorias.json: ' + faltando.join(', '));

// Nomes curtos para caber na tela do celular.
const APELIDO = { db_hiper_parque_dez: 'DB da Lindon Johnson', rufino_tancredo: 'Baratão da Carne da Tancredo', rufino_lindoso: 'Baratão da Carne da José Lindoso' };
await upsert('lojas', dados.lojas.map(({ loja_id, nome, rede, endereco }) => ({ loja_id, nome: APELIDO[loja_id] ?? nome, rede, endereco })), 'loja_id',
  'ignore-duplicates'); // loja já existente mantém o nome (pode ter sido renomeada na página)
await upsert('produtos', Object.entries(cats).map(([produto_id, [nome, categoria, marca]]) => ({
  produto_id, nome, categoria, marca, ean: produto_id.startsWith('d:') ? null : produto_id,
})), 'produto_id');
await upsert('precos', precos, 'ref');
await upsert('cupons', dados.cupons.map(({ cupom_id, loja_id, data, total, numero_cupom }) => ({
  cupom_id, loja_id, data, total, numero: numero_cupom || null,
})), 'cupom_id');
