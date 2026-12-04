# Lista da casa

Lista de compras compartilhada (celular) com comparação de preços por loja, a partir de cupons e placas de supermercado.

- Página: `index.html` + `app/` (JS puro, sem build), publicada no GitHub Pages.
- Base: Supabase (`supabase/schema.sql`). Acesso pelo link `.../#chave=<CHAVE>`; a chave fica em `.env` e em `private.config` no banco, nunca no repositório.
- Dados brutos e categorias ficam em `dados/` (fora do git).

## Rotinas

- Testes: `npm test`
- Reimportar base: `node --env-file=.env scripts/importar.mjs` (idempotente)
- Fotos novas: ficam no bucket `fotos` com status `pendente` na tabela `fotos`. A tarefa agendada diária (roteiro em `docs/processar-fotos.md`) lê as fotos, grava preços e cupons no Supabase e avisa no Telegram.
- Telegram: bot próprio `@lista_supermercado_bot` (`TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID` no `.env` e no ambiente da tarefa). Aviso diário: `node scripts/nuvem.mjs avisar [resumo.txt]` (fotos processadas + nomes novos que abriram a página; sem novidade, não manda nada). Modo remoto com o Claude: skill `telegram-remoto` + `scripts/telegram-conversa.py`.
- Histórico: marcar um item grava quem, quando e em qual loja; "Tirar os pegos da lista" arquiva (não apaga). Aba Histórico: gasto por mês (cupons + estimativa), idas ao mercado e o que costuma comprar. Cada item com 2+ preços tem gráfico.
- Acessos: tabela `acessos` (só inserção pela página; leitura com a service key). Nomes já conhecidos e data do último aviso ficam em `private.config` (`config_ler`/`config_gravar`).
