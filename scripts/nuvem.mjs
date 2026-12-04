// Usado pela tarefa agendada de sexta (roda na nuvem, sem a pasta dados/).
//   node scripts/nuvem.mjs baixar          -> _scratch/nuvem/: pendentes.json, referencia.json e fotos/
//   node scripts/nuvem.mjs gravar ARQUIVO  -> grava produtos/preços e marca as fotos como processadas
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { montarLinhas } from './nuvem-linhas.mjs';

const URL_SB = process.env.SUPABASE_URL || 'https://eaepliwuabhzineovaek.supabase.co';
const KEY = process.env.SUPABASE_SERVICE_KEY;
if (!KEY) throw new Error('Falta a variável SUPABASE_SERVICE_KEY no ambiente.');
const H = { apikey: KEY, Authorization: `Bearer ${KEY}` };
const DIR = new URL('../_scratch/nuvem/', import.meta.url);

async function rest(caminho, opcoes = {}) {
  const r = await fetch(`${URL_SB}/rest/v1/${caminho}`, { ...opcoes, headers: { ...H, 'Content-Type': 'application/json', ...opcoes.headers } });
  if (!r.ok) throw new Error(`${caminho}: ${r.status} ${await r.text()}`);
  return r.status === 204 || opcoes.method ? null : r.json();
}

async function baixar() {
  mkdirSync(new URL('fotos/', DIR), { recursive: true });
  const fotos = await rest('fotos?status=eq.pendente&order=criado_em&select=id,caminho,tipo,loja,obs,criado_em');
  for (const f of fotos) {
    const r = await fetch(`${URL_SB}/storage/v1/object/fotos/${f.caminho}`, { headers: H });
    if (!r.ok) { f.erro = `download ${r.status}`; continue; }
    f.arquivo = `_scratch/nuvem/fotos/${f.id}.${f.caminho.split('.').pop() || 'jpg'}`;
    writeFileSync(new URL(`../${f.arquivo}`, import.meta.url), Buffer.from(await r.arrayBuffer()));
  }
  const lojas = await rest('lojas?select=loja_id,nome');
  const produtos = await rest('produtos?select=produto_id,nome,categoria,marca&order=categoria');
  const categorias = [...new Set(produtos.map(p => p.categoria).filter(Boolean))].sort();
  writeFileSync(new URL('pendentes.json', DIR), JSON.stringify(fotos, null, 1));
  writeFileSync(new URL('referencia.json', DIR), JSON.stringify({ lojas, categorias, produtos }, null, 1));
  console.log(`${fotos.length} fotos pendentes (${fotos.filter(f => f.erro).length} com erro). ${categorias.length} categorias, ${produtos.length} produtos.`);
}

async function gravar(arquivo) {
  const entrada = JSON.parse(readFileSync(arquivo, 'utf8'));
  const { produtos, precos } = montarLinhas(entrada);
  const post = (t, linhas, resolucao) => rest(`${t}?on_conflict=${t === 'produtos' ? 'produto_id' : 'ref'}`, {
    method: 'POST', headers: { Prefer: `resolution=${resolucao},return=minimal` }, body: JSON.stringify(linhas) });
  // Produto que já existe mantém nome/categoria da base (curados à mão).
  if (produtos.length) await post('produtos', produtos, 'ignore-duplicates');
  if (precos.length) await post('precos', precos, 'merge-duplicates');
  const ids = entrada.fotos ?? [];
  if (ids.length) await rest(`fotos?id=in.(${ids.join(',')})`, { method: 'PATCH', body: JSON.stringify({ status: 'processada' }) });
  console.log(`${produtos.length} produtos, ${precos.length} preços gravados; ${ids.length} fotos marcadas como processadas.`);
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'baixar') await baixar();
else if (cmd === 'gravar' && arg) await gravar(arg);
else { console.error('Uso: node scripts/nuvem.mjs baixar | gravar ARQUIVO'); process.exit(1); }
