// Acesso ao Supabase. Toda chamada leva o header x-chave, conferido pelas políticas RLS.
// supabase-js 2.49.1 servido do próprio repositório (app/vendor), carregado em index.html.
const { createClient } = globalThis.supabase;
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js?v=10';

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
    tudo('lojas', 'loja_id,nome,mapa,lat,lng'),
    tudo('produtos', 'produto_id,nome,categoria,marca'),
    tudo('precos', 'produto_id,loja_id,data,preco,unidade,origem'),
  ]);
  return { lojas, produtos, precos };
}

// true = link da casa (vê o histórico); false = link de visitante.
export const chaveCompleta = async () => ok(await sb.rpc('chave_completa')) === true;

export const listar = async () =>
  ok(await sb.from('lista').select('*').eq('arquivado', false).order('criado_em'));

// Histórico: tudo que já foi marcado como pego, inclusive o que já saiu da lista.
export const listarHistorico = () =>
  tudo('lista', 'id,texto,produto_id,categoria,pego_por,pego_em,loja_id').then(l => l.filter(i => i.pego_por));

export const listarCupons = () => tudo('cupons', 'cupom_id,loja_id,data,total');

export const corrigirLoja = async (ids, loja_id) =>
  ok(await sb.from('lista').update({ loja_id }).in('id', ids));

export const registrarAcesso = async (nome, aparelho) =>
  ok(await sb.from('acessos').insert({ nome, aparelho }));

export const adicionar = async item => ok(await sb.from('lista').insert(item));

export const renomearLoja = async (loja_id, nome) =>
  ok(await sb.from('lojas').update({ nome }).eq('loja_id', loja_id));

// Item já comprado sai da lista mas fica no histórico; item não comprado é apagado.
export const remover = async (id, pego) => ok(await (pego
  ? sb.from('lista').update({ arquivado: true }).eq('id', id)
  : sb.from('lista').delete().eq('id', id)));

// Marcar = comprado: quem, quando e onde. Desmarcar (nome null) desfaz os três.
export const marcar = async (id, nome, loja_id = null) =>
  ok(await sb.from('lista').update(nome
    ? { pego_por: nome, pego_em: new Date().toISOString(), loja_id }
    : { pego_por: null, pego_em: null, loja_id: null }).eq('id', id));

// Tira os pegos da tela sem apagar: continuam no histórico.
export const limparComprados = async () =>
  ok(await sb.from('lista').update({ arquivado: true }).not('pego_por', 'is', null).eq('arquivado', false));

export const listarTermos = async () =>
  ok(await sb.from('termos').select('texto')).map(t => t.texto);

export const salvarTermo = async texto =>
  ok(await sb.from('termos').upsert({ texto }, { onConflict: 'texto', ignoreDuplicates: true }));

export async function enviarFoto(blob, { tipo, loja, obs, enviado_por, tirada_em }) {
  const dia = new Date().toISOString().slice(0, 10);
  const caminho = `${dia}/${crypto.randomUUID()}.jpg`;
  ok(await sb.storage.from('fotos').upload(caminho, blob, { contentType: 'image/jpeg' }));
  ok(await sb.from('fotos').insert({ caminho, tipo, loja, obs: obs || null, enviado_por: enviado_por || null, tirada_em: tirada_em || null }));
}

export const listarFotos = async () =>
  ok(await sb.from('fotos').select('*').order('criado_em', { ascending: false }).limit(50));
