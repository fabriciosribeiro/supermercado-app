import { normalizar } from '../app/logica.js';

// Embalados: EAN. Granel/hortifrúti: descrição normalizada, sem sufixos de peso/venda,
// porque o código interno muda de loja para loja.
export function chaveProduto({ ean, descricao }) {
  if (ean) return String(ean);
  const d = normalizar(descricao).replace(/\b(a granel|agranel|kg|und)\b/g, ' ').replace(/\s+/g, ' ').trim();
  return 'd:' + d;
}
