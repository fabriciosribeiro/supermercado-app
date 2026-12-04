# Processar fotos pendentes (tarefa agendada diária)

A tarefa roda na nuvem, sem a pasta `dados/`. Tudo é lido e gravado direto no Supabase
com `scripts/nuvem.mjs`, que usa as variáveis de ambiente `SUPABASE_SERVICE_KEY`,
`TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID` (bot próprio da lista).
Não faça commit nem push: o resultado fica só no banco.

## Passos

1. `node scripts/nuvem.mjs baixar`
   - Se disser 0 fotos pendentes, rode `node scripts/nuvem.mjs avisar` (avisa só se alguém novo
     abriu a lista) e termine com "Nenhuma foto pendente."
   - Cria `_scratch/nuvem/pendentes.json` (id, tipo, loja, obs, criado_em, tirada_em, enviado_por, arquivo)
     e `_scratch/nuvem/referencia.json` (lojas, categorias e produtos já existentes).
2. Abra cada arquivo de foto e leia os preços.
3. Escreva `_scratch/nuvem/lancamento.json`:

```json
{
  "fotos": ["<id de cada foto lida, inclusive as sem preço aproveitável>"],
  "itens": [
    { "foto_id": "<id>", "loja_id": "rufino_tancredo", "data": "2026-12-11",
      "origem": "placa", "descricao": "COXA FGO SADIA KG", "ean": null,
      "preco": 12.99, "unidade": "KG", "cupom_id": null,
      "nome": "Coxa de frango Sadia", "categoria": "Coxa de frango", "marca": "Sadia" }
  ],
  "cupons": [
    { "cupom_id": "C-rufino_tancredo-00264666", "foto_id": "<id>", "loja_id": "rufino_tancredo",
      "data": "2026-12-04", "total": 497.59, "numero": "00264666" }
  ]
}
```

4. `node scripts/nuvem.mjs gravar _scratch/nuvem/lancamento.json`
5. Escreva o resumo em `_scratch/nuvem/resumo.txt`: quantas fotos, quantos preços por loja, total de
   cada cupom, cupons repetidos e a lista de leituras duvidosas ou puladas. Texto simples, sem markdown
   (vai para o Telegram e é lido no celular).
6. `node scripts/nuvem.mjs avisar _scratch/nuvem/resumo.txt` e termine com o mesmo resumo.

## Regras de leitura

- **Loja:** use `loja` da foto (é um `loja_id` de `referencia.json`). Só troque se a
  foto mostrar claramente outra loja (nome no cupom) e diga isso no resumo.
- **Data:** cupom usa a data impressa. Placa usa a data de `tirada_em` (quando a foto foi tirada)
  no fuso de Manaus (UTC−4); sem `tirada_em`, a de `criado_em`.
- **Cupom:** `origem: "cupom"`, uma linha por item, `ean` quando impresso,
  `cupom_id` = `C-<loja_id>-<número do cupom>`, `preco` = preço unitário.
  Confira se a soma bate com o total do cupom; se não bater, revise antes de gravar.
  Cada cupom também entra em `cupons` com o **total impresso** e o número do cupom (`numero`,
  sem inventar: se não estiver legível, `null`). O mesmo cupom em duas fotos (duas pessoas
  fotografaram) é gravado uma vez só: `gravar` avisa os repetidos; ponha isso no resumo.
- **Placa:** `origem: "placa"`, `descricao` como está escrita na placa (com marca e peso).
- **Unidade:** `KG` para preço por quilo (granel, carnes, hortifrúti); `UN` para o resto.
  Preço por 100 g não entra (não há unidade para isso).
- **Categoria:** reutilize uma de `referencia.json` sempre que servir. Cortes são
  categorias diferentes: coxa, coxinha da asa, asa, sobrecoxa e peito de frango não se
  misturam; o mesmo vale para cortes bovinos e suínos. Nunca use "Frango" ou "Carne"
  genéricos. Crie categoria nova só para um produto realmente diferente, com nome curto
  no mesmo estilo (ex.: "Leite em pó", "Goma de tapioca").
- **Produto já existente:** se `referencia.json` já tem o produto, a `descricao` deve
  gerar a mesma chave (EAN, ou a descrição sem "KG", "A GRANEL", "UND").
- **Dúvida:** dígito cortado, preço coberto ou ilegível → não invente. Pule o item e
  liste no resumo. A foto entra em `fotos` mesmo assim, para não ser lida de novo.
