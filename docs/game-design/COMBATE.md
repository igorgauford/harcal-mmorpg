# Monstros e combate (Etapa 6)

## Catálogo externo de monstros (regra 8)

`server/data/monsters.json` — carregado por
`server/src/monsters/catalog.ts`. Cada monstro define: nome, sprite
(id do catálogo do cliente), nível, vida, ataque, defesa,
velocidade, `aggroRange`, `attackRange`, `attackCooldownMs`,
`xpReward`, faixa de moedas, `respawnMs` e `drops`
(`itemId`, chance, quantidade). Monstros de teste: **slime**,
**morcego** e **esqueleto**. Os pontos de nascimento ficam nos
arquivos de mapa (`monsterSpawns`).

## IA no servidor

Cada instância nasce no ponto do mapa e a sala simula:

- **Patrulha:** anda para pontos aleatórios dentro do raio do spawn.
- **Aggro:** percebe o jogador conectado mais próximo dentro de
  `aggroRange` e persegue (mesma colisão dos jogadores).
- **Ataque:** em `attackRange`, golpeia respeitando
  `attackCooldownMs`; dano = ataque − defesa do jogador (±20%,
  mínimo 1) — calculado por `server/src/combat/combat.ts` (funções
  puras, testadas).
- **Leash:** se a luta sair de ~2,5× o aggro + raio do spawn, o
  monstro desiste e volta ao ponto de nascimento.
- **Morte/respawn:** some do mundo e renasce no ponto de nascimento
  após `respawnMs`, com vida cheia.

## Ataque do jogador — validação total no servidor

- O cliente envia apenas `ATTACK` (sem alvo). O servidor impõe o
  cooldown oficial (450 ms), escolhe o monstro vivo **mais próximo**
  dentro de 60 px e calcula o dano (ataque derivado de nível +
  atributos-base − defesa do monstro, ±20%, mínimo 1).
- Não existe mensagem que informe dano, alvo ou resultado: um
  cliente modificado não consegue matar à distância nem acelerar
  golpes (teste de rajada incluído).
- Morte do monstro: XP e moedas ao matador (com subida de nível
  pela curva `totalXpForLevel`: nível L exige 50·L·(L+1) de XP
  total; level up restaura a vida e aumenta os atributos
  derivados). Personagem autenticado tem o progresso salvo
  (`saveCharacterProgress`).
- **Drops** viram entidades de chão sincronizadas (`groundItems`)
  — a coleta é da Etapa 7.

## Morte do jogador

Vida zerada → vida restaurada e **respawn na cidade**: se já está
na praça, volta ao spawn dela; em outro mapa, o servidor emite o
mesmo fluxo validado de portal (`SYSTEM` + `PORTAL` para a praça)
e o cliente troca de sala com o código.

## Cliente

Monstros interpolados (mesmo sistema dos jogadores remotos),
desenhados pelo asset do catálogo com **barra de vida**; itens de
chão como saquinhos brilhantes; HUD com vida/nível/XP/moedas;
ataque por **Espaço/J**. Protocolo v4 (`ATTACK`; `PlayerState`
ganhou hp/maxHp/level/xp/coins; estados `MonsterState` e
`GroundItemState` no shared).
