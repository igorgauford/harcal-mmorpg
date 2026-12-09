# Itens e inventário (Etapa 7)

## Catálogo externo de itens (regra 8)

`server/data/items.json` — carregado por `server/src/items/catalog.ts`.
Categorias: `weapon`, `armor`, `helmet`, `boots`, `cape`, `necklace`,
`ring` (equipáveis, com `slot` e `bonuses`), `potion` (com `heal`),
`material`, `rare` e `pet`. Cada item define empilhamento
(`stackable`/`maxStack`) e preço-base (loja na Etapa 9).

## Inventário — regras no servidor

A lógica é pura e testável (`server/src/items/inventory.ts`):

- **Pilhas (stacks):** itens empilháveis completam pilhas existentes
  até o `maxStack` e depois abrem novas; **capacidade de 24 pilhas**
  na mochila (itens equipados não ocupam a mochila).
- **Equipar/desequipar:** um item por slot; equipar outro no mesmo
  slot devolve o anterior à mochila (troca); desequipar falha com a
  mochila cheia. Os **bônus são somados no servidor** e entram nos
  atributos de combate (`base + nível + equipamentos`), recalculados
  a cada mudança.
- **Usar (poções):** consome 1 e cura no servidor, limitado à vida
  máxima.
- Toda ação chega como intenção (`PICKUP`/`EQUIP`/`UNEQUIP`/
  `USE_ITEM` com ids) e é **validada no servidor** — categoria, slot,
  dono da pilha, quantidade. O cliente só exibe o resultado
  (`INVENTORY_UPDATE`, mensagem privada ao dono).

## Coleta de itens do chão

Drops de monstros (Etapa 6) viram `groundItems`. A coleta
(`PICKUP {groundItemId}`) valida no servidor: o item existe na sala,
a **distância** (≤ 56 px) e o **espaço** na mochila — com coleta
parcial quando só cabe parte da pilha. Mochila cheia ou longe
demais → aviso `SYSTEM` e o item fica no chão.

## Persistência e auditoria

- Migration `002_items.sql`: `character_inventory` (uma linha por
  pilha, com índice único parcial de um item por slot equipado) e
  `item_history` (auditoria).
- A sala mantém o inventário em memória durante a sessão e persiste
  o **snapshot** a cada mudança (transação: substitui as pilhas e
  grava os eventos). Convidados têm inventário só de sessão.
- **Auditoria:** toda movimentação com quantidade (coleta, uso,
  compra/venda nas próximas etapas) grava `item_history` com
  `qty_delta` e `reason` — nada entra ou sai do inventário sem
  deixar rastro.

## Cliente

Painel DOM (`client/src/ui/InventoryPanel.ts`, tecla **I**): seções
Equipado e Mochila com ícones por categoria; clique equipa,
desequipa ou usa (poção). Tecla **G** pega o item de chão mais
próximo. Protocolo v5.
