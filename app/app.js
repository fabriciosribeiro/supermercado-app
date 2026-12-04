import * as api from './api.js?v=10';
import { resolverItem, comparacao, resumoLojas, sugestoes, separarPorLoja, ordenarAlfabetica, filtrarItens, estouValido, lojaProxima,
  seriePrecos, idasDoHistorico, gastoPorMes, frequentes, diaManaus, comprasDoMes, passosTutorial } from './logica.js?v=10';
import { graficoSVG } from './grafico.js?v=10';

const $ = s => document.querySelector(s);
const brl = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const ddmm = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const curto = nome => nome.replace(/\s*\(.*?\)\s*/g, ' ').trim();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

const estado = { base: null, itens: [], termos: [], abertos: new Set(), graficos: new Set(), assinatura: '' };

// "Estou no:" vale 3 h. '-' = respondeu "não estou comprando / outra loja": não pergunta de novo, mas não é loja.
function estouBruto() {
  if (!estouValido(Number(localStorage.getItem('estou_em')) || null, Date.now())) {
    localStorage.removeItem('estou');
    localStorage.removeItem('estou_em');
  }
  return localStorage.getItem('estou') || '';
}
const estouAtual = () => (estouBruto() === '-' ? '' : estouBruto());
function escolherEstou(valor) {
  if (valor) { localStorage.setItem('estou', valor); localStorage.setItem('estou_em', String(Date.now())); }
  else { localStorage.removeItem('estou'); localStorage.removeItem('estou_em'); }
}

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
  // Histórico só no link da casa; o banco também bloqueia esses dados para o link de visitante.
  estado.completa = await api.chaveCompleta().catch(() => false);
  $('nav button[data-aba=historico]').hidden = !estado.completa;
  pedirNome();
  if (localStorage.getItem('nome') && !localStorage.getItem('tutorial_visto')) abrirTutorial();
  registrarAcesso();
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
  registrarAcesso();
  if (!localStorage.getItem('tutorial_visto')) setTimeout(abrirTutorial, 0);
});

// ---------- tutorial (primeiro acesso de cada aparelho; reabre em "como usar") ----------

let passoAtual = 0;
function mostrarPasso() {
  const passos = passosTutorial({ completa: estado.completa });
  const p = passos[passoAtual];
  $('#tut-icone').textContent = p.icone;
  $('#tut-titulo').textContent = p.titulo;
  $('#tut-texto').textContent = p.texto;
  $('#tut-pontos').innerHTML = passos.map((_, k) => `<i class="${k === passoAtual ? 'atual' : ''}"></i>`).join('');
  const ultimo = passoAtual === passos.length - 1;
  $('#tut-proximo').textContent = ultimo ? 'Começar' : 'Próximo';
  $('#tut-pular').hidden = ultimo;
}
function abrirTutorial() {
  passoAtual = 0;
  mostrarPasso();
  if (!$('#dlg-tutorial').open) $('#dlg-tutorial').showModal();
}
function fecharTutorial() {
  localStorage.setItem('tutorial_visto', '1');
  $('#dlg-tutorial').close();
}
$('#tut-proximo').addEventListener('click', () => {
  if (passoAtual === passosTutorial({ completa: estado.completa }).length - 1) return fecharTutorial();
  passoAtual++;
  mostrarPasso();
});
$('#tut-pular').addEventListener('click', fecharTutorial);
$('#dlg-tutorial').addEventListener('cancel', () => localStorage.setItem('tutorial_visto', '1'));
$('#ver-tutorial').addEventListener('click', e => { e.preventDefault(); abrirTutorial(); });

// Registro de quem abre a página: no máximo 1 por aparelho a cada 30 min.
function registrarAcesso() {
  const nome = localStorage.getItem('nome');
  if (!nome || Date.now() - (Number(localStorage.getItem('acesso_em')) || 0) < 30 * 60e3) return;
  localStorage.setItem('acesso_em', String(Date.now()));
  api.registrarAcesso(nome, navigator.userAgent.slice(0, 120)).catch(() => localStorage.removeItem('acesso_em'));
}
$('#dlg-nome').addEventListener('cancel', e => { if (!localStorage.getItem('nome')) e.preventDefault(); });
$('#trocar-nome').addEventListener('click', e => { e.preventDefault(); pedirNome(true); });

// ---------- abas ----------

function abrirAba(aba) {
  for (const b of document.querySelectorAll('nav button')) b.classList.toggle('ativa', b.dataset.aba === aba);
  $('#aba-lista').hidden = aba !== 'lista';
  $('#aba-fotos').hidden = aba !== 'fotos';
  $('#aba-historico').hidden = aba !== 'historico';
  if (aba === 'fotos') { prepararFotos(); carregarFotos(); }
  if (aba === 'historico') carregarHistorico();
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
  const lojaId = estouAtual();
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

function graficosDo(item) {
  const { produtos, precos, lojas } = estado.base;
  return seriePrecos(resolverItem(item, produtos), precos, produtos, lojas)
    .filter(s => s.lojas.reduce((n, l) => n + l.pontos.length, 0) >= 2);
}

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
        <tr class="${l.barato ? 'barato' : ''} ${l.loja_id === estouAtual() ? 'aqui' : ''}">
          <td class="loja">${l.barato ? '<span class="selo-barato">★ mais barato</span>' : ''}${esc(curto(l.loja_nome))}
            <small>${esc(l.nome)} · ${ddmm(l.data)}${l.origem === 'placa' ? ' <span class="selo">oferta</span>' : ''}</small></td>
          <td class="preco">${brl(l.preco)}${l.unidade === 'KG' ? '<small>/kg</small>' : ''}</td>
        </tr>`).join('')}</table>` : '<p class="sem">Ainda sem preço registrado.</p>'}
      ${(() => {
        const series = graficosDo(item);
        if (!series.length) return '';
        const ordem = estado.base.lojas.map(l => l.loja_id);
        const aberto = estado.graficos.has(item.id);
        return `<button class="ver-grafico" data-grafico="${item.id}">${aberto ? 'Esconder histórico' : '📈 Histórico de preço'}</button>`
          + (aberto ? series.map(s => graficoSVG(s, { ordem, destaque: estouAtual() || null })).join('') : '');
      })()}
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

// Toque num ponto do gráfico: mostra loja, produto, preço e data abaixo dele.
document.addEventListener('click', e => {
  const ponto = e.target.closest('[data-ponto]');
  if (ponto) ponto.closest('.grafico').querySelector('.leitura').textContent = ponto.dataset.ponto;
});

$('#itens').addEventListener('click', async e => {
  const t = e.target.closest('[data-marcar],[data-abrir],[data-remover],[data-grafico]');
  if (!t) return;
  if (t.dataset.grafico) {
    const id = t.dataset.grafico;
    estado.graficos.has(id) ? estado.graficos.delete(id) : estado.graficos.add(id);
    return renderLista();
  }
  if (t.dataset.abrir) {
    const id = t.dataset.abrir;
    estado.abertos.has(id) ? estado.abertos.delete(id) : estado.abertos.add(id);
    return renderLista();
  }
  if (t.dataset.marcar) {
    const item = estado.itens.find(i => i.id === t.dataset.marcar);
    let loja = null;
    if (t.checked) {
      if (!estouBruto()) {
        const resposta = await perguntarLoja();
        if (resposta === undefined) { t.checked = false; return; } // fechou sem responder: não marca
        escolherEstou(resposta || '-');
      }
      loja = estouAtual() || null;
    }
    item.pego_por = t.checked ? localStorage.getItem('nome') : null;
    renderLista();
    await api.marcar(item.id, item.pego_por, loja).catch(() => alert('Não consegui salvar. Verifique a internet.'));
    return atualizar();
  }
  if (t.dataset.remover) {
    const pego = !!estado.itens.find(i => i.id === t.dataset.remover)?.pego_por;
    estado.itens = estado.itens.filter(i => i.id !== t.dataset.remover);
    renderLista();
    await api.remover(t.dataset.remover, pego).catch(() => alert('Não consegui remover. Verifique a internet.'));
    return atualizar();
  }
});

$('#limpar').addEventListener('click', async () => {
  if (!confirm('Tirar da lista os itens já pegos? Eles continuam no histórico.')) return;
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
  if (!sel.options.length) {
    sel.innerHTML = '<option value="" disabled>Escolha a loja…</option>'
      + estado.base.lojas.map(l => `<option value="${esc(l.loja_id)}">${esc(curto(l.nome))}</option>`).join('')
      + '<option value="outra">Outra…</option>';
  }
  // Loja vazia por padrão (evita foto com loja errada); só vem preenchida se "Estou no:" é recente.
  sel.value = estouAtual();
  $('#loja-outra').hidden = sel.value !== 'outra';
}

$('#loja-foto').addEventListener('change', e => { $('#loja-outra').hidden = e.target.value !== 'outra'; });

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
  const escolhida = $('#loja-foto').value;
  const loja = escolhida === 'outra' ? $('#loja-outra').value.trim() : escolhida;
  const obs = $('#obs-foto').value.trim();
  const status = $('#status-foto');
  if (!loja) {
    status.textContent = escolhida === 'outra' ? 'Escreva o nome da loja.' : 'Escolha a loja da foto.';
    e.target.value = '';
    return;
  }
  let enviadas = 0;
  for (const arq of arquivos) {
    status.textContent = `Enviando ${enviadas + 1} de ${arquivos.length}…`;
    try {
      await api.enviarFoto(await reduzir(arq), { tipo, loja, obs, enviado_por: localStorage.getItem('nome'),
        tirada_em: arq.lastModified ? new Date(arq.lastModified).toISOString() : null });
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
  escolherEstou(e.target.value);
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

// ---------- pergunta de loja ----------

// Resolve com loja_id, '' (outra loja / não está comprando) ou undefined (fechou sem responder).
function perguntarLoja() {
  const dlg = $('#dlg-loja');
  const { lojas } = estado.base;
  $('#lojas-pergunta').innerHTML = lojas.map(l =>
    `<button type="button" data-loja="${esc(l.loja_id)}">${esc(curto(l.nome))}</button>`).join('');
  $('#perto').hidden = true;
  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(p => {
      const id = lojaProxima({ lat: p.coords.latitude, lng: p.coords.longitude }, lojas);
      const b = id && dlg.querySelector(`[data-loja="${CSS.escape(id)}"]`);
      if (!b || !dlg.open) return;
      b.classList.add('perto');
      $('#perto').hidden = false;
    }, () => {}, { timeout: 5000, maximumAge: 120000 });
  }
  dlg.showModal();
  return new Promise(resolve => {
    const fim = valor => { dlg.removeEventListener('click', clique); dlg.removeEventListener('close', fechou); if (dlg.open) dlg.close(); resolve(valor); };
    const clique = e => { const b = e.target.closest('[data-loja]'); if (b) fim(b.dataset.loja); };
    const fechou = () => fim(undefined);
    dlg.addEventListener('click', clique);
    dlg.addEventListener('close', fechou);
  });
}

// ---------- histórico ----------

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const nomeMes = m => `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(0, 4)}`;
let idasAtuais = [];

// Uma compra: data, loja e valor (cupom, estimado pela lista ou coberto pelo cupom do dia).
function renderIda(i) {
  const n = idasAtuais.indexOf(i);
  return `
        <li><span>${ddmm(i.dia)} · ${esc(curto(i.loja_nome))}
          <small>${[i.itens.length ? `${i.itens.length} ite${i.itens.length > 1 ? 'ns' : 'm'} da lista` : '', i.cupons.length ? '🧾 cupom' : ''].filter(Boolean).join(' · ')}</small></span>
          <span class="valor">${i.coberta_por_cupom ? '<small>no cupom do dia</small>'
            : i.estimado ? `≈ ${brl(i.valor)}${i.sem_valor ? `<small>+${i.sem_valor} sem preço</small>` : ''}` : brl(i.valor)}
          ${i.itens.length ? `<button class="renomear" data-corrigir="${n}" aria-label="Corrigir loja">✏️</button>` : ''}</span></li>`;
}

async function carregarHistorico() {
  const alvo = $('#historico');
  alvo.innerHTML = '<p class="sem">Carregando…</p>';
  try {
    const [itens, cupons] = await Promise.all([api.listarHistorico(), api.listarCupons()]);
    const { produtos, precos, lojas } = estado.base;
    idasAtuais = idasDoHistorico(itens, cupons, produtos, precos, lojas);
    const meses = gastoPorMes(idasAtuais).slice(0, 6);
    const maior = Math.max(1, ...meses.map(m => m.cupom + m.estimado));
    const freq = frequentes(itens, diaManaus(new Date().toISOString())).slice(0, 15);
    alvo.innerHTML = `
      <h2>Gasto por mês</h2>
      ${meses.length ? `<p class="dica">Toque num mês para ver cada compra: data, loja e valor.</p><ul class="meses">${meses.map((m, k) => `
        <li><details ${k === 0 ? 'open' : ''}><summary>
          <div class="mes-linha"><b>${nomeMes(m.mes)}</b><span>${brl(m.cupom + m.estimado)}</span></div>
          <div class="barra"><i class="cupom" style="width:${(m.cupom / maior) * 100}%"></i><i class="estimado" style="width:${(m.estimado / maior) * 100}%"></i></div>
          <small>${m.cupom ? `cupons ${brl(m.cupom)}` : ''}${m.cupom && m.estimado ? ' · ' : ''}${m.estimado ? `≈ ${brl(m.estimado)} estimado pela lista` : ''}</small></summary>
          <ul class="idas">${comprasDoMes(idasAtuais, m.mes).map(renderIda).join('')}</ul></details></li>`).join('')}</ul>`
        : '<p class="sem">Ainda sem compras registradas. Ao marcar itens na lista, elas aparecem aqui.</p>'}
      <h2>O que costumo comprar</h2>
      ${freq.length ? `<ul class="freq">${freq.map(f => `
        <li><span>${esc(f.texto)}</span><small>${f.vezes}× · ${f.dias === 0 ? 'hoje' : f.dias === 1 ? 'ontem' : `há ${f.dias} dias`}</small></li>`).join('')}</ul>`
        : '<p class="sem">Aparece depois das primeiras compras marcadas.</p>'}`;
  } catch {
    alvo.innerHTML = '<p class="sem">Não consegui carregar. Verifique a internet.</p>';
  }
}

$('#historico').addEventListener('click', async e => {
  const b = e.target.closest('[data-corrigir]');
  if (!b) return;
  const ida = idasAtuais[Number(b.dataset.corrigir)];
  const resposta = await perguntarLoja();
  if (resposta === undefined) return;
  try {
    await api.corrigirLoja(ida.itens.map(i => i.id), resposta || null);
  } catch {
    return alert('Não consegui salvar. Verifique a internet.');
  }
  carregarHistorico();
});
