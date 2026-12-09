/**
 * Constantes compartilhadas de rede e do mundo.
 * Valores de ENCANAMENTO (transporte), não regras de jogo.
 */

export const NetworkConstants = {
  /** Porta padrão do servidor (HTTP + WebSocket na mesma porta). */
  DEFAULT_PORT: 2567,
  /** Frequência (Hz) em que o servidor sincroniza o estado (patch rate do Colyseus). */
  PATCH_RATE_HZ: 20,
  /** Máximo de clientes simultâneos por sala (padrão; o servidor pode sobrescrever por env). */
  MAX_PLAYERS_PER_ROOM: 50,
  /** Frequência (Hz) da simulação de movimento no servidor. */
  SIMULATION_TICK_HZ: 20,
  /** Janela padrão de reconexão, em segundos (o servidor pode sobrescrever por env). */
  RECONNECT_WINDOW_SECONDS: 30,
} as const;

export const WorldConstants = {
  /** Tamanho lógico do mundo em pixels (placeholder até existir um mapa de verdade). */
  WIDTH: 1600,
  HEIGHT: 1200,
  /** Ponto de nascimento padrão. */
  SPAWN_X: 800,
  SPAWN_Y: 600,
} as const;

/** Constantes de tiles/chunks (Etapa 2 — motor visual). */
export const TileConstants = {
  /** Tamanho do tile em pixels (requisito do projeto: 32×32). */
  SIZE: 32,
  /** Tamanho do chunk em tiles (carregamento por região). */
  CHUNK_SIZE: 16,
  /** Raio de chunks mantidos carregados ao redor do jogador. */
  CHUNK_RADIUS: 1,
} as const;

/** Constantes de movimento do jogador (cliente prevê, servidor valida). */
export const PlayerConstants = {
  /** Velocidade de caminhada em pixels por segundo. */
  SPEED_PX_PER_SEC: 170,
  /** Meia-largura da caixa de colisão (amostragem dos pés), em pixels. */
  COLLISION_HALF_WIDTH: 9,
} as const;
