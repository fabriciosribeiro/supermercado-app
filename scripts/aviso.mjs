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

export function mensagemAviso({ resumo, novos, totalPessoas }) {
  const partes = [];
  if (resumo?.trim()) partes.push(resumo.trim());
  if (novos.length) partes.push(`👤 Gente nova usando a lista: ${novos.join(', ')}. Agora são ${totalPessoas} pessoas diferentes. Hora de pensar em separar as casas?`);
  return partes.length ? `🛒 Lista da casa\n\n${partes.join('\n\n')}` : null;
}
