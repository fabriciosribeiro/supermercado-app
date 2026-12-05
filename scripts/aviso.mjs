// Monta o aviso diário do bot da lista no Telegram (funções puras, testadas).
import { normalizar } from '../app/logica.js';

export function nomesNovos(nomes, conhecidos) {
  const vistos = new Set(conhecidos.map(normalizar));
  const novos = [];
  for (const n of nomes) {
    const k = normalizar(n);
    if (!k || vistos.has(k)) continue;
    vistos.add(k);
    novos.push(n.trim());
  }
  return novos;
}

// Nomes de quem enviou fotos, agrupados sem ligar para caixa/acento: "Ana (3), Fabrício (1)".
function contarEnviadores(nomes) {
  const grupos = new Map();
  for (const n of nomes) {
    const k = normalizar(n ?? '');
    if (!k) continue;
    const g = grupos.get(k) ?? { nome: n.trim(), vezes: 0 };
    g.vezes++;
    grupos.set(k, g);
  }
  return [...grupos.values()].sort((a, b) => b.vezes - a.vezes).map(g => `${g.nome} (${g.vezes})`).join(', ');
}

export function mensagemAviso({ resumo, novos, totalPessoas, enviadores = [] }) {
  const partes = [];
  if (resumo?.trim()) partes.push(resumo.trim());
  const quem = contarEnviadores(enviadores);
  if (resumo?.trim() && quem) partes.push(`📷 Fotos enviadas por: ${quem}`);
  if (novos.length) partes.push(`👤 Gente nova usando a lista: ${novos.join(', ')}. Agora são ${totalPessoas} pessoas diferentes. Hora de pensar em separar as casas?`);
  return partes.length ? `🛒 Lista da casa\n\n${partes.join('\n\n')}` : null;
}
