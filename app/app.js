import * as api from './api.js';
import { resolverItem, comparacao, resumoLojas, sugestoes, separarPorLoja, ordenarAlfabetica, filtrarItens } from './logica.js';

const $ = s => document.querySelector(s);
const brl = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const ddmm = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const curto = nome => nome.replace(/\s*\(.*?\)\s*/g, ' ').trim();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

const estado = { base: null, itens: [], termos: [], abertos: new Set(), assinatura: '' };

// ---------- início ----------

function lerChave() {
  const m = location.hash.match(/chave=([^&]+)/);
  if (m) {
    try { localStorage.setItem('chave', decodeURIComponent(m[1])); }
    catch { return null; } // link cortado/malformado
  }
  return localStorage.getItem('chave');
}

function aviso(msg) {
  for (const el of document.querySelectorAll('main')) el.hidden = true;
  $('#aviso').hidden = false;
  $('#aviso').textContent = msg;
}

async function inicio() {
  const chave = lerChave();
  if (!chave) return aviso('Link inválido — peça o link completo (com #chave=…).');
  api.iniciar(chave);
  try {
    estado.base = await api.carregarBase();
  } catch (e) {
    return aviso('Sem conexão com a base. Tente de novo em instantes.');
  }
  if (!estado.base.lojas.length) {
    localStorage.removeItem('chave');
    return aviso('Link inválido — peça o link completo (com #chave=…).');
  }
  pedirNome();
  abrirAba('lista');
  await Promise.all([atualizar(), carregarTermos()]);
  setInterval(atualizar, 5000);
}

function pedirNome(forcar = false) {
  const nome = localStorage.getItem('nome');
  if (nome && !forcar) return ($('#eu').textContent = nome);
  $('#campo-nome').value = nome || '';
  $('#dlg-nome').showModal();
}

$('#form-nome').addEventListener('submit', () => {
  const nome = $('#campo-nome').value.trim();
  if (nome) localStorage.setItem('nome', nome);
  $('#eu').textContent = localStorage.getItem('nome') || '';
});
$('#dlg-nome').addEventListener('cancel', e => { if (!localStorage.getItem('nome')) e.preventDefault(); });
$('#trocar-nome').addEventListener('click', e => { e.preventDefault(); pedirNome(true); });

// ---------- abas ----------

function abrirAba(aba) {
  for (const b of document.querySelectorAll('nav button')) b.classList.toggle('ativa', b.dataset.aba === aba);
  $('#aba-lista').hidden = aba !== 'lista';
  $('#aba-fotos').hidden = aba !== 'fotos';
  if (aba === 'fotos') { prepararFotos(); carregarFotos(); }
}
for (const b of document.querySelectorAll('nav button')) b.addEventListener('click', () => abrirAba(b.dataset.aba));

// ---------- lista ----------

async function atualizar() {
  try {
    const itens = await api.listar();
    const assinatura = JSON.stringify(itens);
    if (assinatura === estado.assinatura) return;
    estado.assinatura = assinatura;
    estado.itens = itens;
    renderLista();
  } catch { /* sem rede: mantém o que está na tela e tenta no próximo ciclo */ }
}

async function carregarTermos() {
  try { estado.termos = await api.listarTermos(); } catch {}
}

function linhasDo(item) {
  const { produtos, precos, lojas } = estado.base;
  return comparacao(resolverItem(item, produtos), precos, produtos, lojas);
}

function renderLista() {
  const { produtos, precos, lojas } = estado.base;
  const ul = $('#itens');
  const busca = $('#busca').value;
  const itens = ordenarAlfabetica(filtrarItens(estado.itens, busca));
  const pendentes = itens.filter(i => !i.pego_por);
  const pegos = itens.filter(i => i.pego_por);
  const lojaId = localStorage.getItem('estou') || '';
  const nomeLoja = curto(lojas.find(l => l.loja_id === lojaId)?.nome ?? '');
  if (lojaId && nomeLoja) {
    const { naLoja, fora } = separarPorLoja(pendentes, lojaId, produtos, precos, lojas);
    ul.innerHTML =
      (naLoja.length ? `<li class="secao">Com preço no ${esc(nomeLoja)} (${naLoja.length})</li>` : '')
      + naLoja.map(x => renderItem(x.item, x)).join('')
      + (fora.length ? `<li class="secao">Sem preço no ${esc(nomeLoja)} (${fora.length})</li>` : '')
      + fora.map(i => renderItem(i)).join('')
      + (pegos.length ? '<li class="secao">Já pegos</li>' : '')
      + pegos.map(i => renderItem(i)).join('');
  } else {
    ul.innerHTML = [...pendentes, ...pegos].map(i => renderItem(i)).join('');
  }
  const sel = $('#estou');
  if (sel.options.length <= 1) {
    sel.innerHTML = '<option value="">Toda a lista (sem loja)</option>'
      + lojas.map(l => `<option value="${esc(l.loja_id)}">${esc(curto(l.nome))}</option>`).join('');
  }
  sel.value = lojaId;
  $('#renomear').hidden = !lojaId;
  const mapa = lojas.find(l => l.loja_id === lojaId)?.mapa ?? '';
  $('#mapa').hidden = !/^https:\/\//.test(mapa);
  if (!$('#mapa').hidden) $('#mapa').href = mapa;
  $('#vazio').hidden = estado.itens.length > 0;
  $('#nada').hidden = !busca.trim() || itens.length > 0;
  $('#limpar').hidden = pegos.length === 0;

  const resumo = resumoLojas(estado.itens, produtos, precos, lojas);
  $('#resumo').innerHTML = resumo.length
    ? 'Mais barato em: ' + resumo.map(r => `<b>${esc(curto(r.loja_nome))}</b> (${r.qtd})`).join(' · ')
    : '';
}

const precoTxt = l => `${brl(l.preco)}${l.unidade === 'KG' ? '/kg' : ''}`;

function renderItem(item, naLoja = null) {
  const linhas = linhasDo(item);
  const aberto = estado.abertos.has(item.id);
  const melhor = linhas.find(l => l.barato);
  const sub = item.pego_por
    ? `pego por ${esc(item.pego_por)}`
    : naLoja
      ? `Aqui: <b>${precoTxt(naLoja.aqui)}</b>` + (naLoja.melhor.loja_id !== naLoja.aqui.loja_id && naLoja.melhor.preco < naLoja.aqui.preco
          ? ` <span class="fora">· ★ ${esc(curto(naLoja.melhor.loja_nome))} ${precoTxt(naLoja.melhor)}</span>`
          : new Set(linhas.map(l => l.loja_id)).size > 1
            ? ' <span class="selo-barato inline">★ mais barato</span>'
            : ' <span class="unica">· só há preço desta loja</span>')
    : melhor
      ? `★ ${esc(curto(melhor.loja_nome))} · ${brl(melhor.preco)}${melhor.unidade === 'KG' ? '/kg' : ''}`
      : 'sem registro';
  const detalhe = aberto ? `
    <div class="detalhe">
      ${linhas.length ? `<table>${linhas.map(l => `
        <tr class="${l.barato ? 'barato' : ''} ${l.loja_id === localStorage.getItem('estou') ? 'aqui' : ''}">
          <td class="loja">${l.barato ? '<span class="selo-barato">★ mais barato</span>' : ''}${esc(curto(l.loja_nome))}
            <small>${esc(l.nome)} · ${ddmm(l.data)}${l.origem === 'placa' ? ' <span class="selo">oferta</span>' : ''}</small></td>
          <td class="preco">${brl(l.preco)}${l.unidade === 'KG' ? '<small>/kg</small>' : ''}</td>
        </tr>`).join('')}</table>` : '<p class="sem">Ainda sem preço registrado.</p>'}
      <button class="remover" data-remover="${item.id}">Remover da lista</button>
    </div>` : '';
  return `
    <li class="item ${item.pego_por ? 'pego' : ''}" data-id="${item.id}">
      <div class="linha">
        <input type="checkbox" ${item.pego_por ? 'checked' : ''} data-marcar="${item.id}" aria-label="Peguei">
        <button class="abrir" data-abrir="${item.id}">
          <span class="nome">${esc(item.texto)}</span>
          <span class="sub ${melhor || item.pego_por ? '' : 'sem'}">${sub}</span>
        </button>
        <span class="seta">${linhas.length ? (aberto ? '▾' : '▸') : ''}</span>
      </div>${detalhe}
    </li>`;
}

$('#itens').addEventListener('click', async e => {
  const t = e.target.closest('[data-marcar],[data-abrir],[data-remover]');
  if (!t) return;
  if (t.dataset.abrir) {
    const id = t.dataset.abrir;
    estado.abertos.has(id) ? estado.abertos.delete(id) : estado.abertos.add(id);
    return renderLista();
  }
  if (t.dataset.marcar) {
    const item = estado.itens.find(i => i.id === t.dataset.marcar);
    item.pego_por = t.checked ? localStorage.getItem('nome') : null;
    renderLista();
    await api.marcar(item.id, item.pego_por).catch(() => alert('Não consegui salvar. Verifique a internet.'));
    return atualizar();
  }
  if (t.dataset.remover) {
    estado.itens = estado.itens.filter(i => i.id !== t.dataset.remover);
    renderLista();
    await api.remover(t.dataset.remover).catch(() => alert('Não consegui remover. Verifique a internet.'));
    return atualizar();
  }
});

$('#limpar').addEventListener('click', async () => {
  if (!confirm('Tirar da lista todos os itens já pegos?')) return;
  await api.limparComprados().catch(() => alert('Não consegui limpar. Verifique a internet.'));
  atualizar();
});

// ---------- adicionar com sugestões ----------

const campo = $('#campo');
const ulSug = $('#sugestoes');
let sugAtuais = [];

campo.addEventListener('input', () => {
  sugAtuais = sugestoes(campo.value, estado.base.produtos, estado.termos);
  ulSug.hidden = !sugAtuais.length;
  ulSug.innerHTML = sugAtuais.map((s, n) => `
    <li><button type="button" data-sug="${n}">
      ${esc(s.rotulo)} <small>${s.tipo === 'categoria' ? 'categoria' : s.tipo === 'produto' ? 'produto' : 'já usado'}</small>
    </button></li>`).join('');
});

ulSug.addEventListener('click', e => {
  const b = e.target.closest('[data-sug]');
  if (!b) return;
  const s = sugAtuais[Number(b.dataset.sug)];
  if (s.tipo === 'categoria') incluir({ texto: s.rotulo, categoria: s.valor });
  else if (s.tipo === 'produto') incluir({ texto: s.rotulo, produto_id: s.valor });
  else incluir({ texto: s.rotulo });
});

$('#form-add').addEventListener('submit', e => {
  e.preventDefault();
  const texto = campo.value.trim();
  if (texto) incluir({ texto });
});

async function incluir(item) {
  campo.value = '';
  ulSug.hidden = true;
  try {
    await api.adicionar(item);
    if (!item.categoria && !item.produto_id) {
      await api.salvarTermo(item.texto);
      if (!estado.termos.includes(item.texto)) estado.termos.push(item.texto);
    }
  } catch {
    alert('Não consegui adicionar. Verifique a internet.');
  }
  atualizar();
}

// ---------- fotos ----------

function prepararFotos() {
  const sel = $('#loja-foto');
  if (sel.options.length) return;
  sel.innerHTML = estado.base.lojas.map(l => `<option value="${esc(l.loja_id)}">${esc(curto(l.nome))}</option>`).join('')
    + '<option value="">Outra…</option>';
}

$('#loja-foto').addEventListener('change', e => { $('#loja-outra').hidden = e.target.value !== ''; });

async function reduzir(arquivo) {
  const img = await createImageBitmap(arquivo);
  const escala = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * escala);
  c.height = Math.round(img.height * escala);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/jpeg', 0.8));
}

$('#arquivo-foto').addEventListener('change', async e => {
  const arquivos = [...e.target.files];
  if (!arquivos.length) return;
  const tipo = new FormData($('#form-foto')).get('tipo');
  const loja = $('#loja-foto').value || $('#loja-outra').value.trim() || 'não informada';
  const obs = $('#obs-foto').value.trim();
  const status = $('#status-foto');
  let enviadas = 0;
  for (const arq of arquivos) {
    status.textContent = `Enviando ${enviadas + 1} de ${arquivos.length}…`;
    try {
      await api.enviarFoto(await reduzir(arq), { tipo, loja, obs });
      enviadas++;
    } catch (err) {
      status.textContent = `Falhou: ${err.message}`;
      e.target.value = '';
      return carregarFotos();
    }
  }
  status.textContent = `✓ ${enviadas} foto(s) enviada(s). Peça ao Claude para processar.`;
  e.target.value = '';
  $('#obs-foto').value = '';
  carregarFotos();
});

async function carregarFotos() {
  try {
    const fotos = await api.listarFotos();
    const nomeLoja = id => curto(estado.base.lojas.find(l => l.loja_id === id)?.nome ?? id ?? '');
    $('#fotos').innerHTML = fotos.length ? fotos.map(f => `
      <li><span>${f.tipo === 'cupom' ? '🧾' : '🏷️'} ${esc(nomeLoja(f.loja))}
        <small>${new Date(f.criado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}${f.obs ? ' · ' + esc(f.obs) : ''}</small></span>
        <span class="st ${f.status}">${f.status}</span></li>`).join('')
      : '<li class="sem">Nenhuma foto ainda.</li>';
  } catch {
    $('#fotos').innerHTML = '<li class="sem">Não consegui carregar.</li>';
  }
}

// Abrir outro link (#chave=...) numa aba já aberta: recomeça com a chave nova.
window.addEventListener('hashchange', () => location.reload());

inicio().catch(() => aviso('Algo deu errado ao abrir a lista. Recarregue a página.'));

$('#estou').addEventListener('change', e => {
  localStorage.setItem('estou', e.target.value);
  renderLista();
  window.scrollTo({ top: 0 });
});

$('#renomear').addEventListener('click', async e => {
  e.preventDefault();
  const loja = estado.base.lojas.find(l => l.loja_id === $('#estou').value);
  if (!loja) return;
  const nome = prompt('Nome da loja:', loja.nome)?.trim();
  if (!nome || nome === loja.nome) return;
  try {
    await api.renomearLoja(loja.loja_id, nome);
    loja.nome = nome;
    $('#estou').innerHTML = '';
    $('#loja-foto').innerHTML = '';
    renderLista();
  } catch {
    alert('Não consegui salvar. Verifique a internet.');
  }
});

$('#busca').addEventListener('input', () => renderLista());
