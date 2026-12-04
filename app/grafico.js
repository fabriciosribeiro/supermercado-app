// Gráfico de histórico de preço em SVG puro (sem biblioteca). Uma linha por loja; ponto vazado = placa (oferta).
// Cores categóricas validadas (dataviz validate_palette, fundo branco); a cor segue a loja pela ordem fixa da base.
const CORES = ['#257de0', '#f47230', '#00b894', '#6a4ce2', '#f2a600', '#ee7fac'];
const L = 340, A = 190, ESQ = 62, DIR = 12, TOPO = 12, BASE = 24;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const brl = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const ddmm = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

export function graficoSVG(serie, { ordem = [], destaque = null } = {}) {
  const pontos = serie.lojas.flatMap(l => l.pontos);
  const tempos = pontos.map(p => Date.parse(p.data));
  const t0 = Math.min(...tempos), t1 = Math.max(...tempos);
  const precos = pontos.map(p => p.preco);
  const folga = Math.max((Math.max(...precos) - Math.min(...precos)) * 0.1, 0.5);
  const y0 = Math.max(0, Math.min(...precos) - folga), y1 = Math.max(...precos) + folga;
  const x = d => (t1 === t0 ? (ESQ + L - DIR) / 2 : ESQ + ((Date.parse(d) - t0) / (t1 - t0)) * (L - ESQ - DIR));
  const y = v => TOPO + (1 - (v - y0) / (y1 - y0)) * (A - TOPO - BASE);
  const cor = id => CORES[Math.max(0, ordem.indexOf(id)) % CORES.length];
  const un = serie.unidade === 'KG' ? '/kg' : '';

  const grade = [y0, (y0 + y1) / 2, y1].map(v => `
    <line x1="${ESQ}" x2="${L - DIR}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="#e3e7e4" stroke-width="1"/>
    <text x="${ESQ - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#6b746f">${esc(brl(v))}</text>`).join('');
  const datas = [...new Set([pontos.find(p => Date.parse(p.data) === t0).data, pontos.find(p => Date.parse(p.data) === t1).data])]
    .map(d => `<text x="${x(d).toFixed(1)}" y="${A - 6}" text-anchor="${t1 === t0 ? 'middle' : Date.parse(d) === t0 ? 'start' : 'end'}" font-size="11" fill="#6b746f">${ddmm(d)}</text>`).join('');

  const lojas = serie.lojas.map(l => {
    const c = cor(l.loja_id);
    const op = destaque && destaque !== l.loja_id ? '0.3' : '1';
    const linha = l.pontos.length > 1
      ? `<polyline points="${l.pontos.map(p => `${x(p.data).toFixed(1)},${y(p.preco).toFixed(1)}`).join(' ')}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round"/>`
      : '';
    const marcas = l.pontos.map(p => {
      const leitura = `${l.loja_nome} · ${p.nome} · ${brl(p.preco)}${un} · ${ddmm(p.data)}${p.origem === 'placa' ? ' · oferta' : ''}`;
      const cx = x(p.data).toFixed(1), cy = y(p.preco).toFixed(1);
      return `<circle cx="${cx}" cy="${cy}" r="4.5" fill="${p.origem === 'placa' ? '#fff' : c}" stroke="${p.origem === 'placa' ? c : '#fff'}" stroke-width="2"/>
        <circle cx="${cx}" cy="${cy}" r="14" fill="transparent" data-ponto="${esc(leitura)}"><title>${esc(leitura)}</title></circle>`;
    }).join('');
    return `<g class="loja" data-loja="${esc(l.loja_id)}" opacity="${op}">${linha}${marcas}</g>`;
  }).join('');

  const legenda = serie.lojas.map(l =>
    `<span><i style="background:${cor(l.loja_id)}"></i>${esc(l.loja_nome)}</span>`).join('');
  return `<figure class="grafico">
    <figcaption>Preço${un ? ' por kg' : ''} ao longo do tempo · ○ = oferta (placa)</figcaption>
    <svg viewBox="0 0 ${L} ${A}" role="img" aria-label="Histórico de preço por loja">${grade}${datas}${lojas}</svg>
    <div class="legenda">${legenda}</div>
    <p class="leitura">Toque num ponto para ver o preço.</p>
  </figure>`;
}
