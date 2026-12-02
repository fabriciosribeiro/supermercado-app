// Acesso ao Supabase. Toda chamada leva o header x-chave, conferido pelas políticas RLS.
// supabase-js 2.49.1 servido do próprio repositório (app/vendor), carregado em index.html.
const { createClient } = globalThis.supabase;
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

let sb;

const ok = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};

export function iniciar(chave) {
  sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
    global: { headers: { 'x-chave': chave } },
  });
}

async function tudo(tabela, colunas) {
  const linhas = [];
  for (let de = 0; ; de += 1000) {
    const parte = ok(await sb.from(tabela).select(colunas).range(de, de + 999));
    linhas.push(...parte);
    if (parte.length < 1000) return linhas;
  }
}

export async function carregarBase() {
  const [lojas, produtos, precos] = await Promise.all([
    tudo('lojas', 'loja_id,nome,mapa'),
    tudo('produtos', 'produto_id,nome,categoria,marca'),
    tudo('precos', 'produto_id,loja_id,data,preco,unidade,origem'),
  ]);
  return { lojas, produtos, precos };
}

export const listar = async () =>
  ok(await sb.from('lista').select('*').order('criado_em'));

export const adicionar = async item => ok(await sb.from('lista').insert(item));

export const renomearLoja = async (loja_id, nome) =>
  ok(await sb.from('lojas').update({ nome }).eq('loja_id', loja_id));

export const remover = async id => ok(await sb.from('lista').delete().eq('id', id));

export const marcar = async (id, nome) =>
  ok(await sb.from('lista').update({ pego_por: nome }).eq('id', id));

export const limparComprados = async () =>
  ok(await sb.from('lista').delete().not('pego_por', 'is', null));

export const listarTermos = async () =>
  ok(await sb.from('termos').select('texto')).map(t => t.texto);

export const salvarTermo = async texto =>
  ok(await sb.from('termos').upsert({ texto }, { onConflict: 'texto', ignoreDuplicates: true }));

export async function enviarFoto(blob, { tipo, loja, obs }) {
  const dia = new Date().toISOString().slice(0, 10);
  const caminho = `${dia}/${crypto.randomUUID()}.jpg`;
  ok(await sb.storage.from('fotos').upload(caminho, blob, { contentType: 'image/jpeg' }));
  ok(await sb.from('fotos').insert({ caminho, tipo, loja, obs: obs || null }));
}

export const listarFotos = async () =>
  ok(await sb.from('fotos').select('*').order('criado_em', { ascending: false }).limit(50));
