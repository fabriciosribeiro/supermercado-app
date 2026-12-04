# Histórico de preços, de compras, de acessos e bot próprio no Telegram — desenho

Data: 2026-12-04 · Tamanho: projeto (4 partes independentes, uma entrega)

## Intenção
A lista está em uso diário por dois moradores da mesma casa. O dono quer:
1. **Histórico de preços** de cada item, numa loja ou em todas, com gráfico legível no celular.
2. **Histórico de compras** para saber **quanto a casa gastou por mês** e **o que costuma comprar**.
3. **Registro de acessos** (por nome) para perceber se pessoas além dos dois moradores começaram a usar — o link foi mostrado a ~3 pessoas só como demonstração.
4. **Bot próprio no Telegram** que avisa quando as fotos foram processadas e quando aparece um usuário novo.

O dono está focado em outro projeto: nada aqui deve exigir atenção dele no dia a dia.

## Metas
- Gráfico de preço por item, uma linha por loja, filtrável pela loja de "Estou no:".
- Marcar um item = comprado (quem, quando, loja). Desmarcar desfaz.
- Gasto do mês = cupons (exato) + estimativa das idas sem cupom (marcada "estimado").
- "O que costumo comprar": itens mais comprados e data da última compra.
- Registro de cada abertura da página com o nome da pessoa.
- Aviso diário no Telegram (bot próprio): fotos processadas e nomes novos.

## Não-metas
- Separar casas / várias listas / login (decisão adiada até haver mais usuários; preferida: um link por casa).
- Gasto separado por pessoa (o nome fica gravado, mas só o total da casa é exibido).
- Aviso em tempo real; conversa com o bot (o bot só envia).
- Biblioteca de gráficos; zoom no gráfico.

## Anti-metas
- Perder histórico ao limpar a lista.
- Contar o mesmo cupom duas vezes (dois moradores fotografam o mesmo cupom).
- Misturar valor estimado com valor de cupom sem indicar.
- Gravar nomes reais, chat id ou token no repositório (é público).
- Mensagens no Telegram quando não aconteceu nada.

## Abordagens consideradas (escolhas do dono: A em todas)
- **Aviso/monitoramento:** A) no fim da tarefa diária de fotos que já existe ✔ · B) função no Supabase com aviso imediato — mais uma peça para manter, sem urgência real.
- **Histórico de compras:** A) na própria tabela `lista` (marcar grava data/loja; "tirar da lista" arquiva em vez de apagar) ✔ · B) tabela separada de compras — mais código para o cenário multi-casa que foi adiado.
- **Gráfico:** A) SVG desenhado à mão no JS ✔ · B) Chart.js vendorizado — peso extra para um gráfico simples.
- **Registro de compra:** na marcação do item ✔ · botão "Finalizar compra" — descartado: pessoas esquecem e a data ficaria errada.

## Decisões

### Banco (`supabase/schema.sql`)
- `lista`: novas colunas `pego_em timestamptz`, `loja_id text` (loja de "Estou no:" no momento da marcação, pode ser nula), `arquivado boolean not null default false`.
- `cupons` (nova): `cupom_id text pk`, `loja_id`, `data date`, `total numeric(10,2)`, `numero text` (número impresso, para detectar repetido), `foto_id uuid`, `enviado_por text`. Carga inicial a partir de `dados/precos-mercado/csv/cupons.csv` (C1…C10) via importador.
- `fotos`: novas colunas `enviado_por text`, `tirada_em timestamptz`.
- `lojas`: novas colunas `lat`, `lng` (double precision).
- `acessos` (nova): `id`, `nome text`, `quando timestamptz default now()`, `aparelho text` (user agent resumido). RLS: só `insert` com a chave; leitura só pelo service key.
- `private.config` ou variável de ambiente guarda a lista de nomes conhecidos e o último aviso enviado (nada disso no repositório).

### Página
- **Marcar:** grava `pego_por`, `pego_em = now()`, `loja_id` = "Estou no:". Desmarcar zera os três.
- **Loja da ida (pergunta + localização):** ao marcar um item, se "Estou no:" está vazio ou foi escolhido há mais de 3 h, abre a pergunta "Onde você está comprando?" com um botão por loja, "Outra loja…" e "Não estou comprando, só organizando" (este último marca sem loja e não pergunta de novo por 3 h). Ao abrir a pergunta, pede a localização do celular; se estiver a ≤ 300 m de uma loja conhecida, destaca essa loja. Permissão negada ou sem resposta em poucos segundos → pergunta sem destaque. A escolha sempre é da pessoa. Lojas ganham `lat`/`lng` (obtidas dos links do mapa).
- **"Estou no:" expira** 3 h depois de escolhido (guardar a hora da escolha no `localStorage`).
- **Corrigir depois:** na aba Histórico, cada ida tem ✏️ para trocar a loja (atualiza `loja_id` dos itens daquela ida).
- **Botão** "Limpar comprados" → **"Tirar os pegos da lista"**: marca `arquivado = true`. A lista mostra só `arquivado = false`.
- **Fotos:** envio grava `enviado_por` = nome do aparelho. Campo "Loja" começa **vazio** e é obrigatório (hoje vem preenchido com a 1ª loja, causando loja errada silenciosa); se "Estou no:" foi escolhido nas últimas 3 h, vem preenchido com ela. Sem localização aqui (a foto pode ser enviada dias depois). Grava `tirada_em` = data da foto (`File.lastModified`; sem ela, a hora do envio). Na placa, o preço usa a data de `tirada_em`; no cupom continua valendo a data e a loja impressas.
- **Acesso:** ao abrir a página (depois do nome conhecido), insere em `acessos`. No máximo 1 registro por aparelho a cada 30 min (controle no `localStorage`), para não poluir.
- **Gráfico de preço:** no detalhe aberto de um item com 2+ preços registrados, botão "📈 histórico" mostra um SVG responsivo (largura da tela): eixo X = data, eixo Y = preço, uma linha/cor por loja, pontos de placa com marcador diferente (oferta). Se "Estou no:" tem loja, destaca essa loja e esmaece as outras. Itens com 1 preço não mostram o botão. KG e UN nunca na mesma escala (um gráfico por unidade).
  *(call do Claude)* Série de cada loja = **menor preço do item naquela loja em cada data** (o mesmo critério da ★ da comparação); item ligado a um produto só usa esse produto. Tocar num ponto mostra produto, preço e data. "2+ preços" = 2+ pontos no gráfico.
- **Aba nova "Histórico"** (terceiro botão no topo):
  - **Gasto por mês** (últimos meses, barras simples): soma dos cupons do mês + estimado das idas sem cupom, com as duas partes visíveis.
  - **Idas ao mercado** do mês: data · loja · nº de itens · valor (cupom ou "≈ estimado").
  - **O que costumo comprar:** itens (texto normalizado) por frequência, com "última vez há N dias".

### Regras de cálculo (lógica pura em `app/logica.js`, testada)
- **Ida ao mercado** = itens com `pego_por` no mesmo dia (fuso de Manaus) e mesma `loja_id`. Itens marcados sem loja formam uma ida "loja não informada" daquele dia.
- **Cupom ↔ ida (regra A, escolha do dono):** um cupom substitui a estimativa de **todas as idas sem cupom do mesmo dia**, de qualquer loja — nunca conta em dobro; o custo aceito é perder a estimativa de uma 2ª loja no mesmo dia sem cupom. Cupom sem ida vira uma ida só com o cupom. Vários cupons no mesmo dia somam.
- **Estimativa de um item:** último preço conhecido do item (`resolverItem`) na loja da ida; sem preço nessa loja, o mais barato conhecido. Quantidade: 1 para UN; para KG, a quantidade mediana desse produto/categoria em cupons anteriores (`itens_cupom` não está no banco hoje → o builder decide se guarda quantidade em `precos` ou usa 1 kg). Sem preço algum → item conta na ida mas fica "sem valor".
- **Cupom repetido:** mesmo `loja_id` + `data` + `total` (ou mesmo `numero`, quando impresso) = repetido; a tarefa não grava o segundo e diz isso no resumo.

### Tarefa diária e Telegram
- Bot próprio `@lista_supermercado_bot`. `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID` ficam no `.env` local e no ambiente da tarefa agendada na nuvem — nunca no repositório.
- `scripts/nuvem.mjs`: comando novo `avisar ARQUIVO_RESUMO?` que monta e envia a mensagem: resumo das fotos (se houve) + nomes em `acessos` desde o último aviso que não estão na lista de conhecidos. Sem nada a dizer → não envia.
- *(call do Claude)* Nomes conhecidos ficam no banco (`private.config`, chave `nomes_conhecidos`), iniciados com os dois nomes que já aparecem em `lista.pego_por` — fora do repositório. Comparação sem maiúsculas/acentos. Nome novo é **avisado uma vez** e então entra na lista de conhecidos (a tarefa grava sozinha). Cada aviso traz o total de pessoas diferentes que já usaram, para o dono decidir quando retomar a separação de casas.
- `gravar` passa a gravar `cupons` (total, número, foto, `enviado_por` da foto) e recusar cupom repetido.
- `docs/processar-fotos.md`: o passo "0 fotos pendentes → termine" vira "→ rode `avisar` e termine"; no fim, sempre `avisar` com o resumo. Lançamento ganha o total do cupom.
- Some o prefixo "não é do Pé no Freio": o bot é exclusivo.

## Deixado para o builder
Nomes exatos de colunas/funções, cores do gráfico, layout da aba Histórico, se guarda quantidade dos itens de cupom, formato da mensagem do Telegram, como atualizar o ambiente da tarefa agendada.
