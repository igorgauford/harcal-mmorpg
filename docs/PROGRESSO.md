# Progresso do projeto — Harcal Stone Online (MMORPG novo)

Documento de progresso (regra permanente 18). Atualizado ao fim de cada etapa
com: o que foi feito, arquivos criados/modificados, testes executados e
resultados, e pendências.

Regras do projeto: ver `REGRAS-DE-DESENVOLVIMENTO.md` na raiz.

---

## Etapa 1 — Arquitetura (CONCLUÍDA antes desta sequência)

Monorepo npm workspaces: `client` (Phaser 3.90 + TypeScript + Vite),
`server` (Node + TypeScript + Colyseus 0.15.57 + Express + pg + pino),
`shared` (tipos/protocolo/erros/constantes). Sala `world` como encanamento
de transporte, `GET /health`, logs estruturados, tratamento de erros,
ambientes dev/prod, `.env.example`, `docker-compose.yml` (PostgreSQL).
Build e typecheck verdes; servidor e cliente sobem; `/health` OK.
Commit: `etapa-1: arquitetura base ...`.

## Preparação (2026-12-09)

- `REGRAS-DE-DESENVOLVIMENTO.md` gravado na raiz com as 18 regras do usuário.
- Git inicializado; commit da Etapa 1 feito.
- **Reorganização para a árvore oficial do usuário:**
  - `shared/src` → `types/`, `constants/`, `schemas/` (types.ts,
    constants.ts, protocol.ts, errors.ts movidos; `index.ts` atualizado).
  - `server/src/db/` → `server/src/database/`; criadas as pastas
    `entities/ combat/ monsters/ items/ pets/ accounts/ systems/`.
  - `client/src/net/` → `client/src/network/`; criadas as pastas
    `entities/ players/ monsters/ pets/ maps/ animations/ ui/ systems/`
    e `client/public/assets/`.
  - `docs/` → `architecture/` (ARQUITETURA.md, COMANDOS.md), `database/`,
    `game-design/`; README atualizado.
  - Build completo após a reorganização: **verde** (shared, server, client).
- **PostgreSQL na VM:** Docker não está disponível na VM. O PostgreSQL 16
  foi instalado via `apt` (pacote `postgresql`) e é executado localmente
  como serviço do sistema; usuário/banco de desenvolvimento `harcal`
  (mesmas credenciais do `.env.example` / docker-compose). O
  `docker-compose.yml` continua no projeto para ambientes com Docker.

## Etapa 2 — Motor visual 2D (CONCLUÍDA)

- **Shared:** `src/types/world.ts` — tipos de mundo (MapData, Direction,
  PortalDef, NpcDef, ZoneDef, MonsterSpawnDef) + funções puras de
  direção, colisão e chunks; constantes `TileConstants`/`PlayerConstants`.
- **Assets de teste** gerados proceduralmente (`tools/png.mjs`,
  `tools/gen-test-assets.mjs`): tileset 8 tiles 32×32, spritesheets
  3×4 (hero, 3 NPCs, 3 monstros, 3 pets) em `client/public/assets/`.
- **Mapa de teste** `praca` 50×38 (`tools/gen-maps.mjs` →
  `server/data/maps/` + `client/public/assets/maps/`): praça de pedra,
  lago, bosque, muros, 1 NPC de exemplo.
- **Cliente:** módulos separados — `animations/AnimationManager`,
  `maps/MapLoader`, `maps/ChunkManager` (objetos por chunk + Y-sort),
  `systems/InputSystem` (WASD/setas + joystick analógico),
  `systems/CameraController`, `players/LocalPlayer` (movimento contínuo
  com colisão + reporte de posição), `players/RemotePlayer`;
  `BootScene` com preload; `WorldScene` orquestrando.
- **Testes:** `client/test/world.test.ts` — 5/5 passando (direções,
  colisão no mapa real, deslize em parede, chunks). Build do cliente
  verde; smoke test do `vite preview` (página, mapa e tileset HTTP 200).
- Doc: `docs/architecture/MOTOR-VISUAL.md`.
- Pendência conhecida: validação visual em tela (animação/joystick) é
  manual; o chunking cobre os objetos — a camada de chão usa culling
  por tiles.

> **MUDANÇA DE DIREÇÃO (2026-12-09, decisão do usuário):** o cliente
> NÃO usa mais Phaser. O motor visual foi reimplementado como
> **renderizador 2D próprio em HTML5 Canvas + TypeScript** (controle
> total de mapas/personagens/animações/câmera/colisões/renderização,
> sem depender do Phaser; Grow Stone Online só como referência de
> estilo). A troca foi só na camada de renderização do cliente:
> módulos novos em `client/src/engine/` (Game/Assets), `maps/`,
> `animations/`, `entities/`, `systems/` (Camera/InputSystem),
> `players/` e `scenes/` em TS puro; a lógica pura (shared) e os
> assets/mapas de teste foram reaproveitados. Servidor, shared, banco
> e protocolo NÃO mudaram. A dependência `phaser` foi removida do
> cliente; o bundle caiu de ~1,5 MB para ~95 kB. Testes do cliente:
> **7/7** (incl. frames de animação e câmera do motor próprio).
> Commit específico: `cliente: substitui Phaser por renderizador 2D
> próprio em Canvas`.

## Etapa 3 — Multiplayer autoritativo (CONCLUÍDA)

- **Protocolo (shared):** `PROTOCOL_VERSION` 2; mensagem `INPUT`
  `{dx, dy, seq}` substitui o transporte de posição — o cliente NUNCA
  define a própria posição. `PlayerState` ganhou `dir`, `moving`,
  `connected`, `mapId`; constantes de tick/reconexão/limite.
- **Servidor:** `WorldRoom` autoritativa — simulação em tick de 20 Hz
  com velocidade oficial e `moveWithCollision` do shared; nickname
  validado; `MapService` carrega mapas sob demanda; reconexão com
  `allowReconnection` (janela por env, padrão 30 s); `maxClients` por
  env `ROOM_MAX_CLIENTS`. Correção importante: `useDefineForClassFields:
  false` no tsconfig do servidor (sem isso os Schemas do Colyseus não
  sincronizavam).
- **Cliente (motor próprio):** predição local + reconciliação;
  remotos com interpolação por snapshots (~120 ms); envio de entrada
  com heartbeat; reconexão automática com o token guardado.
- **Testes:** `server/test/multiplayer.test.ts` — **5/5** com dois
  clientes reais (visibilidade mútua, limite de velocidade, colisão,
  reconexão, sala cheia). Build completo verde; testes do cliente 7/7.
- Doc: `docs/architecture/MULTIPLAYER.md`.

### Carregador de assets do motor + regra do catálogo (requisito do usuário, entre as Etapas 3 e 4)

- `client/src/engine/AssetManager.ts` (evolução do antigo AssetLoader, sem duplicar sistema):
  - `loadTileset(nome, caminho)` — async, formato REAL do Pacote 01 (manifest.json + sheet + JSON de coordenadas nome→{x,y,w,h}; ids vêm do manifest), **cache por nome** (2ª carga não baixa de novo), erro logado e propagado se faltar arquivo.
  - `loadCatalog(caminho)` — catálogo genérico (personagens/monstros/pets/construções/itens): entradas com id, name, category, sheet, dimensões de frame/rect e animations. `getAsset(id)` resolve qualquer asset pelo id — **regra do catálogo: nenhum sprite aleatório; Boss 50/Pet 100 futuros entram só por configuração**.
  - `registerStripTileset` — compatibilidade com mapas antigos sem manifest.
- `client/src/engine/Renderer.ts`: `drawTile({tileset, tileId, x, y})` (resolve coordenadas do JSON do pacote) e `drawSprite({asset, frame, x, y})` (pelo id do catálogo).
- Integração: `MapView` desenha o chão via `Renderer.drawTile`; mapas gerados referenciam `tileset: {name: "teste", manifest: "assets/tilesets/teste/manifest.json"}`; `BootScene` carrega `assets/catalogo.json` (10 assets de teste); `EntityRenderer.drawCharacter` desenha a partir do asset do catálogo.
- Contrato documentado em `docs/game-design/CATALOGO-DE-ASSETS.md` (inclui a ordem de trabalho oficial 1–9 do usuário).
- Testes: `client/test/assets.test.ts` — **6 novos testes** (carga do pacote real de teste, resolução por tileId, cache, erro 404, drawTile com retângulo certo, catálogo por id/categoria/frameRect, drawSprite). Cliente: **13/13**.
- Smoke: preview servindo `/assets/catalogo.json` e `/assets/tilesets/teste/{manifest.json,coords.json,sheet.png}` com HTTP 200.
- ⚠️ **PENDÊNCIA registrada:** o Pacote 01 real ainda NÃO está em `assets/tilesets/` (só README/.gitkeep na verificação). O loader foi implementado e testado contra o formato documentado com um pacote de teste idêntico; quando o pacote real for entregue e validado pelo usuário, a integração é só apontar o manifest nos mapas.

### Etapa 4 — andamento (2026-12-09, sessão retomada após compactação)

- Código da Etapa 4 conferido no disco (shared/accounts, migrations, service, routes, tokens, password, WorldRoom.onAuth, AuthClient do cliente) e **build completo verde**.
- Testes de integração escritos: `server/test/accounts.test.ts` (cadastro/login/hash/nomes/sessão/logout/exclusão/acesso cruzado/posição persistida).
- **Bug real encontrado e corrigido:** no Colyseus 0.15.57 o retorno do `onAuth` fica em `client.auth`, NÃO em `client.userData` — o `onJoin` lia `userData` e todo jogador autenticado entrava como convidado. Corrigido em `WorldRoom.onJoin` (verificado no código-fonte do @colyseus/core instalado).
- Ajustes de teste às formas reais da API (respostas "cruas": /auth/me devolve a conta, /characters devolve array/personagem direto, DELETE/logout devolvem 204).
- ⚠️ **Ambiente:** a VM foi substituída no meio da sessão e a instalação apt do PostgreSQL se perdeu (binários fora de `~/workspace` não persistem). Reinstalação em andamento; após concluir: recriar role/bancos, repetir a suíte do servidor e só então commitar a Etapa 4.

### Etapa 4 — CONCLUÍDA (2026-12-09)

- PostgreSQL restaurado após a troca da VM (reinstalação apt + role/bancos recriados; procedimento registrado em `docs/database/BANCO-DE-DADOS.md`).
- Suíte do servidor: **7/7** (2 de contas: hash scrypt + fluxo completo cadastro→login→personagens→refresh/logout→exclusão→posição persistida na sala; 5 de multiplayer sem regressão). Cliente: **13/13**. Build completo verde.
- Documentação: `docs/database/BANCO-DE-DADOS.md` (provisão do banco, migrations, tabelas, segurança, persistência em jogo).
- Arquivos principais: `shared/src/types/accounts.ts`, `server/src/database/{migrate.ts,migrations/001_accounts_characters.sql}`, `server/src/accounts/{password,tokens,service,routes}.ts`, `server/src/rooms/WorldRoom.ts` (onAuth + client.auth), `client/src/network/AuthClient.ts`, `server/test/accounts.test.ts`.

## Etapa 5 — Mundo (2026-12-09) ✅

- **Mapas por arquivo** (gerador `tools/gen-maps.mjs`): 3 regiões conectadas — `praca` (cidade), `floresta`, `caverna` — com portais, NPCs, zonas e `monsterSpawns` declarados. Tile novo 8 "portal" no pacote de tileset de teste.
- **Uma sala por mapa:** servidor define `world` + `world_<mapId>` por arquivo de mapa; a sala descobre o mapa pelo nome; `MapService` carrega sob demanda com refcount (já existia).
- **Portais validados:** `server/src/systems/PortalService.ts` — código de uso único (30 s) emitido ao pisar no tile; `onJoin` consome e posiciona no destino; personagem autenticado tem a posição salva; cooldowns anti-loop (5 s/3 s). Protocolo v3: `PORTAL`, `JoinOptions.transferCode`.
- **NPCs no servidor:** schema `Npc` no estado; fixos e com rota simulada (colisão compartilhada, pausa por ponto); conversa `TALK_NPC` com **checagem de distância (≤88 px)** → `DIALOGUE` ou recusa `SYSTEM`.
- **Zonas:** `zoneAt` no shared (sobreposição → menor vence; correção feita a partir de teste) e nome da zona no HUD do cliente.
- **Cliente:** `NetworkClient.transfer()` (sai/entrar com código, sem disparar reconexão), NPCs interpolados desenhados pelo asset do catálogo (`sprite`), tecla **F** conversa, troca de mapa recarrega MapView/chunks/câmera.
- Testes: `server/test/world.test.ts` — **5 novos, suíte do servidor 12/12**; cliente 13/13; build verde; smoke: os 3 mapas servidos pelo preview (HTTP 200).
- Doc: `docs/game-design/MUNDO.md`.

## Etapa 6 — Monstros e combate (2026-12-09) ✅

- **Catálogo externo:** `server/data/monsters.json` + `server/src/monsters/catalog.ts` — slime, morcego e esqueleto com atributos/aggro/cooldown/XP/moedas/drops/respawn por configuração. Spawns novos nos mapas (slime na clareira da floresta, esqueleto perto do spawn da caverna) via `tools/gen-maps.mjs`.
- **Regras puras:** `server/src/combat/combat.ts` (dano ±20% mín. 1, curva de XP `50·L·(L+1)`, atributos derivados do nível) com testes unitários.
- **IA no servidor** (`WorldRoom.simulateMonsters`): patrulha no raio do spawn, aggro no mais próximo, perseguição com colisão, ataque com cooldown do catálogo, leash, respawn no ponto de nascimento.
- **Ataque validado:** mensagem `ATTACK` sem alvo; servidor impõe cooldown (450 ms), escolhe o monstro mais próximo (≤60 px) e calcula o dano. Morte → XP/moedas (level up restaura vida e persiste progresso do personagem), **drops viram `groundItems`** sincronizados (coleta na Etapa 7).
- **Morte do jogador:** respawn na praça (posição direta se já nela; senão fluxo de portal validado + aviso).
- **Cliente:** monstros interpolados com barra de vida pelo asset do catálogo, itens de chão desenhados, HUD de vida/nível/XP/moedas, ataque por Espaço/J. Protocolo v4.
- Testes: `server/test/combat.test.ts` — **5 novos, suíte do servidor 17/17** (inclui rajada de ataques limitada pelo cooldown e luta completa com drop); cliente 13/13; build verde.
- Doc: `docs/game-design/COMBATE.md`.

## Etapa 7 — Itens e inventário (2026-12-09) ✅

- **Catálogo externo:** `server/data/items.json` + `server/src/items/catalog.ts` — 17 itens nas categorias do briefing (armas, armaduras, capacetes, botas, capas, colares, anéis, poções, materiais, raros, de pets), com slot/bônus/cura/empilhamento/preço por configuração.
- **Lógica pura testável:** `server/src/items/inventory.ts` — pilhas com maxStack, capacidade de 24 pilhas na mochila, equipar com troca no slot, desequipar com mochila cheia falha, soma de bônus.
- **Servidor valida tudo:** mensagens `PICKUP`/`EQUIP`/`UNEQUIP`/`USE_ITEM`; coleta com distância (≤56 px) e espaço (coleta parcial), recálculo de atributos de combate com equipamentos (maxHp limitado), poções com cura no servidor. `INVENTORY_UPDATE` privado ao dono. Protocolo v5.
- **Persistência e auditoria:** migration `002_items.sql` (`character_inventory` + `item_history`); snapshot transacional a cada mudança (`server/src/items/service.ts`); convidados com inventário de sessão.
- **Cliente:** painel DOM de inventário (tecla I; equipar/desequipar/usar por clique), tecla G coleta o item mais próximo.
- Testes: `server/test/items.test.ts` — **3 novos, suíte do servidor 20/20** (lógica pura + fluxo autenticado completo: matar → drop → coleta à distância recusada → coleta válida → reentrar e ver o item vindo do banco → auditoria `pickup` em item_history); cliente 13/13; build verde.
- ⚠️ **Ambiente:** a VM foi substituída de novo e o PostgreSQL se perdeu outra vez; restauração padronizada em `tools/setup-postgres.sh` (idempotente — instalar/criar papel e bancos). Rodar após qualquer troca de VM.
- Doc: `docs/game-design/ITENS.md`.

## Etapa 8 — Pets (2026-12-09) ✅

- **Catálogo externo:** `server/data/pets.json` + `server/src/pets/catalog.ts` — 6 espécies (3 chocáveis + 3 evoluções) com raridade, atributos, passiva e evolução por configuração.
- **Regras puras:** `server/src/pets/pets.ts` — curva de XP do pet, resolução de evolução em cadeia, sorteio do ovo ponderado por raridade (rng injetável).
- **Persistência:** migration `003_pets.sql` (`character_pets`, um ativo por personagem via índice único parcial) + `server/src/pets/service.ts` (criar/listar/ativar transacional/XP com evolução).
- **No mundo:** invocar/guardar com validação de posse; entidade sincronizada que **segue o dono com colisão** (velocidade da espécie; teleporte de resgate >400 px); XP integral das mortes do dono; **passiva aplicada nos atributos de combate do dono** no servidor; ovo misterioso (item) choca pet ao usar; pet ativo recarregado ao entrar.
- **Cliente:** pets interpolados pelo asset do catálogo + painel DOM de pets (invocar/guardar). Protocolo v6.
- Testes: `server/test/pets.test.ts` — **3 novos, suíte do servidor 23/23** (regras puras, evolução via serviço no banco, fluxo completo chocar→invocar→seguir→XP→guardar→persistir). Cliente 13/13; build verde.
- Nota de teste: `server/test/test-env.ts` fixa o ambiente do processo de teste antes de qualquer import do servidor (o config lê o ambiente uma vez).
- Doc: `docs/game-design/PETS.md`.

## Etapa 9 — Progressão e economia (2026-12-09) ✅

- **Curva configurável:** `server/data/progression.json` + `server/src/economy/progression.ts` (xpBase, petXpBase, pontos/nível, teto); combate parametrizado.
- **Pontos de evolução:** +3 por nível, `ALLOCATE_POINT` validado pelo saldo no servidor, persistidos (`characters.attribute_points`, migration 004) e aplicados no atributo-base.
- **Livro-razão de moedas:** `server/src/economy/coins.ts` — transação com trava de linha, saldo nunca negativo, `coin_transactions` com saldo resultante e motivo; loot de monstros migrado para o razão.
- **Loja de NPC:** `server/data/shops.json` (Tomás vende poções/equipamentos básicos/ovo; recompra a 50%); proximidade + catálogo + espaço + saldo validados; **idempotência por `requestId`** em `shop_purchases` (repetir não duplica — testado).
- **Armazém:** `character_storage` (48 pilhas), mover perto de qualquer NPC, persistido.
- **Missões por config:** `server/data/quests.json` (2 missões de caça), estado persistido `character_quests`, progresso nas mortes validadas, **recompensa uma única vez** (`claimed` terminal; mochila cheia recusa a entrega sem consumir).
- **Ranking:** `GET /ranking` paginado (nível/XP, sem dados de conta).
- **Cliente:** painéis de loja/armazém (B)/missões (M) e botões de pontos no HUD. Protocolo v7.
- Testes: `server/test/economy.test.ts` — **5 novos, suíte do servidor 28/28** em execuções repetidas (uma falha intermitente de timing observada uma vez num fluxo longo; suíte verde nas demais). Bancos de teste agora são POR ARQUIVO (`harcal_test_*`) para os arquivos paralelos não apagarem dados uns dos outros. Cliente 13/13; build verde.
- Doc: `docs/game-design/PROGRESSAO-ECONOMIA.md`.

## Etapa 10 — Social (2026-12-09) ✅

- **Chat** (`server/src/social/ChatService.ts`, processo-wide): local (mapa), global (todos os mapas), privado por nome e sistema; identidade imposta pelo servidor; **rate limit** 500 ms/5 por 5 s; bloqueio impede privado (sem revelar motivo).
- **Moderação por ROLE:** `/kick <nome>` e `/anunciar <texto>` só com `accounts.role = 'admin'` (viaja no token — promover exige novo login); kick registrado em log. Nunca por nome.
- **Amigos/clãs/bloqueios/denúncias/perfil** via HTTP `/social/*` (migration 005): pedidos com direção e online em tempo real; perfil público SEM e-mail; clãs com nome único, liderança transferível e dissolução ao esvaziar.
- **Party** (`PartyService.ts`): convite com expiração (60 s), aceite, membros entre mapas, liderança automática, sai ao desconectar.
- **Cliente:** ChatPanel (Enter, /g, /w), SocialPanel (tecla O: party/amigos/clãs), SocialClient HTTP. Protocolo v8.
- Testes: `server/test/social.test.ts` — **6 novos** (chat 3 canais, rate limit, HTTP completo, bloqueio no privado, party entre mapas, kick por role). Suíte do servidor **34/34** (uma execução teve 2 falhas intermitentes de timing em fluxos longos; verde na reexecução). Cliente 13/13; build verde. Banco de teste próprio `harcal_test_social` (lição: o DROP precisa incluir `schema_migrations`).
- Doc: `docs/game-design/SOCIAL.md`.

## Etapa 11 — Interface (2026-12-09) ✅

- **Tela inicial completa** (`client/src/ui/LoginScreen.ts`): restaura sessão salva, login/cadastro, seleção de personagens (jogar/excluir com confirmação por nome exato), criação com validação compartilhada + aparências do catálogo, e entrada como convidado. A cena recebe a MESMA `AuthClient` da tela: join autenticado e **portal mantém token+characterId** (correção: antes a transferência perdia a sessão).
- **HUD com barras:** vida e XP em barras + números; a fração de XP é calculada no servidor (`xpProgress` no estado, `xpProgressFraction` sobre a curva configurável) e sincronizada — o cliente não recalcula a curva.
- **Minimapa** (`client/src/ui/Minimap.ts`): mapa proporcional com cores por tile/objeto e marcadores (jogador/jogadores/NPCs/monstros/pets), ~6 atualizações/s; funções puras testadas.
- **Menu de NPC** (`client/src/ui/DialoguePanel.ts`): diálogo em painel com atalhos Loja (só quando há loja)/Missões/Armazém/Fechar; fecha sozinho ao afastar >120 px.
- **Configurações** (`client/src/ui/SettingsPanel.ts` + `client/src/systems/Settings.ts`): **zoom 0,6–2,5 SOMENTE pelo painel** (botão ⚙ ou tecla C), mostrar nomes/chat/minimapa, persistidas em localStorage com normalização segura.
- **Aparências no estado:** `Player.appearance` sincronizado (protocolo v9); cada jogador é desenhado com o asset do catálogo da sua aparência persistida.
- **Responsividade:** media query ≤760 px (minimapa menor, painéis em folha inferior com rolagem, chat compacto, HUD limitado).
- Testes: cliente **20/20** (7 novos de interface: configurações, minimapa, menu de NPC) e `server/test/interface.test.ts` **3/3** (fração de XP). Build completo verde.
- Doc: `docs/game-design/INTERFACE.md`.

## Etapa 12 — Prontidão para teste público (2026-12-09) ✅

- **Auditoria de segurança:** nenhum segredo no frontend (busca por JWT_SECRET/DATABASE_URL/senhas em client/shared: limpa); `.env` fora do Git; senhas com scrypt; refresh tokens com hash + rotação. **Correção aplicada:** em `NODE_ENV=production` o servidor agora se recusa a subir sem `JWT_SECRET` próprio (≥32 caracteres) — antes havia um padrão de desenvolvimento público como fallback (`server/src/config.ts`).
- **Persistência após restart:** teste novo `server/test/persistence.test.ts` (banco `harcal_test_persistence`) — mata o processo e religa: login funciona e o personagem é o mesmo (id idêntico). ✅
- **Backup/restore REAIS:** `pg_dump -Fc` (37.075 bytes) do banco de teste social + `pg_restore` em banco novo: accounts 7=7, characters 7=7. Procedimento documentado.
- **Teste de carga MEDIDO** (`tools/load-test.mjs`, resultado bruto em `tools/load-test-result.json`): bots convidados na praça, fases cumulativas com 10 s andando — 20/50/100 joins, **0 falhas, todos vivos ao fim de cada fase**, join médio 11–15 ms (p95 ≤ 54 ms), RSS do servidor 65 MB, health final `ok`/`db up`. **Ponto de ruptura não encontrado até 100 — não medido além disso.**
- **Ambientes e atualização:** `docs/IMPLANTACAO.md` (dev/homologação/produção, variáveis, subida do zero, processo de atualização com migrations aditivas, backup, limites).
- **Relatório de prontidão:** `docs/RELATORIO-PRONTIDAO.md` — 16 verificações com resultado individual e limitações declaradas (instância única para chat/party, intermitência ocasional de timing na suíte longa, arte de teste procedural, validação em navegador real como próximo passo).
- **README** reescrito e completo (estrutura, sistemas por etapa, comandos dev/prod, controles, docs).
- Verificação final: build completo verde, typecheck verde, servidor **38/38**, cliente **20/20**.

## Integração da arte real + cidade/floresta demo (2026-12-09) ✅

Itens 7 e 8 da ordem de trabalho: os pacotes aprovados entraram no motor e os 3 mapas demo foram reconstruídos com arte real. `assets/` foi somente LIDO nesta etapa.

- **Assets no Git:** commit próprio com o que faltava dos Pacotes 01–05 (expansão 2 do Pacote 04, construções e itens do Pacote 05) — conteúdo intacto.
- **Catálogos no motor (sub-etapa 1):** `tools/sync-assets.mjs` copia os PNGs dos pacotes para `client/public/assets/` e gera os catálogos no formato do motor: tileset `reais` (129 tiles do Pacote 01; sólido = terreno-base água/lava, transições pelo terreno de baixo), `catalogo.json` (24 personagens + 86 monstros/pets com animações 4×4 reais), `catalogo-mundo.json` (146 decor + 22 construções, com âncora/pegada/colisão) e `catalogo-itens.json` (86 itens). Motor: `CatalogAnimation.idleFrame` + `frameIndexForAnimation` (folhas reais usam idle fora do ciclo; legado 3×4 continua como fallback), carga de catálogo em paralelo, `BootScene` carrega os 3 catálogos. Sprites procedurais de teste saíram do catálogo (o tileset `teste` fica como fixture dos testes do AssetManager).
- **Mapas demo reais (sub-etapa 2):** `tools/gen-maps.mjs` reescrito. `MapData` ganha `decor`, `buildings` e `solidCells` (colisão DERIVADA dos manifests: decor bloqueia a linha da âncora na largura da pegada; construções usam os `tilesColisao` do Pacote 05). Praça = cidade com 12 construções, fonte, 8 NPCs do Pacote 03 nos seus postos (mercador na loja, ferreiro na forja, guarda no portão/spawn, ancião na praça, sacerdote na igreja, taverneira, fazendeiro, pescador); floresta com clareiras, trilhas, círculo de pedras e zonas de monstros; caverna com câmara de cristais e lago de lava. Cliente desenha os posicionamentos com âncora e Y-sort (grupos em loop alternam frames). Compatibilidade preservada: tamanhos, spawns, portais, rota da viajante e pontos de spawn originais mantidos. A fonte foi para o terço oeste da praça: no centro, ela prendia a caminhada spawn→loja (teste de economia).
- **Configs de jogo (sub-etapa 3):** `tools/gen-game-configs.mjs` gera de `assets/`: `monsters.json` com os 64 monstros do Pacote 04 (atributos por tier; slime_verde/morcego/esqueleto com os atributos históricos exatos), `pets.json` com as 22 espécies (raridade por tier, evoluções cachorro→lobinho, gato→tigrinho, papagaio→coruja; chocáveis marcados por config — `hatchableSpecies` não tem mais lista hardcoded), `items.json` com os 86 itens do Pacote 05 somados aos 17 existentes (slot `shield` novo; bônus/preço por tier; campo `icon`). Aparências = heróis do Pacote 03 (`APPEARANCE_CATALOG`); defaults `hero` → `hero_male`. Missão de slimes aponta para `slime_verde`; a loja do Tomás vende também espada de ferro, poção de vida e pão.
- **Teste de integração novo:** `server/test/assets-integration.test.ts` (4 testes) valida mapas × catálogos × configs: mapas idênticos servidor/cliente, `solidCells` == colisão recomputada dos manifests, pontos críticos caminháveis (incl. destino de portal em outro mapa — pegou a chegada da caverna bloqueada por uma árvore, corrigido), sprites/drops/evoluções/ícones/aparências consistentes.
- **Prova visual:** `tools/render-previews.py` gera `previews-integracao/cidade.png`, `floresta.png` e `caverna.png` a partir dos dados reais dos mapas.
- **Verificação:** build completo e typecheck verdes; cliente 21/21; servidor 42/42 (38 + 4 de integração) na execução final (a intermitência de timing conhecida apareceu uma vez no teste de pontos de evolução e não se repetiu).
- **Pendências declaradas:** pás do moinho (`moinho_pas`) ainda não animam no mapa (peça separada do Pacote 05); ícones reais dos itens estão no catálogo do cliente, mas o painel de inventário ainda usa os glifos por categoria; validação logada em navegador real continua sendo o próximo passo (como na Etapa 12).

## Integração 5 — Expansão do Pacote 05 + pendências da integração (2026-12-09) ✅

Fecha o que a integração principal não cobriu: o lote "expansao" do Pacote 05 (+22 construções, +86 ícones) entrou nos catálogos, a cidade ganhou o bairro novo, as pás do moinho giram e o inventário mostra os ícones reais. `assets/` foi somente LIDO.

- **Re-sync completo (5a, `e4917db`):** `tools/sync-assets.mjs` e `tools/gen-game-configs.mjs` rodados de novo — `catalogo-mundo.json` com as **44 construções** (190 entradas com a decoração), `catalogo-itens.json` com os **172 itens** e `server/data/items.json` com **189 itens** (17 legados preservados + 172 do pacote; slot `shield` mantido). O sync agora também propaga `rotatingPart`/`partOf` das construções e `slot`/`tier`/`packCategory` dos itens. **Slots novos `brinco` e `pulseira`:** o sistema de equipamentos é genérico sobre `ItemDef.slot` e `equipped_slot` é texto livre no banco (sem enum), então os dois entraram como slots equipáveis de verdade (`EquipSlot`/`ItemCategory` estendidos, bônus por tier na tabela do gerador) — sem migration e sem tocar na lógica de equipar. Teste novo em `assets-integration.test.ts` trava tudo isso (ids da expansão nos catálogos, `espada_fogo`, brinco/pulseira, `rotatingPart` do moinho).
- **Bairro novo na praça (5b, `fc5655d`):** o mapa da praça cresceu para o sul (**50×38 → 50×52**) como ANEXO — nenhuma coordenada antiga mudou (spawns, portais, NPCs e rotas intactos). Na entrada do bairro, o `arco_cidade` sobre a estrada (colisão só nos pilares, passagem livre); lado norte da rua nova: banco, biblioteca, padaria, alfaiataria, casa_cura e torre_mago; lado sul: quartel, estábulo, mansão, o segundo moinho e uma pracinha de pedra; zona `bairro-novo`. `estatua_heroi` virou a estátua da praça (construção, no lugar da decoração antiga). NPCs novos nos postos, com sprites do Pacote 03: Helena, a Padeira (`npc_baker`), Irmã Clara, a Curandeira (`npc_priest` também na casa de cura), Capitã Vera (`npc_captain`, no quartel) e Teodoro, o Mago (`hero_mage`). Casas de habitat (`casa_neve`/`casa_deserto`/`palafita`) ficaram só no catálogo, como pedido.
  - **Correção pós-suíte (neste fechamento):** a primeira posição da estátua (27,14) liberava a coluna 25 da estrada e o teste de colisão do servidor ("muro barra o jogador") passou a atravessar o mapa — a estátua foi para (24,14), centro-norte da praça, com a mesma pegada de colisão que a decoração antiga tinha nas colunas 24/25. Suíte verde de novo sem tocar em nenhum teste.
- **Pás do moinho girando (5c, `e9cb775`):** `CatalogEntry.rotatingPart` (peça, ponto de montagem, centro de rotação e período — vindos do manifest via sync), `Renderer.drawSpriteRotated` + `rotationAngleAt` puro/testado, e o `WorldScene` desenha a peça girando continuamente logo após o corpo da construção, no mesmo loop das tochas/fonte animadas. Vale para os DOIS moinhos do mapa. Período: 9 s por volta.
- **Ícones reais no inventário (5d, `19f4f3a`):** `InventoryPanel` recebe um resolvedor injetado pela `WorldScene` (itemId → entrada do `catalogo-itens` → `assets/<sheet>`) e desenha o `<img>` do ícone do item (`.inv-icon`, pixelated); o glifo por categoria virou fallback dos itens legados sem ícone. Rótulos dos slots novos no painel. Teste do painel com stub de DOM cobre os dois caminhos.
- **Verificação final:** build completo e typecheck verdes; **servidor 43/43** (42 + 1 da expansão) e **cliente 25/25** (21 + 4: rotação, catálogo do moinho, desenho girado, ícone do inventário). Nas execuções longas, a intermitência de timing conhecida apareceu duas vezes (a cada vez um teste diferente, sempre verde ao rodar o arquivo isolado e na reexecução completa). Prévia da cidade regenerada em `previews-integracao/cidade.png` (1600×1664, com o bairro novo; a prévia estática não desenha as pás — elas giram só no cliente).
- **Pendências declaradas:** validação logada em navegador real continua sendo o próximo passo; as construções de habitat e o restante do kit de castelo estão no catálogo aguardando mapas próprios (deserto/gelo/pântano).

## Preparação de deploy — jogo online (2026-12-09) ✅ (preparação técnica; cadastro nos serviços é o passo seguinte)

Usuário aprovou colocar o jogo no ar. Esta etapa deixou TUDO pronto
para o deploy de serviço único (Render free + PostgreSQL Neon free);
a criação das contas/serviços em si é feita em seguida via navegador.

- **Serviço único (deploy-1, `e1c5372`):** novo `server/src/static-client.ts` — em produção (`NODE_ENV=production`) o Express serve `client/dist` com fallback SPA (GET de navegação sem extensão e fora dos prefixos de API recebe o `index.html`); os prefixos `/auth`, `/characters`, `/social`, `/ranking`, `/health` e `/matchmake` NUNCA caem no fallback (404 JSON preservado). Em desenvolvimento nada muda (Vite na 5173). Cliente: em build de produção sem `VITE_*`, `client/src/config.ts` deriva API/WS da mesma origem da página. Teste `server/test/static-client.test.ts` (4/4).
- **GM por configuração (deploy-gm, `e3d84d9`):** env `GM_EMAILS` (lista separada por vírgula, normalizada) em `server/src/config.ts`; `ensureGmRole` em `accounts/service.ts` promove/garante a role máxima `admin` no CADASTRO e no LOGIN, idempotente, com log estruturado de auditoria. Nenhum e-mail hardcoded — o e-mail do dono entra só como variável no deploy. Teste `server/test/gm-bootstrap.test.ts` (3/3): nasce admin, comum fica `player`, conta pré-existente é promovida no login.
- **BUG DE PRODUÇÃO achado e corrigido (deploy-fix, `8ec3b23`):** o servidor COMPILADO não aplicava migrations — `migrate.ts` procurava os `.sql` em `server/dist/database/migrations` (o `tsc` não copia `.sql`) e um banco novo subia SEM tabelas (cadastro retornava 500). Correção: resolução da pasta por candidatos + cópia dos `.sql` para o dist no script de build do servidor + teste de regressão `server/test/migrations-dir.test.ts`.
- **Verificação de produção LOCAL (servidor compilado, `NODE_ENV=production`, banco novo e vazio):** as 5 migrations aplicadas no boot; `GET /health` → `{"status":"ok","env":"production","db":"up"}`; `/` serve o HTML do cliente (título "Harcal Stone Online"), asset JS 200, SPA `/jogar` 200, 404 de API em JSON; cadastro+login de fumaça OK (conta GM de teste nasceu `admin`; conta comum, `player`). Banco de fumaça removido e processos encerrados ao final.
- **Blueprint (deploy-2, `87f2304`):** `render.yaml` na raiz (web Node, build `npm install && npm run build`, start `npm start`, `healthCheckPath: /health`; `DATABASE_URL`/`JWT_SECRET`/`GM_EMAILS` com `sync: false`; `NODE_ENV=production`, `ALLOW_GUESTS=false`). `.env.example` coerente (VITE_API_URL, TTLs, nota do serviço único). `docs/IMPLANTACAO.md` ganhou a seção "Deploy no Render + banco Neon" com o passo a passo exato.
- **GitHub — BLOQUEADO pela integração, passo manual definido:** o repo local está pronto (branch renomeada `master`→`main`, `origin` = https://github.com/igorgauford/harcal-mmorpg.git, `.gitignore` conferido: 3.572 arquivos rastreados, nenhum `node_modules`/`dist`/`.env`). Mas: (1) `create_repository` na org `igorgauford` via conector retornou **403 "Resource not accessible by integration"** (o app do conector não tem permissão de criar repos na org); (2) `git push` direto da VM não tem credencial (sem `gh` logado/token) e o SSH (22 e 443) é resetado pelo proxy de saída. **Passo necessário (navegador):** criar o repositório vazio `harcal-mmorpg` na org `igorgauford` (github.com → org → New repository, sem README) OU instalar/autorizar o GitHub App do conector na org; depois o push do histórico é um comando (`git push -u origin main`) a partir de uma sessão com credencial git válida.
- **Verificação final:** build completo verde, typecheck verde, **servidor 51/51** (43 + 4 static-client + 3 gm-bootstrap + 1 migrations-dir), **cliente 25/25**.
- **Pendência (próximo passo, fora desta etapa):** cadastro no Neon (banco) e no Render (blueprint) via navegador, preenchendo `DATABASE_URL`, `JWT_SECRET` novo e `GM_EMAILS` com o e-mail do dono; depois conferir `/health` público e avisar o usuário para testar logado.

## Operação — endereço temporário de teste (2026-12-09)

- **No ar nesta VM** como serviços systemd de sistema (enabled, `Restart=on-failure`): `harcal-mmorpg` (build de produção, `npm start`, porta 2567) e `harcal-tunnel` (túnel público).
- **Banco dedicado de produção local:** banco e papel `harcal_prod` no PostgreSQL local (separado de `harcal`/`harcal_test`); credenciais somente no `.env` da raiz (ignorado pelo git, permissão 600). `NODE_ENV=production`, `ALLOW_GUESTS=false`, `ROOM_MAX_CLIENTS=50`, `GM_EMAILS` com o e-mail do dono.
- **Túnel:** o Cloudflare Quick Tunnel (cloudflared 2026.12.0 em `~/workspace/bin/`) NÃO funcionou nesta VM — o binário ignora o proxy HTTP de saída e a conexão direta é interceptada ("tls: first record does not look like a TLS handshake" ao pedir o túnel). Fallback adotado: **localhost.run via SSH reverso** (`ssh -R 80:localhost:2567 nokey@localhost.run`), com o ProxyCommand passando pelo proxy de saída via `nc -X connect` (a unit escapa `%` como `%%`, que é sintaxe do systemd). URL pública verificada em 2026-12-09: https://75b8875ba64bb6.app.lhr.life — **a URL MUDA a cada reconexão do túnel** (a vigente fica no log: `journalctl -u harcal-tunnel | grep lhr.life`).
- **Verificações (pela URL pública):** `GET /health` → ok/production/db up; `GET /` → HTML do jogo; cadastro+login de fumaça OK (conta criada via URL pública, login retornou tokens; conta de fumaça APAGADA do banco ao final). Após `systemctl restart harcal-mmorpg`, health local e público OK com a MESMA URL (o túnel se recupera sozinho).
- **Limites:** endereço temporário e rotativo; se a VM for substituída/reiniciada, os serviços systemd sobem de novo, mas o PostgreSQL local e as units vivem FORA de `~/workspace` (repetir `tools/setup-postgres.sh` e recriar units/banco — o `.env` e o cloudflared sobrevivem em `~/workspace`).

## Deploy Render — binários via ZIP (2026-12-09) ✅

O túnel temporário (localhost.run) estrangula o download (~2 KB/s) e o jogo não carrega no navegador do usuário — o deploy definitivo vai pro Render. Bloqueio conhecido: os arquivos binários de `client/public` não sobem pro GitHub pelo conector (só UTF-8). Solução adotada: os binários viajam num ZIP único versionado e o build do Render descompacta antes de compilar.

- **`client-public.zip`** (raiz do repo): a árvore `client/public/**` EXATAMENTE como está — **489 arquivos** (contagem no momento da geração; a árvore cresceu de 485 com os mapas novos), 1.191.809 bytes descompactados → **749.069 bytes** de ZIP.
- **`tools/unzip-public.mjs`**: leitor de ZIP em Node puro, SEM dependências externas — parse do End Of Central Directory + diretório central, dados localizados pelo cabeçalho local, entradas `stored` (0) e `deflated` (8) via `inflateRaw` do `node:zlib`; confere tamanho e **CRC32** de cada arquivo e recusa caminho fora da raiz (zip-slip). Par zip+leitor testado isolado: extração em pasta temporária com `diff -r` limpo contra a árvore viva.
- **`render.yaml`**: `buildCommand` vira `npm install && node tools/unzip-public.mjs && npm run build`; `JWT_SECRET` troca `sync: false` por **`generateValue: true`** (o Render gera o segredo — ninguém digita nem vê). `DATABASE_URL` e `GM_EMAILS` seguem `sync: false`.
- **TESTE DE CLONE LIMPO (a prova real):** repo copiado pra fora SEM `node_modules`, `client/public`, `dist`, `.env` e `.git`; rodando a sequência exata do `buildCommand` — `npm install` (203 pacotes), unzip (**489 arquivos extraídos**), `npm run build` completo verde (shared → server → client/Vite). Servidor compilado do clone no ar com env de produção temporário (porta 3199, PostgreSQL local): `GET /health` → `{"status":"ok","env":"production","db":"up"}`; `GET /` → HTML do cliente (título "Harcal Stone Online"); assets PNG vindos do ZIP servidos via HTTP (`/assets/monsters/zumbi/zumbi_sheet.png` e `/assets/tilesets/reais/master_sheet.png`, 200 `image/png`). Servidor do teste derrubado, pasta temporária apagada e o serviço de produção da VM (porta 2567) confirmado intacto ao final.
- **Escopo respeitado:** nenhum mapa, config de jogo ou código de cliente/servidor foi alterado nesta etapa (o trabalho de mapas em paralelo não foi tocado).

## Mapas de Habitat + Castelo (2026-12-09) ✅

O mundo cresceu de 3 para **7 mapas**: os habitats que estavam só no
catálogo (Pacotes 04/05) viraram mapas jogáveis e o castelo foi
montado com o kit modular. Tudo pelo sistema existente — o gerador
`tools/gen-maps.mjs` ganhou 4 builders, as salas `world_<mapa>` são
registradas automaticamente a partir de `server/data/maps/`, os
portais usam o `PortalService` da Etapa 5 (código de uso único,
destino validado no servidor) e as colisões continuam derivadas dos
manifests (decor = linha da âncora; construções = `tilesColisao`).

- **Deserto de Areia Quente (50×38, `5c7aef6`):** oásis com palmeiras
  a oeste, `casa_deserto`, `tenda_nomade` + tenda e fogueira, Ruínas
  do Escorpião Rei ao nordeste (pedra, obelisco, runa). Zona de
  monstros do deserto: escorpiao_rei (mini-chefe, ×1), escorpiao,
  cobra_deserto, besouro_deserto, cacto_vivo e abutre. NPC Zaid, o
  Nômade. Portal `floresta<->deserto`: trilha nova ao sul da floresta
  (x=45) sem mover nenhuma coordenada antiga.
- **Planície Gelada (45×35, `c83e26c`):** Lago Congelado caminhável
  (tiles de gelo com borda `snow_over_ice`), `casa_neve`, pinheiros
  nevados, Território do Urso Polar ao nordeste (mini-chefe, ×1) com
  lobo_gelo, raposa_artica, boneco_neve, pinguim_bravo e coruja_neve.
  NPC Bóris, o Pescador do Gelo. Portal `caverna<->gelo` pela saída
  gelada do salão oeste da caverna (portal em (13,7), marcado por
  `crystal_lamp`).
- **Pântano Sombrio (46×34, `51d18b0`):** duas lagoas, riacho em dois
  trechos com travessia de terra, `palafita` da Velha Marga (NPC
  erveira), salgueiros/árvores mortas, cogumelos gigantes e
  brilhantes. Zona Coração do Brejo: sapo_gigante, jacare,
  slime_pantano, tartaruga_mordedora e libelula. Portal
  `floresta<->pantano` com trilha a oeste da floresta (y=32).
  Correção no gerador: a moldura do portal (y=16..18 da borda leste)
  fica sem salgueiro — o salgueiro de 3 tiles bloquearia o portal.
- **Castelo de Harcal (56×40, `3bf4b3f`):** fortaleza SÓ com o kit
  modular — muralhas retas/janela, cantos, 12 torres, 4 torretas de
  arqueiros, portão ao sul com estrada e o `torreao` de menagem;
  pátio de pedra com estátua, braseiros, bancos e área de treino.
  NPCs: guardas Tomás e Heitor no portão, Capitão Breno e Sir Roland.
  Arredores com monstros de montanha/elite: ciclope (×1) e lobo_alfa
  (×1), cabra_brava, aguia, goblin_xama e esqueleto_arqueiro. Portal
  `praca<->castelo` na estrada norte da praça (24,1).
- **Compatibilidade:** nos mapas antigos só entraram portais novos
  nas bordas + trilhas/tochas — spawns, NPCs, rotas, zonas e pontos
  de monstro antigos conferidos por diff, idênticos. O
  `assets-integration.test.ts` passou a validar os 7 mapas (mapas
  idênticos servidor/cliente, `solidCells` == manifests, portais com
  destino livre nos dois sentidos, spawns/NPCs caminháveis).
- **BUG pré-existente achado e corrigido (`f1bf94c`):** a suíte do
  servidor tinha 17 falhas de 401 ("Login necessário") — o `.env` de
  PRODUÇÃO da raiz (`ALLOW_GUESTS=false`, criado na operação do
  deploy) vazava para os testes via `dotenv` em `server/src/config.ts`:
  direto no servidor com `NODE_ENV=test` e também pelo processo de
  teste que importa `src/` (items/catalog -> logger -> config) e
  espalha o `process.env` ao spawnar o servidor. Correção: sob teste
  (`NODE_ENV=test` ou `NODE_TEST_CONTEXT` do runner) o `.env` não é
  lido — testes herméticos; dev/produção inalterados.
- **Verificação final:** build completo e typecheck verdes;
  **servidor 51/51** e **cliente 25/25**. Serviço `harcal-mmorpg`
  reiniciado: `GET /health` -> ok/production/db up, salas
  registradas `world + castelo, caverna, deserto, floresta, gelo,
  pantano, praca`, e os 4 JSONs novos servidos ao cliente (HTTP 200).
  Prévias novas em `previews-integracao/` (deserto.png, gelo.png,
  pantano.png, castelo.png), conferidas visualmente — duas fórmulas
  de espalhamento determinístico foram trocadas no caminho (hash não
  linear): a linear gerava fileiras/faixas diagonais de cactos e
  pinheiros.
- **Pendências declaradas:** validação logada em navegador real
  continua sendo o próximo passo; as construções de habitat restantes
  (casa_elfica, cabana_caverna, farol, tenda_feira, prisao) seguem no
  catálogo aguardando mapas próprios.

## Deploy Render — correção do build TS5108 (2026-12-09) ✅

- **Falha:** o primeiro build no Render morreu no pacote shared com
  `tsconfig.json(1,2): error TS5108: Option 'moduleResolution=node10'
  has been removed` — o `tsc` que rodou lá é de uma versão atual do
  TypeScript, na qual a resolução `node10` foi removida.
- **Causa raiz (duas frentes):** (1) o `tsconfig.base.json` declarava
  `"moduleResolution": "node"`, que é o alias legado de `node10`;
  (2) o TypeScript era declarado como faixa flutuante `"^5.5.0"` em
  QUATRO lugares (`package.json` da raiz e de `shared`/`server`/
  `client`) — localmente o lockfile segura o 5.9.3 verificado, mas
  uma instalação nova (`npm install`, como a do Render) não tinha a
  versão garantida e resolveu um compilador mais novo.
- **Correção (`aaa26e2`, 7 arquivos, +10/−10):**
  - `typescript` fixado em `"5.9.3"` EXATO nos 4 `package.json`;
    `package-lock.json` regenerado (as 4 entradas e o pacote
    resolvido apontam 5.9.3, com integrity).
  - `tsconfig.base.json`: linha `moduleResolution` REMOVIDA. Com
    `"module": "CommonJS"`, o padrão do TS 5.9 é a mesma resolução
    (node10) — comportamento idêntico — e no TS atual a opção
    removida simplesmente não é declarada.
  - `shared/tsconfig.json`: `"types": ["node"]` explícito. No TS 7 a
    inclusão automática de `@types` não alcançou o `@types/node`
    (hoisted do server) e `Error.captureStackTrace` (usado em
    `shared/src/schemas/errors.ts`) virou erro TS2339; com a
    declaração explícita o shared compila nos dois compiladores.
    Nenhum código-fonte foi alterado.
- **Prova nas condições do Render (clone limpo fora do repo, sem
  node_modules/dist/client/public/.env):** `npm install` (NÃO
  `npm ci`) → resolveu TypeScript **5.9.3**; `node
  tools/unzip-public.mjs` → 489 arquivos; `npm run build` completo
  verde (shared → server → client, dist dos três gerados).
- **Prova com o compilador novo:** no mesmo clone,
  `npx -p typescript@latest` (resolveu **7.0.2**) compilou o shared
  (`tsc -p shared/tsconfig.json`) e typecheckou o server, ambos
  limpos — o erro TS5108 não existe mais.
- **Suíte local (repo principal):** build completo e typecheck
  verdes; **servidor 51/51** e **cliente 25/25**.
- **Limitação declarada:** o `client/tsconfig.json` ainda usa
  `baseUrl` (também removida no TS 7, erro TS5102) e, sem ele, o TS 7
  esbarra na inferência de `rootDir` (TS6059) por causa do `paths`
  pro shared — mexer nisso foge da correção mínima e NÃO está no
  caminho do Render: com a versão fixada em 5.9.3, o build do client
  está provado no clone limpo. Fica como pendência conhecida para
  uma futura migração deliberada de compilador.
- **Pendência operacional:** republicar os arquivos alterados no
  GitHub (snapshot pelo conector) para o Render reconstruir — os
  commits são locais.

## Deploy Render — correção do build TS7016, Deploy 2 (2026-12-09) ✅

- **Sintoma:** o Deploy 2 do Render (commit `cfbefaa`, já com a
  correção do TS5108) falhou no build do **server**: TS7016 (sem
  declarações de tipos) para `express` (`src/index.ts`,
  `src/social/routes.ts`, `src/static-client.ts`) e para `pg`
  (`src/database/migrate.ts`, `src/database/pool.ts`), mais TS2339
  (`body`/`params`/`header` inexistentes em `AuthedRequest`) e TS7006
  (parâmetros com `any` implícito) de consequência. Local e clone
  limpo com `npm install` comum: tudo verde.
- **Reprodução (antes de corrigir):** clone limpo + `NODE_ENV=production
  npm install` → a árvore instalada fica SEM `@types/express` e
  `@types/pg` (sobram em `node_modules/@types` só `node`, `ws`,
  `jsonwebtoken` e `ms`, que são dependências transitivas de pacotes
  de produção) e sem `tsc`/`vite`. Rodando um `tsc` 5.9.3 externo
  sobre essa árvore: shared compila (só precisa de `@types/node`) e o
  server quebra com **40 erros — 8× TS7016, 16× TS2339, 16× TS7006 —
  nos mesmos arquivos do log do Render**. A variante
  `npm install --omit=dev` produz a árvore idêntica (é o mesmo
  comportamento do npm; `--production` é o alias legado dela).
- **Causa raiz (confirmada pela reprodução):** o `render.yaml`
  declara `NODE_ENV: production` como variável do serviço, e o
  Render expõe as variáveis do serviço TAMBÉM durante o build —
  logo o `npm install` do `buildCommand` roda em modo produção e o
  npm **omite todas as devDependencies** de todos os workspaces.
  Tudo que o build consome e vivia só em devDependencies sumiu da
  árvore: `typescript`, `vite`, `@types/express`, `@types/pg`
  (`@types/node` sobreviveu por vazamento transitivo, por isso o
  shared passou e o erro apareceu só no server). No Render um `tsc`
  ainda era alcançável no ambiente de build, então a falha apareceu
  como TS7016/TS2339/TS7006 em vez de "tsc: not found".
- **Correção (commit `deploy-render-6`; nenhum código-fonte):**
  tudo que o BUILD consome virou `dependencies` (produção) no
  workspace dono:
  - `server/package.json`: `@types/express` (^4.17.21),
    `@types/node` (^20.14.0), `@types/pg` (^8.11.6) e `typescript`
    (5.9.3) movidos de devDependencies para dependencies.
    Permanecem em devDependencies só `tsx` e `colyseus.js`
    (dev/testes — o build e o `start` não os usam).
  - `shared/package.json`: `typescript` movido para dependencies e
    `@types/node` (^20.14.0) declarado em dependencies — o
    `tsconfig` do shared exige `types: ["node"]`; antes ele só
    funcionava porque o `@types/node` vazava de outro pacote.
  - `client/package.json`: `typescript` (5.9.3) e `vite` (^5.4.0)
    movidos para dependencies (o build do client é `tsc --noEmit &&
    vite build`); o bloco devDependencies, vazio, foi removido.
  - `package-lock.json` regenerado: `@types/express`, `@types/pg`,
    `typescript` e `vite` não carregam mais a marca `dev: true`.
  - `render.yaml` NÃO mudou: com as dependências do build em
    `dependencies`, o `npm install` em modo produção basta —
    adicionar `--include=dev` ao buildCommand seria redundante e
    incharia o build no plano gratuito.
- **Provas (clone limpo fora do repo, sem node_modules/dist/.env):**
  - Variante que reproduzia a falha — `NODE_ENV=production npm
    install` → `@types` completos (express, pg, node e suas
    dependências de tipos), `tsc` e `vite` presentes;
    `node tools/unzip-public.mjs` → 489 arquivos; `npm run build`
    completo verde (shared → server → client, com o build de
    produção do Vite).
  - Instalação comum — `npm install` → unzip → build completo
    verde, dist dos três pacotes gerados.
  - **Suíte local (repo principal):** build completo e typecheck
    verdes; **servidor 51/51** e **cliente 25/25**.
- **Pendência operacional:** republicar os arquivos alterados no
  GitHub (snapshot pelo conector: os 3 `package.json` e o
  `package-lock.json`) para o Render reconstruir — os commits são
  locais.
