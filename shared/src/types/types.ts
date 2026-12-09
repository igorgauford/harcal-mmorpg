/**
 * Tipos de domínio compartilhados entre cliente e servidor.
 * São tipos "puros" (sem dependência de Phaser, Colyseus ou Node):
 * o estado sincronizado pelo Colyseus (Schema) espelha estes formatos.
 */

/** Estado de um jogador como ele trafega na rede e é persistido. */
export interface PlayerState {
  /** Identificador único do jogador (sessão/conta). */
  id: string;
  /** Nome de exibição do personagem. */
  name: string;
  /** Aparência escolhida na criação do personagem (Etapa 11). */
  appearance: string;
  /** Posição X no mundo (pixels, ponto dos pés). */
  x: number;
  /** Posição Y no mundo (pixels, ponto dos pés). */
  y: number;
  /** Direção atual: "down" | "left" | "right" | "up". */
  dir: string;
  /** Verdadeiro se o jogador está se movendo. */
  moving: boolean;
  /** Verdadeiro se a conexão está ativa (falso durante a janela de reconexão). */
  connected: boolean;
  /** Mapa em que o jogador está. */
  mapId: string;
  /** Vida atual (Etapa 6 — combate). */
  hp: number;
  /** Vida máxima. */
  maxHp: number;
  /** Nível do personagem. */
  level: number;
  /** Experiência acumulada. */
  xp: number;
  /** Progresso de XP dentro do nível atual, 0..1 (Etapa 11). */
  xpProgress: number;
  /** Moedas carregadas. */
  coins: number;
  /** Pontos de evolução disponíveis (Etapa 9). */
  attributePoints: number;
}

/** Monstro como ele trafega na rede (estado sincronizado). */
export interface MonsterState {
  id: string;
  /** Id no catálogo de monstros do servidor. */
  monsterId: string;
  name: string;
  /** Id do asset no catálogo do cliente. */
  sprite: string;
  x: number;
  y: number;
  dir: string;
  moving: boolean;
  hp: number;
  maxHp: number;
  alive: boolean;
}

/** Item caído no chão (drop), aguardando coleta (Etapa 7). */
export interface GroundItemState {
  id: string;
  /** Id no catálogo de itens (Etapa 7). */
  itemId: string;
  qty: number;
  x: number;
  y: number;
}

/** Opções aceitas ao entrar numa sala. */
export interface JoinOptions {
  /** Nome de exibição desejado para o personagem. */
  name?: string;
  /** Mapa desejado (padrão: mapa inicial do servidor). */
  mapId?: string;
  /** Token de acesso (Etapa 4 — contas). */
  token?: string;
  /** Personagem escolhido (Etapa 4 — contas). */
  characterId?: string;
  /**
   * Código de transferência de portal (Etapa 5): emitido pelo
   * servidor quando o jogador pisa num portal; valida o nascimento
   * no ponto de chegada do mapa de destino. Uso único.
   */
  transferCode?: string;
}

/** Corpo da resposta do endpoint GET /health do servidor. */
export interface HealthStatus {
  status: "ok";
  env: string;
  db: "up" | "down";
  uptimeSeconds: number;
  timestamp: string;
}

/** Uma pilha do inventário como o cliente a exibe (Etapa 7). */
export interface InventoryEntryState {
  rowId: string;
  itemId: string;
  name: string;
  category: string;
  qty: number;
  stackable: boolean;
  /** Slot equipado; null = mochila. */
  equippedSlot: string | null;
  /** Cura (poções). */
  heal?: number;
}

/** Pet ativo no mundo, como trafega na rede (Etapa 8). */
export interface PetState {
  id: string;
  /** sessionId do dono (para o cliente agrupar/exibir). */
  ownerId: string;
  name: string;
  speciesId: string;
  sprite: string;
  level: number;
  x: number;
  y: number;
  dir: string;
  moving: boolean;
}

/** Instância de pet de um personagem, para a lista do dono (Etapa 8). */
export interface PetInstanceState {
  id: string;
  speciesId: string;
  name: string;
  sprite: string;
  rarity: string;
  level: number;
  xp: number;
  active: boolean;
}
