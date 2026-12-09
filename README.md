# Harcal Stone Online — MMORPG 2D (projeto novo)

MMORPG 2D online construído do zero, por etapas, com renderizador
próprio em HTML5 Canvas (sem Phaser — decisão do usuário por
controle total), servidor autoritativo em Node + Colyseus e
persistência em PostgreSQL. Estilo visual inspirado em Grow Stone
Online apenas como referência; todos os assets são próprios e
entram por catálogo.

## Tecnologias

- **Cliente:** TypeScript + HTML5 Canvas 2D (motor próprio) + Vite
- **Servidor:** Node.js + TypeScript + Colyseus 0.15 + Express + pg + pino
- **Banco:** PostgreSQL 16 (migrations versionadas)
- **Contratos:** `@harcal/shared` (tipos, protocolo v9, constantes, validações puras)
- **Testes:** node:test — 38 no servidor, 20 no cliente

## Estrutura

```
client/   # @harcal/client — engine/ (loop, assets, renderer), scenes/,
          #   maps/, animations/, entities/, players/, systems/,
          #   network/, ui/ (painéis DOM), public/assets/
server/   # @harcal/server — rooms/, entities/, combat/, monsters/,
          #   items/, pets/, accounts/, economy/, social/, database/,
          #   systems/ + data/ (configs externas: mapas, monstros,
          #   itens, pets, lojas, missões, progressão)
shared/   # @harcal/shared — types/, constants/, schemas/
assets/   # pacotes de arte por catálogo (terrenos, natureza,
          #   personagens, monstros/pets, construções)
docs/     # architecture/, database/, game-design/, PROGRESSO.md,
          #   IMPLANTACAO.md, RELATORIO-PRONTIDAO.md
tools/    # utilitários (setup do Postgres, geração de assets de
          #   teste, teste de carga)
```

## O que o jogo tem (Etapas 1–12)

- Motor Canvas próprio: tiles 32×32, chunks, câmera suave com
  zoom **só pelas Configurações**, Y-sort, joystick mobile.
- Multiplayer autoritativo: o cliente envia só comandos; o servidor
  simula movimento/colisão a 20 Hz, com predição + reconciliação e
  reconexão automática.
- Contas e personagens: scrypt, JWT + refresh com rotação, CRUD de
  personagens, posição/progresso persistidos.
- Mundo: 3 mapas (praça, floresta, caverna) com salas por mapa,
  portais por código de uso único, NPCs com rotas e diálogos por
  distância, zonas nomeadas.
- Combate: monstros por catálogo com IA no servidor
  (patrulha/aggro/leash/respawn), XP/níveis, drops no chão.
- Itens: catálogo externo, inventário com pilhas/capacidade,
  equipamentos com bônus recalculados no servidor, auditoria.
- Pets: espécies por catálogo, ovo chocável, seguir com colisão,
  XP/evolução, passivas aplicadas no servidor.
- Economia: curva de XP configurável, pontos de evolução, moedas
  com livro-razão, loja de NPC idempotente (anti-duplicação),
  armazém, missões por configuração, ranking público.
- Social: chat local/global/privado com rate limit, amigos, clãs,
  bloqueios, denúncias, party entre mapas, moderação por ROLE.
- Interface: tela inicial (login/personagens/convidado), HUD com
  barras, minimapa, menu de NPC, painel social, configurações.

## Comandos

```bash
npm install
cp .env.example .env

# Desenvolvimento
npm run dev            # servidor (2567) + cliente (5173) juntos
npm run dev:server     # só o servidor  -> GET http://localhost:2567/health
npm run dev:client     # só o cliente   -> http://localhost:5173
npm run db:up          # PostgreSQL via docker-compose (opcional)
npm run db:migrate     # aplica migrations (também rodam no boot)

# Verificação
npm test -w @harcal/server   # 38 testes
npm test -w @harcal/client   # 20 testes
npm run typecheck            # tipos dos 3 pacotes
npm run build                # shared -> server -> client

# Produção
npm run build
npm start                    # servidor compilado (dist/)
npm run preview -w @harcal/client

# Carga (sobe um servidor dedicado na porta 2610)
node tools/load-test.mjs
```

Em produção, `JWT_SECRET` próprio é obrigatório e convidados são
negados por padrão — ver `docs/IMPLANTACAO.md`.

## Controles

WASD/setas ou joystick — andar · **F** conversar · **Espaço/J**
atacar · **G** pegar item · **I** inventário · **B** armazém ·
**M** missões · **O** social · **C** configurações · **Enter** chat.

## Documentação

- Progresso por etapa: `docs/PROGRESSO.md`
- Regras permanentes de desenvolvimento: `REGRAS-DE-DESENVOLVIMENTO.md`
- Arquitetura: `docs/architecture/ARQUITETURA.md`
- Implantação/operação: `docs/IMPLANTACAO.md`
- Prontidão para teste público: `docs/RELATORIO-PRONTIDAO.md`
