# Lista da casa

Lista de compras compartilhada (celular) com comparação de preços por loja, a partir de cupons e placas de supermercado.

- Página: `index.html` + `app/` (JS puro, sem build), publicada no GitHub Pages.
- Base: Supabase (`supabase/schema.sql`). Acesso pelo link `.../#chave=<CHAVE>`; a chave fica em `.env` e em `private.config` no banco, nunca no repositório.
- Dados brutos e categorias ficam em `dados/` (fora do git).

## Rotinas

- Testes: `npm test`
- Reimportar base: `node --env-file=.env scripts/importar.mjs` (idempotente)
- Fotos novas: ficam no bucket `fotos` com status `pendente` na tabela `fotos`. Peça ao Claude para processar: ele lê as fotos, acrescenta os itens em `dados/` + `dados/categorias.json`, reimporta e marca as fotos como `processada`.
