# Lista de compras com comparação de preços — desenho (v1)

Data: 2026-12-02 · Tamanho: projeto pequeno

## Intenção
Página web para celular, usada por duas pessoas da mesma casa, com **uma lista de compras compartilhada**. Ao incluir itens que já têm histórico de preço (cupons NFC-e e placas de gôndola), a página mostra as lojas com registro e qual é a mais barata. Uso pessoal, para testar a ideia e alimentar a base; em algumas semanas o projeto será retomado para escalar (app, usuários).

## Metas
- Lista compartilhada entre 2 celulares, sem login (link com chave).
- Item com histórico → comparação por loja (preço, produto, data), mais barata com ★; preço de placa com selo "oferta".
- Itens similares agrupados por **categoria** (ex.: Macarrão); usuário escolhe pelo preço/marca; loja sempre diferenciada.
- Item sem histórico → só o nome, "(sem registro)"; nomes digitados viram sugestões futuras; se depois surgir categoria com nome compatível, o item passa a mostrar preços.
- Marcar "peguei" com nome de quem pegou; "limpar comprados".
- Resumo: em qual loja está a maioria dos itens mais baratos.
- Envio de fotos (cupom/placa + loja) que ficam "pendentes"; Claude processa sob pedido e cadastra os preços.

## Não-metas (v1)
Login/usuários, várias listas, extração automática de foto na página, preço por kg/litro, cadastro manual de preço, app nativo, atribuição prévia de itens.

## Anti-metas
- Mostrar preço sem indicar a loja.
- Misturar preço de placa (oferta) com preço pago sem selo.
- Depender do PC ligado para funcionar.

## Abordagens consideradas
1. **GitHub Pages + Supabase novo (escolhida).** Grátis, contas já logadas, link fixo, base reaproveitável no futuro app.
2. Página como artifact do Claude com extração automática — descartada: nem todos os usuários têm conta Claude.
3. Servidor local + túnel — descartada: PC precisaria ficar ligado.
4. Google Sheets como base — descartada: lento/desajeitado no celular.
5. Reusar o projeto Supabase existente "pe-no-freio" — descartada: mistura projetos.

## Decisões
- **Frontend:** um `index.html` + JS puro + `@supabase/supabase-js` via CDN; sem build. Sincronização por polling (5 s).
- **Acesso:** chave secreta no fragmento do link (`#chave=...`), guardada no `localStorage`, enviada como header `x-chave`; políticas RLS (tabelas e Storage) conferem o header. Chave fora do repositório.
- **Dados:** importação do zip `precos-mercado` (3 lojas, 7 cupons, 333 itens, 25 placas).
- **Produtos/categorias:** tabela `produtos` com chave de produto (EAN; senão descrição normalizada), nome amigável e categoria. Classificação inicial feita pelo Claude; hortifrúti/granel unificado por categoria entre lojas.
- **Preço exibido:** último preço registrado por produto × loja (unitário: por UN ou por KG conforme o cupom).
- **Fotos:** bucket no Supabase Storage; tabela `fotos` com status `pendente`/`processada`.

## Calls do builder (a decidir na implementação)
Esquema exato das tabelas, regra de normalização de nomes, visual.
