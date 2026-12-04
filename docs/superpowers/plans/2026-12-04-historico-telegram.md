# Histórico de preços/compras/acessos + bot do Telegram — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gráfico de preço por item, histórico de compras (gasto do mês + frequentes), registro de acessos, pergunta de loja (com localização) e aviso diário por um bot próprio no Telegram.

**Architecture:** Mesmo padrão da v1: `index.html` + JS puro sem build (`app/`), Supabase com RLS pela chave do link. Regras de cálculo novas são funções puras em `app/logica.js` (testadas com `node --test`); a tarefa diária na nuvem ganha o comando `avisar` em `scripts/nuvem.mjs`.

**Tech Stack:** JS (ES modules), supabase-js 2.49.1 vendorizado, Supabase Postgres/RLS, API HTTP do Telegram, `node --test`, Playwright (`_scratch/e2e.cjs`) para e2e.

**Spec:** `docs/superpowers/specs/2026-12-04-historico-telegram-design.md`

## Global Constraints

- Repositório é **público**: nenhum nome real de morador, token, chat id ou chave em arquivo versionado. Nomes conhecidos vivem em `private.config`; `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_ID` no `.env` e no ambiente da tarefa agendada.
- Sem dependências novas no front (gráfico em SVG à mão).
- Fuso de Manaus = UTC−4 para "dia" (ida ao mercado, data de placa).
- Janela do "Estou no:" e da pergunta de loja: **3 h**. Raio da localização: **300 m**.
- Registro de acesso: no máximo 1 por aparelho a cada **30 min**.
- Estimativa: UN → quantidade 1; KG → **1 kg** *(call do plano: o banco não guarda quantidade de cupom; o rótulo "estimado" cobre a imprecisão)*.
- Bot só envia; sem nada novo → não envia mensagem.
- Após mudar `app/*.js` ou `estilo.css`, subir o `?v=` em `index.html` (hoje `v=5` → `v=6`).
- Aplicar SQL: `supabase db query --linked --project-ref eaepliwuabhzineovaek -f <arquivo>`.
- Testes: `npm test`.

## Review Focus

1. Item marcado sem loja e cupom do mesmo dia em loja X → total do dia = só o cupom (regra A). Teste em Task 2.
2. Mesmo cupom fotografado por duas pessoas → gravado uma vez, resumo diz "repetido". Teste em Task 3.
3. Nome digitado com outra caixa/acento ("fabricio" vs "Fabrício") → não é avisado como novo. Teste em Task 3.
4. Localização negada/lenta → pergunta abre normalmente sem destaque, sem travar a marcação. Checado no e2e da Task 4.
5. Item KG e UN da mesma categoria → nunca no mesmo gráfico. Teste em Task 2.

---

### Task 1: Banco — colunas, tabelas novas e carga de cupons

**Files:**
- Modify: `supabase/schema.sql` (acrescentar ao fim, idempotente)
- Modify: `scripts/importar.mjs` (carregar `cupons` de `dados.cupons`)
- Create (gitignored): `_scratch/migracao-2026-12-04.sql` (só o trecho novo, para aplicar)

**Interfaces:**
- Produces (colunas/tabelas usadas pelas tasks seguintes):
  - `lista`: `pego_em timestamptz`, `loja_id text`, `arquivado boolean not null default false`
  - `fotos`: `enviado_por text`, `tirada_em timestamptz`
  - `lojas`: `lat double precision`, `lng double precision`
  - `cupons(cupom_id text pk, loja_id text not null references lojas, data date not null, total numeric(10,2) not null, numero text, foto_id uuid, enviado_por text)` — RLS `select` com `chave_ok()`
  - `acessos(id bigserial pk, nome text not null, quando timestamptz not null default now(), aparelho text)` — RLS só `insert` com `chave_ok()`; sem select para anon
  - `private.config` linhas: `nomes_conhecidos` (JSON array de nomes), `ultimo_aviso` (ISO timestamp)
  - `lista` update pela página: colunas `pego_por, pego_em, loja_id, arquivado` (a política `tudo` já cobre)

- [ ] **Step 1:** Escrever o SQL novo em `schema.sql` e em `_scratch/migracao-2026-12-04.sql` (`add column if not exists`, `create table if not exists`, políticas com `drop policy if exists`).
- [ ] **Step 2:** Aplicar a migração. Expected: sem erro.
- [ ] **Step 3:** Preencher `lojas.lat/lng` resolvendo os links `maps.app.goo.gl` de `lojas.mapa` (`curl -sI` segue o redirect; coordenadas no URL final) e gravar com `update`. Conferir que as 3 lojas têm lat/lng e que ficam no Parque Dez (≈ −3.08, −60.0).
- [ ] **Step 4:** Semear `private.config`: `nomes_conhecidos` = nomes distintos de `lista.pego_por` hoje; `ultimo_aviso` = `now()`. Fazer via SQL em `_scratch/` (não versionar os nomes).
- [ ] **Step 5:** Em `importar.mjs`, upsert de `cupons` a partir de `dados.cupons` (`cupom_id, loja_id, data, total, numero: numero_cupom || null`), `on_conflict=cupom_id`. Rodar `node --env-file=.env scripts/importar.mjs`. Expected: `cupons: N linhas` com N = cupons do zip; conferir que os `cupom_id` C1…C10 presentes em `precos` têm linha em `cupons` (os que vieram pela nuvem sem total ficam de fora — listar quais e preencher o total a partir das fotos já processadas, se houver no bucket; se não der, registrar no resumo).
- [ ] **Step 6:** Verificar RLS com curl (anon key + header `x-chave`): `acessos` insert com chave → 201, select com chave → vazio/negado, insert sem chave → negado; `cupons` select com chave → linhas, sem chave → vazio.
- [ ] **Step 7:** Commit (`schema.sql`, `importar.mjs`).

---

### Task 2: Lógica pura — idas, gasto, frequentes, série do gráfico, loja próxima

**Files:**
- Modify: `app/logica.js`
- Test: `tests/logica.test.mjs`

**Interfaces:**
- Consumes: `resolverItem`, `comparacao`, `normalizar` (já existem).
- Produces:
  - `diaManaus(iso: string) -> 'YYYY-MM-DD'`
  - `estouValido(escolhidoEm: number|null, agora: number) -> boolean` (true se < 3 h)
  - `lojaProxima({lat,lng}, lojas) -> loja_id|null` (haversine, ≤ 300 m, a mais perto)
  - `idasDoHistorico(itens, cupons, produtos, precos, lojas) -> Ida[]` onde `Ida = { dia, loja_id|null, loja_nome, itens: Item[], cupons: Cupom[], valor: number|null, estimado: boolean, sem_valor: number }`, ordenadas por dia desc
  - `gastoPorMes(idas) -> [{ mes: 'YYYY-MM', cupom: number, estimado: number }]` (mais recente primeiro)
  - `frequentes(itens, hoje: 'YYYY-MM-DD') -> [{ texto, vezes, ultima: 'YYYY-MM-DD', dias: number }]` agrupando por `normalizar(texto)`, ordenado por vezes desc, depois dias asc
  - `seriePrecos(ids, precos, produtos, lojas) -> [{ unidade, lojas: [{ loja_id, loja_nome, pontos: [{ data, preco, origem, nome }] }] }]` — por unidade, por loja, menor preço de cada data

Regras de `idasDoHistorico` (do spec):
- Itens com `pego_por` agrupados por `diaManaus(pego_em)` + `loja_id` (null = "Loja não informada"). Itens sem `pego_em` (marcados antes desta versão) ficam fora.
- Estimativa de item = preço mais recente do item em `loja_id` via `comparacao` (menor da unidade preferida), senão o ★ geral; × 1. Sem preço → `sem_valor++`.
- Cupom: se o dia do cupom tem idas sem cupom, **todas** as idas daquele dia passam a `estimado:false` e o valor do dia vira a soma dos cupons, atribuída à ida da loja do cupom (criada se não existir); as demais idas do dia ficam com `valor: 0` e marcadas `coberta_por_cupom: true`. Cupom sem ida → ida só com cupom.

- [ ] **Step 1: Testes que falham** (em `tests/logica.test.mjs`, reaproveitando `lojas/produtos/precos` do topo):
  - `idasDoHistorico agrupa por dia de Manaus e loja` — dois itens `pego_em` `2026-12-04T03:30:00Z` (= dia 03 em Manaus) e `2026-12-04T15:00:00Z` loja `a` → 2 idas com `dia` `2026-12-03` e `2026-12-04`.
  - `idasDoHistorico estima com último preço da loja` — item `{texto:'Macarrão', categoria:'Macarrão', loja_id:'a', pego_em:'2026-12-04T15:00:00Z', pego_por:'x'}` → `valor 5.99`, `estimado true`.
  - `cupom cobre todas as idas do dia (regra A)` — item sem loja + item loja `b` no dia 04, cupom `{cupom_id:'C1', loja_id:'a', data:'2026-12-04', total:100}` → soma dos `valor` do dia = 100, nenhum `estimado` no dia.
  - `cupom sem ida vira ida só com cupom` — `cupons` com data sem itens → 1 ida, `valor` = total, `itens` vazio.
  - `item sem preço conta como sem_valor`.
  - `gastoPorMes separa cupom e estimado`.
  - `frequentes agrupa ignorando caixa e acento e calcula dias` — `'Café'` e `'cafe'` → `vezes 2`.
  - `seriePrecos separa KG e UN e pega o menor por data` — categoria Pão (`p1` KG, `p2` UN) → 2 séries; dois produtos na mesma loja/data → menor.
  - `lojaProxima respeita 300 m` — ponto a ~100 m de `a` → `'a'`; a ~1 km → `null`.
  - `estouValido expira em 3 h`.
- [ ] **Step 2:** `npm test` → FAIL (funções não existem).
- [ ] **Step 3:** Implementar as funções com as assinaturas acima.
- [ ] **Step 4:** `npm test` → PASS (todos, inclusive os antigos).
- [ ] **Step 5:** Commit.

---

### Task 3: Tarefa diária — cupons, data da placa, aviso no Telegram

**Files:**
- Modify: `scripts/nuvem-linhas.mjs`, `scripts/nuvem.mjs`
- Create: `scripts/aviso.mjs` (funções puras do aviso)
- Modify: `docs/processar-fotos.md`
- Test: `tests/nuvem.test.mjs`, `tests/aviso.test.mjs`

**Interfaces:**
- Consumes: tabelas da Task 1.
- Produces:
  - `lancamento.json` ganha `"cupons": [{ "cupom_id", "foto_id", "loja_id", "data", "total", "numero" }]`.
  - `montarCupons(cupons, existentes, fotos) -> { novos: Cupom[], repetidos: string[] }` em `nuvem-linhas.mjs`; repetido = mesmo `numero`+`loja_id` (quando `numero`), ou mesmo `loja_id`+`data`+`total`; `enviado_por` vem da foto.
  - `aviso.mjs`: `nomesNovos(acessos, conhecidos) -> string[]` (compara com `normalizar`, sem repetir), `mensagemAviso({ resumo, novos, totalPessoas }) -> string|null` (null quando sem resumo e sem novos).
  - `node scripts/nuvem.mjs avisar [ARQUIVO_RESUMO]`: lê `acessos` com `quando > ultimo_aviso`, calcula novos, envia via `https://api.telegram.org/bot<TOKEN>/sendMessage` (só se `mensagemAviso` ≠ null), depois acrescenta novos a `nomes_conhecidos` e grava `ultimo_aviso`. Faltando `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_ID` → erro com o nome da variável.
  - `baixar` passa `enviado_por` e `tirada_em` em `pendentes.json`.

- [ ] **Step 1: Testes que falham:**
  - `montarCupons marca repetido pelo número` e `…por loja+data+total`; `montarCupons copia enviado_por da foto`.
  - `nomesNovos ignora caixa e acento` — conhecidos `['Fabrício']`, acessos `['fabricio','Ana','ana']` → `['Ana']`.
  - `mensagemAviso devolve null sem novidades`; `mensagemAviso lista novos e total de pessoas`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implementar; `private.config` é lido/gravado com o service key via `rest/v1/rpc` ou tabela — `private` não é exposto pelo PostgREST, então criar em `schema.sql` duas funções `security definer` restritas a `service_role`: `public.config_ler(nome text) returns text` e `public.config_gravar(nome text, valor text)` (revoke de anon/authenticated). Aplicar com a migração.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** `docs/processar-fotos.md`: placa usa data de `tirada_em` (fuso Manaus; sem ela, `criado_em`); cupom grava em `cupons` com total impresso; "0 fotos → rode `node scripts/nuvem.mjs avisar` e termine"; no fim, escreva o resumo em `_scratch/nuvem/resumo.txt` e rode `node scripts/nuvem.mjs avisar _scratch/nuvem/resumo.txt`. Mensagem começa com "🛒 Lista da casa".
- [ ] **Step 6:** Teste real: `node --env-file=.env scripts/nuvem.mjs avisar` com um acesso de teste "Teste E2E" inserido → mensagem chega (HTTP 200); rodar de novo → nada enviado. Remover o acesso de teste e tirar "Teste E2E" de `nomes_conhecidos`.
- [ ] **Step 7:** Commit.

---

### Task 4: Página — marcar com loja, pergunta, expiração, arquivar, acessos, fotos

**Files:**
- Modify: `app/api.js`, `app/app.js`, `index.html`, `app/estilo.css`

**Interfaces:**
- Consumes: `estouValido`, `lojaProxima`, `diaManaus` (Task 2); colunas da Task 1.
- Produces (`api.js`):
  - `listar()` filtra `arquivado = false`
  - `marcar(id, nome, loja_id)` grava `pego_por, pego_em (now ISO | null), loja_id`
  - `limparComprados()` → `update({arquivado:true})` onde `pego_por not null and arquivado = false`
  - `listarHistorico()` → itens com `pego_por not null` (todas as colunas), paginado como `tudo`
  - `listarCupons()` → `cupons`
  - `corrigirLoja(ids: string[], loja_id)`
  - `registrarAcesso(nome, aparelho)`
  - `enviarFoto(blob, { tipo, loja, obs, enviado_por, tirada_em })`
  - `carregarBase()` passa a trazer `lojas.lat,lng`
- `localStorage`: `estou` + `estou_em` (ms); `acesso_em` (ms).

- [ ] **Step 1:** "Estou no:" guarda `estou_em`; ao abrir/renderizar, se `!estouValido(estou_em, Date.now())` limpa `estou`.
- [ ] **Step 2:** Ao marcar: se `estou` válido → `api.marcar(id, nome, estou)`. Senão abre `<dialog id="dlg-loja">` "Onde você está comprando?" com um botão por loja, "Outra loja…" e "Não estou comprando, só organizando" — ambos marcam com `loja_id null` e guardam `estou='-'` + `estou_em` (não pergunta de novo por 3 h; `'-'` não aparece como loja no select nem conta como "real" na aba Fotos). Em paralelo `navigator.geolocation.getCurrentPosition` com `timeout: 5000`; se `lojaProxima` achar, botão daquela loja recebe classe `perto` ("📍 mais perto"). Escolher loja define `estou`/`estou_em`.
- [ ] **Step 3:** Botão `#limpar` vira "Tirar os pegos da lista" com confirm "Tirar da lista os itens já pegos? Eles continuam no histórico."
- [ ] **Step 4:** Após `pedirNome`, se `Date.now() - acesso_em > 30 min` → `registrarAcesso(nome, navigator.userAgent.slice(0,120))` (falha silenciosa) e grava `acesso_em`.
- [ ] **Step 5:** Aba Fotos: `<select id="loja-foto">` começa com `<option value="" disabled selected>Escolha a loja…</option>`; se `estou` válido e real, pré-seleciona; envio sem loja → status "Escolha a loja da foto." e não envia. `tirada_em = new Date(arq.lastModified).toISOString()`; `enviado_por = localStorage.nome`.
- [ ] **Step 6:** `?v=6` em `index.html`. e2e (`_scratch/e2e.cjs`, adaptar) no servidor local (`python3 -m http.server`): marcar sem "Estou no:" abre pergunta; com geolocalização concedida (`ctx.grantPermissions(['geolocation'])` + `setGeolocation` perto da loja A) destaca A; com permissão negada a pergunta abre sem destaque; escolher A grava `loja_id`; "Tirar os pegos" some da lista mas linha segue no banco com `arquivado=true`; foto sem loja não envia. Limpar dados de teste no fim.
- [ ] **Step 7:** `npm test` → PASS. Commit.

---

### Task 5: Aba Histórico e gráfico de preços

**Files:**
- Create: `app/grafico.js` (`graficoSVG(serie, { destaque: loja_id|null }) -> string`)
- Modify: `app/app.js`, `index.html`, `app/estilo.css`

**Interfaces:**
- Consumes: `idasDoHistorico`, `gastoPorMes`, `frequentes`, `seriePrecos` (Task 2); `listarHistorico`, `listarCupons`, `corrigirLoja` (Task 4).

- [ ] **Step 1:** `graficoSVG`: `viewBox` fixo (ex. 320×180), `width:100%`; eixo X por data (rótulos dd/mm nas pontas), eixo Y com mín/máx em R$; uma `<polyline>` + círculos por loja, cor por loja (paleta fixa de 3–5 cores legíveis em fundo claro); ponto de placa = losango ou círculo vazado; loja de `destaque` opaca e as outras com `opacity .3`; legenda abaixo. Ponto com `<title>` = "produto · R$ x · dd/mm" (toque mostra no celular via tap → preencher uma linha de texto abaixo do gráfico). Uma série com 1 ponto desenha só o ponto.
- [ ] **Step 2:** No detalhe do item, se a soma de pontos de alguma unidade ≥ 2 → botão "📈 histórico" que alterna o gráfico (um por unidade) com `destaque = estou`.
- [ ] **Step 3:** Botão "Histórico" no `<nav>` e `<main id="aba-historico">`: ao abrir carrega `listarHistorico` + `listarCupons`; mostra **Gasto por mês** (barras horizontais CSS: parte cupom sólida + parte estimada hachurada, valores em `brl`, rótulo "≈" no estimado), **Idas ao mercado** do mês corrente (`dd/mm · loja · N itens · R$` ou `≈ R$`, "coberta pelo cupom" quando for o caso; ✏️ abre a pergunta de loja da Task 4 e chama `corrigirLoja`), **O que costumo comprar** (top 15: `texto · N× · há D dias`).
- [ ] **Step 4:** `?v=7`. e2e: abrir aba Histórico com dados de teste (itens marcados + cupom de teste) mostra gasto e idas; item com 2+ preços mostra gráfico com `<polyline>`; screenshot 390×844 para conferir legibilidade. Limpar dados de teste.
- [ ] **Step 5:** `npm test` → PASS. Commit.

---

### Task 6: Publicar e ligar a tarefa agendada

- [ ] **Step 1:** `git push` (GitHub Pages publica `main`). Conferir Pages build e rodar o e2e contra o site publicado.
- [ ] **Step 2:** Tarefa `trig_011S2rByEVPyqSwh3BVD57Vu`: atualizar via `RemoteTrigger update` o prompt (incluir passo `avisar` e o caso "0 fotos → avisar e termine") e as variáveis `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_ID` no ambiente. Se a API não aceitar variáveis, pedir ao dono para adicioná-las no ambiente da tarefa em claude.ai (único passo manual).
- [ ] **Step 3:** `RemoteTrigger run` e conferir no log (`get_run_log`) que `avisar` rodou sem erro de variável.
- [ ] **Step 4:** Atualizar `README.md` (rotinas: bot, aba Histórico) e a memória do projeto (prefixo "não é do Pé no Freio" deixa de valer). Commit + push.
