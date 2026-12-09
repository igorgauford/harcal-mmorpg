# Progressão e economia (Etapa 9)

## Curva de XP configurável

`server/data/progression.json`: `xpBase` (curva dos personagens:
XP total do nível L = base·(L−1)·L/2), `petXpBase`,
`attributePointsPerLevel` (3) e `maxLevel`. Carregada por
`server/src/economy/progression.ts`; nada de números mágicos no
código de combate.

## Pontos de evolução

- Cada nível ganho rende **3 pontos** (persistidos em
  `characters.attribute_points`).
- O jogador distribui com `ALLOCATE_POINT {attr}` (+1 ataque,
  +1 defesa, +5 vida máxima no atributo-base). O servidor confere o
  saldo antes de aplicar — sem pontos, recusa. O HUD do cliente
  mostra os botões apenas quando há pontos.

## Moedas com livro-razão

TODA movimentação passa por `applyCoinDelta`
(`server/src/economy/coins.ts`): transação com `SELECT ... FOR
UPDATE` no personagem, saldo nunca negativo, e linha em
`coin_transactions` com `delta`, `balance_after`, `reason` e
metadados. Motivos: `monster_loot`, `shop_buy`, `shop_sell`,
`quest_reward`. Extrato via `getCoinStatement`.

## Loja de NPC

- Configuração externa (`server/data/shops.json`): loja por NPC com
  itens à venda (preço do catálogo de itens) e `sellRatio` de
  recompra. Conversar com o NPC lojista (F) devolve também o
  `SHOP_UPDATE` com o catálogo.
- Comprar/vender valida no servidor: NPC existe **neste mapa**,
  **distância** ≤ 88 px, item consta na loja, espaço na mochila e
  saldo. Vender só aceita pilhas da mochila (nada equipado).
- **Idempotência anti-duplicação:** cada operação traz um
  `requestId` único do cliente; o resultado fica gravado em
  `shop_purchases` e uma repetição devolve o resultado **sem aplicar
  de novo** (sem cobrar duas vezes nem duplicar o item).

## Armazém

Depósito do personagem (48 pilhas, `character_storage`), mesmo
modelo de pilhas do inventário. Depositar/retirar exige estar perto
de **qualquer NPC**; valida posse, quantidade e capacidade dos dois
lados (movimento parcial se o destino encher). Persistido por
snapshot; convidados usam só em sessão.

## Missões por configuração

`server/data/quests.json`: missões de caça com NPC responsável,
alvo, quantidade e recompensas (XP, moedas, itens). Estado por
personagem em `character_quests`:

`available → active → completed → claimed`

- Aceitar/entregar exige o NPC certo e proximidade.
- O progresso avança nas mortes validadas pelo servidor.
- A entrega paga **uma única vez**: `claimed` é terminal e
  persistido; se os itens não couberem na mochila, a entrega é
  recusada sem consumir a missão.

## Ranking

`GET /ranking?page&size` — público, paginado, ordenado por nível e
XP, expondo só nome/nível/XP do personagem (nada de conta/e-mail).

## Cliente

Painéis DOM (`client/src/ui/EconomyPanels.ts`): loja (comprar e
vender), armazém (tecla **B**), missões (tecla **M**) e botões de
pontos de evolução no HUD. Protocolo v7.
