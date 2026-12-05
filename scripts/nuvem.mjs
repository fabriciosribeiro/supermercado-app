// Usado pela tarefa agendada diária (roda na nuvem, sem a pasta dados/).
//   node scripts/nuvem.mjs baixar          -> _scratch/nuvem/: pendentes.json, referencia.json e fotos/
//   node scripts/nuvem.mjs gravar ARQUIVO  -> grava produtos/preços/cupons e marca as fotos como processadas
//   node scripts/nuvem.mjs avisar [RESUMO]  -> manda no Telegram o resumo e os nomes novos (se houver algo)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { montarLinhas, montarCupons } from './nuvem-linhas.mjs';
import { nomesNovos, mensagemAviso } from './aviso.mjs';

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
  const fotos = await rest('fotos?status=eq.pendente&order=criado_em&select=id,caminho,tipo,loja,obs,criado_em,tirada_em,enviado_por');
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
  // Cupons primeiro (só leitura): valida e acha os repetidos antes de gravar qualquer coisa.
  const fotos = (entrada.fotos ?? []).length ? await rest(`fotos?id=in.(${entrada.fotos.join(',')})&select=id,enviado_por`) : [];
  const { novos, repetidos } = montarCupons(entrada.cupons, await rest('cupons?select=cupom_id,loja_id,data,total,numero'), fotos);
  const { produtos, precos } = montarLinhas(entrada, repetidos);
  const post = (t, linhas, resolucao) => rest(`${t}?on_conflict=${t === 'produtos' ? 'produto_id' : 'ref'}`, {
    method: 'POST', headers: { Prefer: `resolution=${resolucao},return=minimal` }, body: JSON.stringify(linhas) });
  // Produto que já existe mantém nome/categoria da base (curados à mão).
  if (produtos.length) await post('produtos', produtos, 'ignore-duplicates');
  if (precos.length) await post('precos', precos, 'merge-duplicates');
  if (novos.length) await rest('cupons?on_conflict=cupom_id', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(novos) });
  if (repetidos.length) console.log(`Cupons repetidos, não gravados (nem seus itens): ${repetidos.join(', ')}`);
  const ids = entrada.fotos ?? [];
  if (ids.length) await rest(`fotos?id=in.(${ids.join(',')})`, { method: 'PATCH', body: JSON.stringify({ status: 'processada' }) });
  console.log(`${produtos.length} produtos, ${precos.length} preços, ${novos.length} cupons gravados; ${ids.length} fotos marcadas como processadas.`);
}

async function configLer(nome) {
  const r = await fetch(`${URL_SB}/rest/v1/rpc/config_ler`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_nome: nome }) });
  if (!r.ok) throw new Error(`config_ler: ${r.status} ${await r.text()}`);
  return r.json();
}
const configGravar = (nome, valor) => rest('rpc/config_gravar', { method: 'POST', body: JSON.stringify({ p_nome: nome, p_valor: valor }) });

async function avisar(arquivo) {
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chat } = process.env;
  if (!token) throw new Error('Falta a variável TELEGRAM_BOT_TOKEN no ambiente.');
  if (!chat) throw new Error('Falta a variável TELEGRAM_CHAT_ID no ambiente.');
  const resumo = arquivo ? readFileSync(arquivo, 'utf8') : '';
  const conhecidos = JSON.parse((await configLer('nomes_conhecidos')) || '[]');
  const desde = (await configLer('ultimo_aviso')) || '1970-01-01';
  const agora = new Date().toISOString();
  const acessos = await rest(`acessos?select=nome&quando=gt.${encodeURIComponent(new Date(desde).toISOString())}&order=quando`);
  const novos = nomesNovos(acessos.map(a => a.nome), conhecidos);
  // Quem enviou as fotos desde o último aviso (nome digitado na página, visitante ou da casa).
  const fotos = resumo.trim() ? await rest(`fotos?select=enviado_por&criado_em=gt.${encodeURIComponent(new Date(desde).toISOString())}`) : [];
  const enviadores = fotos.map(f => f.enviado_por || 'sem nome');
  const texto = mensagemAviso({ resumo, novos, totalPessoas: conhecidos.length + novos.length, enviadores });
  if (texto) {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text: texto.slice(0, 4000), disable_web_page_preview: true }) });
    if (!r.ok) throw new Error(`Telegram: ${r.status} ${(await r.text()).slice(0, 200)}`);
  }
  if (novos.length) await configGravar('nomes_conhecidos', JSON.stringify([...conhecidos, ...novos]));
  await configGravar('ultimo_aviso', agora);
  console.log(texto ? `Aviso enviado (${novos.length} nome(s) novo(s)).` : 'Nada novo: nenhum aviso enviado.');
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'baixar') await baixar();
else if (cmd === 'gravar' && arg) await gravar(arg);
else if (cmd === 'avisar') await avisar(arg);
else { console.error('Uso: node scripts/nuvem.mjs baixar | gravar ARQUIVO | avisar [RESUMO]'); process.exit(1); }
