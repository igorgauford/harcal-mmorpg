# Arquitetura — Harcal Stone Online (MMORPG 2D)

Documento da arquitetura do projeto novo, do zero. Esta fase entrega o
**esqueleto**: cliente, servidor, contratos compartilhados, banco,
logs, erros e ambientes. **Nenhum sistema de gameplay** (combate,
inventário, mineração, monstros, pets) está implementado ainda — eles
entram nas fases seguintes, sobre esta base.

> **Atualização (2026-12-09) — decisão do usuário:** o cliente NÃO usa
> mais Phaser. O usuário decidiu por um **renderizador 2D próprio em
> HTML5 Canvas + TypeScript**, para ter controle total sobre mapas,
> personagens, animações, câmera, colisões e renderização, sem depender
> do Phaser (estilo visual inspirado em Grow Stone Online apenas como
> referência — nenhum asset de terceiros). A troca afetou SÓ a camada
> de renderização do cliente: servidor, shared, banco e protocolo
> ficaram exatamente como estavam. Ver `MOTOR-VISUAL.md`.

---

## 1. Visão geral

Monorepo npm (workspaces) com três pacotes independentes:

| Pacote         | Nome            | O que é                                                                 |
| -------------- | --------------- | ----------------------------------------------------------------------- |
| `client/`      | `@harcal/client`  | Jogo no navegador: HTML5 Canvas 2D (motor próprio) + TypeScript, empacotado com Vite. |
| `server/`      | `@harcal/server`  | Servidor autoritativo: Node.js + TypeScript + Colyseus (WebSocket).     |
| `shared/`      | `@harcal/shared`  | Contratos e tipos TypeScript puros, usados pelos dois lados.            |
| `assets/`      | —               | Sprites e arquivos do jogo (vazio nesta fase).                          |
| `docs/`        | —               | Documentação do projeto.                                                |

Regra de dependência (nunca inverter):

```
client ──depende──> shared <──depende── server
client ──NUNCA──> server        server ──NUNCA──> client
```

O `shared` não depende de Phaser, Colyseus, Node ou DOM: é TypeScript
puro, compilado com `tsc` para `shared/dist`, consumido por cliente e
servidor via workspace.

## 2. Comunicação cliente <-> servidor

Tudo passa por **WebSocket** (transporte do Colyseus). HTTP só serve
para o health check (e, no futuro, APIs REST pontuais).

```
┌──────────────────────────── Navegador ────────────────────────────┐
│  Motor próprio Canvas 2D (cenas Boot/World em TS puro)            │
│        │                                                          │
│  NetworkClient (colyseus.js)                                      │
└────────│──────────────────────────────────────────────────────────┘
         │  WebSocket (ws://host:2567)
         │  1. joinOrCreate("world", { name })
         │  2. servidor cria Player no estado (MapSchema)
         │  3. estado sincronizado por DELTA (patch 20 Hz)
         │  4. cliente envia mensagens: "move" {x,y}, "ping"
         ▼
┌──────────────────────────── Servidor ─────────────────────────────┐
│  Colyseus Server (WebSocketTransport)                             │
│        │                                                          │
│  WorldRoom ── estado: WorldState { players: Map<sessionId,Player> }│
│        │                                                          │
│  Express (mesmo http.Server): GET /health                         │
│        │                                                          │
│  Pool pg ──────> PostgreSQL (opcional nesta fase; health reporta) │
└───────────────────────────────────────────────────────────────────┘
```

- **Estado sincronizado:** o servidor mantém o `WorldState` (Schema do
  Colyseus). Quando algo muda, o Colyseus envia só o delta aos clientes
  conectados, na frequência definida (`PATCH_RATE_HZ = 20`).
- **Mensagens:** ações pontuais do cliente (ex.: `move`) vão como
  mensagens nomeadas pelo `MessageType` do `shared`, nunca como strings
  soltas no código.
- **Servidor autoritativo (diretriz):** o cliente pede, o servidor
  decide. Nesta fase a sala `world` é só encanamento (aceita x/y), mas a
  estrutura já é a definitiva: nas próximas fases a validação de
  movimento (velocidade, colisão) entra no `WorldRoom`, e combate/
  inventário serão salas/sistemas do servidor — o cliente nunca será
  fonte de verdade.

## 3. Papel de cada módulo

### 3.1 `shared/` — contratos

- `src/types.ts` — `PlayerState`, `JoinOptions`, `HealthStatus`.
- `src/protocol.ts` — `RoomNames` (salas), `MessageType` (mensagens),
  `MoveMessage`, `PROTOCOL_VERSION`.
- `src/errors.ts` — `ErrorCode` (códigos estáveis) e `AppError`.
- `src/constants.ts` — `NetworkConstants` (porta, patch rate, limite de
  jogadores) e `WorldConstants` (tamanho do mundo, spawn).

Mudar qualquer coisa aqui é mudar o **contrato**: exige rebuild do
`shared` e, se quebrar compatibilidade, incrementar `PROTOCOL_VERSION`.

### 3.2 `server/` — servidor

- `src/index.ts` — bootstrap: Express + Colyseus no mesmo `http.Server`,
  rota `GET /health`, shutdown gracioso (SIGINT/SIGTERM).
- `src/config.ts` — configuração central a partir do `.env` da raiz e
  de `NODE_ENV` (ver seção 5).
- `src/logger.ts` — logger pino (JSON estruturado, nível por ambiente).
- `src/errors.ts` — `notFoundHandler`, `errorHandler` global e handlers
  de `uncaughtException`/`unhandledRejection`.
- `src/db/pool.ts` — `Pool` do driver `pg` + `checkDatabase()`.
- `src/rooms/WorldRoom.ts` — sala `world`: entrar/sair/mover (transporte).
- `src/rooms/state.ts` — `Player` e `WorldState` (Schemas do Colyseus),
  espelhando o `PlayerState` do `shared`.

### 3.3 `client/` — jogo (motor próprio, sem Phaser)

- `src/main.ts` — bootstrap: canvas, handlers globais de erro, boot.
- `src/config.ts` — URL do servidor e nível de log (variáveis `VITE_*`).
- `src/logger.ts` — logger com níveis (debug/info/warn/error) no console.
- `src/engine/Game.ts` — loop principal (requestAnimationFrame), canvas
  e redimensionamento com devicePixelRatio.
- `src/engine/Assets.ts` — carregador de imagens/JSONs com cache.
- `src/network/NetworkClient.ts` — conexão Colyseus: entrar na sala,
  ouvir mudanças de estado, enviar comandos, desconectar/reconectar.
- `src/scenes/BootScene.ts` — carga dos assets globais.
- `src/scenes/WorldScene.ts` — orquestração do mundo (mapa, jogadores,
  câmera, entrada, rede) usando os módulos de `maps/`, `systems/`,
  `players/`, `entities/` e `animations/`.

## 4. Banco de dados (PostgreSQL)

- Driver: `pg` (Pool de conexões) em `server/src/db/pool.ts`.
- Desenvolvimento: `docker-compose.yml` na raiz sobe um PostgreSQL 16
  (`npm run db:up`); os dados persistem no volume `harcal-pgdata`.
- Produção: PostgreSQL externo; só a `DATABASE_URL` muda.
- **Degradação graciosa:** nesta fase o banco não é obrigatório. Se ele
  estiver fora, o servidor sobe, loga um aviso e o `GET /health`
  responde `db: "down"`. Quando as fases de conta/personagem chegarem,
  as tabelas (contas, personagens, inventário...) serão criadas por
  migrações versionadas — nunca por código solto na inicialização.

## 5. Ambientes (desenvolvimento x produção)

Configuração lida de variáveis de ambiente (arquivo `.env` na raiz do
monorepo; modelo em `.env.example`). Nunca commitar o `.env` real.

| Variável        | Desenvolvimento                | Produção                                |
| --------------- | ------------------------------ | --------------------------------------- |
| `NODE_ENV`      | `development`                  | `production`                            |
| `PORT`          | `2567`                         | a do provedor                           |
| `LOG_LEVEL`     | `debug` (padrão em dev)        | `info` (padrão em prod)                 |
| `DATABASE_URL`  | `postgres://harcal:harcal@localhost:5432/harcal` | URL do banco de produção |
| Erros p/ cliente| mensagem + stack               | só código + mensagem segura (sem stack) |

Execução:

- **Dev:** servidor com `tsx watch` (recarrega a cada alteração) e
  cliente com Vite dev server (HMR) em `http://localhost:5173`.
- **Prod:** `npm run build` gera `server/dist` (tsc) e `client/dist`
  (Vite, arquivos estáticos). O servidor roda com `npm start`
  (`node server/dist/index.js`); o cliente é servido como site estático
  (qualquer hospedagem/CDN) apontando `VITE_COLYSEUS_URL` para o
  servidor público (wss://).

## 6. Logs

- **Servidor:** pino, JSON estruturado, com `service` e `env` em todos
  os registros. Nível por `LOG_LEVEL`. Eventos registrados: boot,
  criação/encerramento de sala, entrada/saída de jogador, transições do
  banco (up/down), erros tratados e não tratados.
- **Cliente:** logger próprio com os mesmos níveis, prefixo
  `[harcal:<nível>]` no console do navegador. Eventos: boot, conexão,
  mudanças de estado, erros de rede e erros globais da janela.

## 7. Tratamento de erros

- `AppError` (do `shared`): erro com `code` estável (`ErrorCode`),
  `statusCode` e flag `isOperational`.
- **HTTP:** `errorHandler` global loga o erro completo e responde
  `{ error: { code, message } }`. Em produção, erros não operacionais
  viram "Erro interno do servidor" e a stack nunca vaza.
- **Processo:** `unhandledRejection` é logado; `uncaughtException` é
  logado como fatal e encerra o processo (estado não confiável).
- **Cliente:** `window.onerror` e `unhandledrejection` são capturados e
  logados; falhas de conexão mostram status na tela em vez de quebrar a
  cena.

## 8. Como o multiplayer funciona (nesta fase)

1. O cliente abre o jogo, a `BootScene` carrega os assets e a
   `WorldScene` é criada.
2. A `WorldScene` chama `NetworkClient.connect(nome)`, que faz
   `joinOrCreate("world")` no servidor via WebSocket.
3. O `WorldRoom.onJoin` cria um `Player` no estado, no ponto de
   nascimento do mapa.
4. O estado é sincronizado a todos por delta (20 Hz): quem já estava na
   sala vê o novo jogador aparecer no `players`.
5. Desde a Etapa 3, o cliente envia apenas COMANDOS de entrada
   (`input {dx, dy}`); o servidor simula e valida o movimento e a
   posição oficial volta pelo estado (ver `MULTIPLAYER.md`).
6. Ao sair, `onLeave` remove o jogador do estado (ou aguarda a
   reconexão, na saída sem consentimento).

Limite atual: 50 jogadores por sala (`MAX_PLAYERS_PER_ROOM`). Sem
persistência de posição ainda — entra com as contas, nas próximas fases.

## 9. Próximos passos (por fases)

1. **Fase 1 (esta) — Fundação:** monorepo, contratos, sala vazia,
   health, logs, erros, ambientes. ✅
2. **Fase 2 — Personagem e mapa:** mapa inicial (praça), sprites do
   `assets/`, movimento com validação no servidor (velocidade/colisão),
   câmera.
3. **Fase 3 — Contas e persistência:** login, tabela de contas e
   personagens no PostgreSQL, migrações, salvar posição.
4. **Fase 4 — Mineração e pedras:** o sistema central do jogo.
5. **Fase 5 — Inventário e equipamentos.**
6. **Fase 6 — Monstros e combate** (servidor autoritativo).
7. **Fase 7 — Pets, missões, clãs, comércio e demais sistemas.**

Cada fase só começa com a anterior testada e aprovada.
