# Mundo — mapas, portais, NPCs e zonas (Etapa 5)

## Mapas por arquivo (configuração externa — regra 8)

Cada mapa é um JSON em `server/data/maps/<id>.json` (verdade do
servidor) com cópia idêntica em `client/public/assets/maps/<id>.json`
(renderização). Gerados por `tools/gen-maps.mjs`. Um mapa define:
grades `tiles`/`objects`, `solidTiles`, `spawn`, `portals`, `npcs`,
`zones` e `monsterSpawns` (tipos em `shared/src/types/world.ts`).

Regiões de demonstração (conectadas por portais):

| Mapa | Tamanho | Conteúdo |
|---|---|---|
| `praca` | 50×38 | Praça (zona city), lago, bosque, 3 NPCs fixos, portal → floresta |
| `floresta` | 60×45 | Clareira, mata densa, lago, NPC com rota, **área de monstros demarcada** (spawns de slime), portais → praça e → caverna |
| `caverna` | 40×30 | Câmara de pedra, lago subterrâneo, **área de monstros** (spawns de esqueleto), portal → floresta |

## Uma sala por mapa

O servidor define `world` (mapa inicial, compatibilidade) e
`world_<mapId>` para cada arquivo de mapa. A sala descobre o próprio
mapa pelo nome (`WorldRoom.onCreate`). Jogadores só veem quem está
no mesmo mapa. Mapas são carregados **sob demanda** pelo
`MapService` (cache com contagem de referências) — o servidor nunca
carrega o mundo inteiro de uma vez.

## Portais validados pelo servidor

1. O jogador pisa no tile do portal (checagem no tick de simulação).
2. O servidor emite um **código de transferência de uso único**
   (30 s, `systems/PortalService.ts`) ligado ao destino exato e
   envia `PORTAL {toMap, code}` ao cliente.
3. O cliente sai da sala e entra em `world_<destino>` apresentando
   o código; o `onJoin` o consome e nasce o jogador no tile de
   chegada. Código inválido/expirado/reutilizado → spawn padrão.
4. Personagem autenticado tem a posição do novo mapa salva na hora.
5. Cooldown anti-loop: quem chega por portal não redispara portais
   por 3 s; quem dispara um portal tem 5 s de cooldown.

O cliente **não pode** se teleportar: não existe mensagem de
posição; o nascimento em ponto de portal exige o código do servidor.

## NPCs

- Definidos no JSON do mapa: posição, sprite (id do catálogo do
  cliente), diálogo e rota opcional (`route` + `speed`).
- O servidor cria os NPCs no estado da sala e **simula as rotas**
  (movimento com a mesma colisão dos jogadores, pausa de 1,2 s em
  cada ponto). NPC sem rota fica fixo.
- Conversa: cliente envia `TALK_NPC {npcId}` (tecla **F** perto do
  NPC); o servidor confere a distância (≤ 88 px) e só então responde
  `DIALOGUE {name, lines}`. Longe demais → `SYSTEM` de recusa.

## Zonas

Retângulos nomeados no mapa (`city`, `forest`, `cave`,
`monster_area`...). `zoneAt` (shared) resolve a zona do ponto dos
pés — em sobreposição vence a menor (mais específica). O cliente
mostra a zona atual no HUD. As áreas de monstros desta etapa são
**demarcação** (com `monsterSpawns` declarados); os monstros em si
chegam na Etapa 6.

## Protocolo

Versão 3: mensagens novas `PORTAL`, `TALK_NPC`, `DIALOGUE`,
`SYSTEM` (em `shared/src/schemas/protocol.ts`) e
`JoinOptions.transferCode`.
