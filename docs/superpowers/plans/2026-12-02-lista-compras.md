# Lista de compras com comparação de preços — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Página mobile com lista de compras compartilhada que compara preços por loja a partir do histórico de cupons/placas.

**Architecture:** `index.html` estático (GitHub Pages) + JS puro em módulos ES + Supabase (Postgres + Storage) acessado via REST com a anon key. Acesso protegido por header `x-chave` conferido em RLS. Lógica pura (normalização, comparação, resumo) isolada em `app/logica.js` e testada com `node --test`. Importação de dados por script Node com a service key.

**Tech Stack:** HTML/CSS/JS sem build, `@supabase/supabase-js@2` via CDN (esm.sh), Node 24 (`node:test`), Supabase CLI 2.x, `gh` CLI.

**Spec:** `docs/superpowers/specs/2026-12-02-lista-compras-design.md`

## Global Constraints
- Repositório GitHub **público**: nunca versionar `.env`, a chave do link, a service key nem os dados brutos de compras (`dados/` no `.gitignore`). A anon key pode ir em `app/config.js`.
- Textos da interface em português do Brasil; moeda `R$ 0,00` (`toLocaleString('pt-BR')`).
- Preço exibido sempre com a loja; placa sempre com selo "oferta".
- Polling da lista a cada 5000 ms.
- Sem etapa de build; tudo funciona servindo a pasta como estática.

## Review Focus
- Link aberto sem `#chave=` ou com chave errada → tela "Link inválido", sem erro em branco. (teste manual Task 4)
- Categoria com unidades misturadas (Pão: KG e UN) → ★ separada por unidade; nunca comparar R$/kg com R$/un. (teste `comparacao` Task 3)
- Texto livre com acento/caixa diferente ("Maçã", "MACA") → casa com a mesma categoria. (teste `normalizar` / `resolverItem` Task 3)
- Dois celulares marcando o mesmo item quase ao mesmo tempo → último a gravar vence, sem duplicar item. (update por `id`, Task 4)
- Foto grande (câmera 12 MP) em 4G → redimensionar para ≤1600 px JPEG antes do upload. (Task 5)

---

### Task 1: Projeto Supabase, esquema e acesso por chave

**Files:**
- Create: `supabase/schema.sql`, `.env` (gitignored), `.gitignore`

**Interfaces:**
- Produces: tabelas `lojas(loja_id text pk, nome, rede, endereco)`, `produtos(produto_id text pk, nome text, categoria text, marca text, ean text)`, `precos(id bigserial pk, produto_id fk, loja_id fk, data date, preco numeric, unidade text check in ('UN','KG'), origem text check in ('cupom','placa'), descricao_original text, cupom_id text)`, `lista(id uuid pk default gen_random_uuid(), texto text not null, produto_id text, categoria text, pego_por text, criado_em timestamptz default now())`, `termos(texto text pk)`, `fotos(id uuid pk, caminho text, tipo text check in ('cupom','placa'), loja text, obs text, status text default 'pendente', criado_em timestamptz default now())`; função `public.chave_ok() returns boolean` (security definer, compara `current_setting('request.headers',true)::json->>'x-chave'` com `private.config.valor where nome='chave'`); RLS em todas as tabelas: `lojas/produtos/precos` select com `chave_ok()`; `lista/termos/fotos` all com `chave_ok()`; bucket privado `fotos` com policy insert/select `chave_ok()`.
- `.env`: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_KEY`, `CHAVE` (32 chars aleatórios), `DB_PASSWORD`.

- [ ] Step 1: `supabase projects create lista-compras --org-id hstlrmzgeswpqfnewvkj --region sa-east-1 --db-password <gerada>`; aguardar ACTIVE_HEALTHY; obter keys com `supabase projects api-keys`; gravar `.env`.
- [ ] Step 2: escrever `supabase/schema.sql` e aplicar (`supabase db push` após `supabase link`, ou `psql` na connection string).
- [ ] Step 3: verificar com curl em `/rest/v1/lojas`: sem header → `[]`; com `x-chave` correta após importação → linhas. Upload em Storage com header: se a Storage API não repassar `request.headers`, trocar a policy do bucket para insert-only `to anon` (sem select) e registrar no spec.

### Task 2: Importação e classificação

**Files:**
- Create: `scripts/importar.mjs`, `dados/categorias.json` (gitignored junto com `dados/`), `scripts/chave-produto.mjs`
- Test: `tests/chave-produto.test.mjs`

**Interfaces:**
- Produces: `chaveProduto({ean, descricao}) -> string` — `ean` se não vazio; senão `'d:' + normalizar(descricao)` removendo sufixos `KG`, `A GRANEL`, `AGRANEL`, `UND`. `dados/categorias.json`: `{ [produto_id]: { nome, categoria, marca? } }` escrito pelo Claude a partir das 333 descrições + 25 placas.
- Consumes: `normalizar` de `app/logica.js` (Task 3 — implementar Task 3 Step 1-4 antes se necessário).

- [ ] Step 1: teste: `chaveProduto({ean:'7896264671048'}) === '7896264671048'`; `chaveProduto({descricao:'CABECA TAMBAQUI AGRANEL'}) === 'd:cabeca tambaqui'`; `chaveProduto({descricao:'TOMATE'}) === chaveProduto({descricao:'Tomate KG'})`.
- [ ] Step 2: rodar `node --test tests/` → FAIL; implementar; → PASS.
- [ ] Step 3: copiar zip para `dados/precos-mercado/`; gerar lista de chaves distintas; Claude escreve `dados/categorias.json` (categorias curtas no singular comum: "Macarrão", "Arroz", "Leite", "Frango", "Maçã", "Tomate"...; nome amigável sem abreviação).
- [ ] Step 4: `importar.mjs` (service key) faz upsert idempotente de lojas, produtos, precos (cupom: `preco_unitario`; placa: `preco`, origem `placa`, data `data_foto`); falha se alguma chave não estiver em `categorias.json`.
- [ ] Step 5: conferir contagens: 3 lojas, 333+25 precos.

### Task 3: Lógica pura

**Files:**
- Create: `app/logica.js`
- Test: `tests/logica.test.mjs`

**Interfaces:**
- `normalizar(s: string) -> string` — minúsculas, sem acento, sem pontuação, espaços colapsados.
- `resolverItem(item: {texto, produto_id?, categoria?}, produtos: Produto[]) -> string[]` (produto_ids) — produto_id → [ele]; categoria → todos da categoria; texto livre → categoria cujo `normalizar(categoria)` seja igual ao texto ou a uma das palavras/prefixo do texto; senão `[]`.
- `comparacao(ids: string[], precos: Preco[], produtos, lojas) -> Linha[]` — `Linha = {produto_id, nome, loja_id, loja_nome, preco, unidade, data, origem, barato: boolean}`; uma linha por (produto, loja, origem) com a data mais recente; ordenada por unidade e preço ascendente; `barato=true` na menor de cada unidade.
- `resumoLojas(itens, produtos, precos, lojas) -> [{loja_id, loja_nome, qtd}]` — só itens com `pego_por` nulo; conta a loja da primeira linha `barato` de cada item; ordenado desc.
- `sugestoes(texto, produtos, termos) -> [{tipo:'categoria'|'produto'|'termo', rotulo, valor}]` — máx. 8, categorias primeiro.

- [ ] Step 1: testes: `normalizar('Maçã Fuji!')==='maca fuji'`; `resolverItem({texto:'macarrao'})` devolve todos os ids da categoria Macarrão; `resolverItem({texto:'Pilha AA'})` → `[]` sem categoria Pilha e → ids quando existir; `comparacao` com Pão (KG 14,99 e UN 8,50) marca dois `barato`; dois preços do mesmo produto/loja → só o mais recente; `resumoLojas` ignora itens pegos.
- [ ] Step 2: `node --test tests/` → FAIL; implementar; → PASS.

### Task 4: Tela da lista

**Files:**
- Create: `index.html`, `app/app.js`, `app/estilo.css`, `app/config.js` (URL + anon key), `app/api.js`

**Interfaces:**
- `api.js`: `iniciar(chave)`, `carregarBase() -> {lojas, produtos, precos}`, `listar() -> Item[]`, `adicionar(item)`, `marcar(id, nome|null)`, `limparComprados()`, `listarTermos()`, `salvarTermo(texto)` — cliente supabase com `global.headers['x-chave']`.
- Consumes: Task 3.

- [ ] Step 1: chave lida de `location.hash` (`#chave=`) → `localStorage`; ausente/errada (lojas vazio) → mensagem "Link inválido — peça o link completo".
- [ ] Step 2: primeiro acesso pede "Quem é você?" → `localStorage.nome`.
- [ ] Step 3: campo de adicionar com sugestões (`sugestoes`); texto livre salva em `termos`.
- [ ] Step 4: item: checkbox (marca `pego_por` = nome / desmarca), linha-resumo com melhor preço e loja, toque expande `comparacao` (★, data `dd/mm`, `/kg` quando KG, selo "oferta"), "(sem registro)" quando vazio.
- [ ] Step 5: topo com `resumoLojas`; botão "Limpar comprados" com confirmação; polling 5 s.
- [ ] Step 6: verificar servindo local (`python3 -m http.server`) em viewport mobile: adicionar "macarrão", "arroz", "pilha aa", marcar, limpar.

### Task 5: Tela de fotos

**Files:**
- Modify: `index.html`, `app/app.js`, `app/api.js` (`enviarFoto(blob, {tipo, loja, obs})`, `listarFotos()`)

- [ ] Step 1: input `accept="image/*" capture="environment"`; redimensionar em canvas para lado máx. 1600 px, JPEG 0.8; upload em `fotos/<aaaa-mm-dd>/<uuid>.jpg`; insere linha em `fotos`.
- [ ] Step 2: lista de fotos com status pendente/processada.
- [ ] Step 3: verificar upload real e linha criada (curl service key).

### Task 6: Publicação

**Files:**
- Create: `README.md` (como processar fotos pendentes e reimportar)

- [ ] Step 1: `git init`, commit, `gh repo create supermercado-app --public --source . --push`; habilitar Pages (`gh api repos/:owner/supermercado-app/pages -X POST -f source[branch]=main -f source[path]=/`).
- [ ] Step 2: abrir `https://<user>.github.io/supermercado-app/#chave=<CHAVE>` e repetir verificação da Task 4 Step 6; conferir que sem chave mostra "Link inválido".
- [ ] Step 3: entregar o link ao usuário.
