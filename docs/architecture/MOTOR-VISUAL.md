# Motor Visual 2D Próprio (Etapa 2 — Canvas, sem Phaser)

> **Decisão do usuário (2026-12-09):** o cliente não usa Phaser. O
> motor visual é um **renderizador 2D próprio em HTML5 Canvas +
> TypeScript**, para controle total sobre mapas, personagens,
> animações, câmera, colisões e renderização — sem depender do Phaser.
> O estilo visual tem Grow Stone Online apenas como referência de
> estilo; todos os assets são próprios/de teste gerados no projeto.

## Módulos (um sistema por módulo — regra 6)

| Módulo | Arquivo | Responsabilidade |
| --- | --- | --- |
| Loop/canvas | `client/src/engine/Game.ts` | requestAnimationFrame, dt limitado, canvas + devicePixelRatio, pixel art sem suavização. |
| Assets | `client/src/engine/Assets.ts` | Carregamento com cache de imagens e JSONs. |
| Animação | `client/src/animations/AnimationManager.ts` | Matemática pura de frames: spritesheets 32×32, 3 frames × 4 direções (sul/oeste/leste/norte). |
| Mapas | `client/src/maps/MapLoader.ts` | Carrega o JSON do mapa atual e desenha o chão SOMENTE nos tiles visíveis (culling próprio). |
| Chunks/Y-sort | `client/src/maps/ChunkManager.ts` | Coleta os objetos (árvores, pedras) dos chunks ao redor do jogador. |
| Entidades | `client/src/entities/EntityRenderer.ts` | Desenho de personagens (frame + nome) e lista ordenada por Y. |
| Entrada | `client/src/systems/InputSystem.ts` | Teclado (WASD/setas) + joystick virtual analógico (pointer events). |
| Câmera | `client/src/systems/Camera.ts` | Top-down, segue com suavização exponencial, limitada ao mapa. Lógica pura. |
| Jogador local | `client/src/players/LocalPlayer.ts` | Predição de movimento com colisão (funções do shared) + reconciliação com o servidor. |
| Jogador remoto | `client/src/players/RemotePlayer.ts` | Interpolação por buffer de snapshots (~120 ms). |
| Rede | `client/src/network/NetworkClient.ts` | Colyseus: conexão, comandos de entrada, reconexão. |
| Cenas | `client/src/scenes/BootScene.ts`, `WorldScene.ts` | Boot de assets e orquestração do mundo. |

## Decisões

- **Tiles 32×32** (`TileConstants.SIZE`); spritesheets com frames de
  32×32, linhas na ordem sul/oeste/leste/norte.
- **Colisão** por amostragem de 3 pontos nos pés (`moveWithCollision`
  no @harcal/shared) — as MESMAS funções usadas pelo servidor para
  validar (Etapa 3).
- **Mapas grandes:** o cliente carrega apenas o mapa atual (um JSON).
  O chão é desenhado só no retângulo visível da câmera. Os objetos são
  coletados por chunk (16×16 tiles, raio de 1 chunk) e entram na lista
  de desenho ordenada por Y junto com os personagens (Y-sort).
- **Ordenação de profundidade:** tudo que tem "pé" (objetos,
  personagens) é desenhado em ordem crescente do Y da base.
- **Assets de teste** gerados proceduralmente por
  `tools/gen-test-assets.mjs` e mapas por `tools/gen-maps.mjs`
  (placeholders próprios, sem arte de terceiros).
- **Zoom** não responde a gestos/pinça: será controlado apenas pelas
  Configurações (Etapa 11), conforme regra do usuário.
- **Bundle:** sem o Phaser, o cliente compilado caiu de ~1,5 MB para
  ~95 kB (medido no build de produção desta etapa).

## Controles

- PC: WASD ou setas.
- Mobile: joystick virtual — tocar e arrastar em qualquer ponto da
  tela (base sob o dedo; intensidade analógica; soltar para).

## Testes (executados)

- `npm test -w @harcal/client` — **7/7 passando** (node:test):
  direções a partir do vetor, frames de animação das 4 direções,
  câmera (segue/limites), tiles sólidos do mapa real de teste,
  movimento livre/bloqueio na água, deslize em parede, chunks.
- Build do cliente (`tsc --noEmit` + `vite build`): **verde**.
- Smoke test: `vite preview` serviu a página (HTTP 200, canvas
  presente), o JSON do mapa e os assets (HTTP 200).
- Validação visual em tela (andar nas 4 direções, joystick no celular)
  é manual — o comportamento executado é o dos módulos testados.
