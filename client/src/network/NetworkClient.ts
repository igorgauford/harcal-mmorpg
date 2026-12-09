import { Client, type Room } from "colyseus.js";
import {
  MessageType,
  RoomNames,
  type DialogueMessage,
  type InputMessage,
  type InventoryUpdateMessage,
  type PetsUpdateMessage,
  type QuestsUpdateMessage,
  ChatMessage,
  PartyUpdateMessage,
  PartyInvitedMessage,
  type ShopResultMessage,
  type ShopUpdateMessage,
  type StorageUpdateMessage,
  type PlayerState,
  type PortalMessage,
  type SystemMessage,
} from "@harcal/shared";
import { clientConfig } from "../config";
import { logger } from "../logger";

/** Pet ativo como ele aparece no estado sincronizado. */
export interface PetStateLike {
  id: string;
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

/** Monstro como ele aparece no estado sincronizado. */
export interface MonsterStateLike {
  id: string;
  monsterId: string;
  name: string;
  sprite: string;
  x: number;
  y: number;
  dir: string;
  moving: boolean;
  hp: number;
  maxHp: number;
  alive: boolean;
}

/** Item de chão como ele aparece no estado sincronizado. */
export interface GroundItemStateLike {
  id: string;
  itemId: string;
  qty: number;
  x: number;
  y: number;
}

/** NPC como ele aparece no estado sincronizado. */
export interface NpcStateLike {
  id: string;
  name: string;
  sprite: string;
  x: number;
  y: number;
  dir: string;
  moving: boolean;
}

/** Visão mínima do estado sincronizado (o Schema do servidor, no cliente). */
interface WorldStateLike {
  players: {
    size: number;
    forEach: (cb: (player: PlayerState, key: string) => void) => void;
    onAdd?: (cb: (player: PlayerState, key: string) => void) => void;
    onRemove?: (cb: (player: PlayerState, key: string) => void) => void;
  };
  npcs: {
    size: number;
    forEach: (cb: (npc: NpcStateLike, key: string) => void) => void;
  };
  monsters: {
    size: number;
    forEach: (cb: (monster: MonsterStateLike, key: string) => void) => void;
  };
  groundItems: {
    size: number;
    forEach: (cb: (item: GroundItemStateLike, key: string) => void) => void;
  };
  pets: {
    size: number;
    forEach: (cb: (pet: PetStateLike, key: string) => void) => void;
  };
}

/**
 * Rede do cliente (Etapa 3 — multiplayer autoritativo):
 * - conecta na sala do Colyseus e guarda o token de reconexão;
 * - envia apenas COMANDOS DE ENTRADA (INPUT) — nunca a posição;
 * - expõe o estado sincronizado (somente leitura) para as cenas.
 * Nenhuma regra de jogo aqui — só transporte.
 */
export class NetworkClient {
  private readonly client: Client;
  private room: Room | null = null;
  private reconnectionToken: string | null = null;
  private inputSeq = 0;
  /** Verdadeiro durante uma saída proposital (portal): não dispara onDisconnected. */
  private intentionalLeave = false;
  private lastSentInput = { x: 0, y: 0 };
  private lastInputSentAt = 0;

  /** Chamado quando a conexão cai (a cena decide se tenta reconectar). */
  onDisconnected: ((code: number) => void) | null = null;
  /** Servidor mandou atravessar um portal (Etapa 5). */
  onPortal: ((msg: PortalMessage) => void) | null = null;
  /** Diálogo de NPC recebido (Etapa 5). */
  onDialogue: ((msg: DialogueMessage) => void) | null = null;
  /** Aviso do sistema (Etapa 5). */
  onSystem: ((msg: SystemMessage) => void) | null = null;
  /** Inventário atualizado (Etapa 7) — mensagem privada do servidor. */
  onInventory: ((msg: InventoryUpdateMessage) => void) | null = null;
  /** Lista de pets atualizada (Etapa 8) — mensagem privada do servidor. */
  onPets: ((msg: PetsUpdateMessage) => void) | null = null;
  /** Catálogo de loja recebido ao conversar com NPC lojista (Etapa 9). */
  onShop: ((msg: ShopUpdateMessage) => void) | null = null;
  /** Resultado de compra/venda (Etapa 9). */
  onShopResult: ((msg: ShopResultMessage) => void) | null = null;
  onChat: ((msg: ChatMessage) => void) | null = null;
  onPartyUpdate: ((msg: PartyUpdateMessage) => void) | null = null;
  onPartyInvited: ((msg: PartyInvitedMessage) => void) | null = null;
  /** Conteúdo do armazém (Etapa 9). */
  onStorage: ((msg: StorageUpdateMessage) => void) | null = null;
  /** Missões do jogador (Etapa 9). */
  onQuests: ((msg: QuestsUpdateMessage) => void) | null = null;

  constructor() {
    this.client = new Client(clientConfig.colyseusUrl);
  }

  get sessionId(): string | null {
    return this.room?.sessionId ?? null;
  }

  get isConnected(): boolean {
    return this.room !== null;
  }

  async connect(
    playerName: string,
    options: {
      token?: string;
      characterId?: string;
      mapId?: string;
      /** Sala específica (uma por mapa — Etapa 5). Padrão: "world". */
      roomName?: string;
      /** Código de transferência de portal (Etapa 5). */
      transferCode?: string;
    } = {},
  ): Promise<Room> {
    try {
      const room = await this.client.joinOrCreate(
        options.roomName ?? RoomNames.WORLD,
        {
          name: playerName,
          token: options.token,
          characterId: options.characterId,
          mapId: options.mapId,
          transferCode: options.transferCode,
        },
      );
      this.attachRoom(room);
      logger.info("Conectado à sala", {
        room: options.roomName ?? RoomNames.WORLD,
        sessionId: room.sessionId,
        url: clientConfig.colyseusUrl,
      });
      return room;
    } catch (err) {
      logger.error("Falha ao conectar no servidor Colyseus", err);
      throw err;
    }
  }

  /** Registra os handlers da sala atual (conexão, reconexão, portal). */
  private attachRoom(room: Room): void {
    this.room = room;
    this.reconnectionToken = room.reconnectionToken;
    room.onError((code, message) => {
      logger.error("Erro na sala", { code, message });
    });
    room.onLeave((code) => {
      logger.warn("Desconectado da sala", { code });
      if (this.room === room) this.room = null;
      const intentional = this.intentionalLeave;
      this.intentionalLeave = false;
      if (!intentional) this.onDisconnected?.(code);
    });
    room.onMessage(MessageType.PORTAL, (msg: PortalMessage) => {
      this.onPortal?.(msg);
    });
    room.onMessage(MessageType.DIALOGUE, (msg: DialogueMessage) => {
      this.onDialogue?.(msg);
    });
    room.onMessage(MessageType.SYSTEM, (msg: SystemMessage) => {
      this.onSystem?.(msg);
    });
    room.onMessage(MessageType.INVENTORY_UPDATE, (msg: InventoryUpdateMessage) => {
      this.onInventory?.(msg);
    });
    room.onMessage(MessageType.PETS_UPDATE, (msg: PetsUpdateMessage) => {
      this.onPets?.(msg);
    });
    room.onMessage(MessageType.SHOP_UPDATE, (msg: ShopUpdateMessage) => {
      this.onShop?.(msg);
    });
    room.onMessage(MessageType.SHOP_RESULT, (msg: ShopResultMessage) => {
      this.onShopResult?.(msg);
    });
    room.onMessage(MessageType.CHAT, (msg: ChatMessage) => {
      this.onChat?.(msg);
    });
    room.onMessage(MessageType.PARTY_UPDATE, (msg: PartyUpdateMessage) => {
      this.onPartyUpdate?.(msg);
    });
    room.onMessage(MessageType.PARTY_INVITED, (msg: PartyInvitedMessage) => {
      this.onPartyInvited?.(msg);
    });
    room.onMessage(MessageType.STORAGE_UPDATE, (msg: StorageUpdateMessage) => {
      this.onStorage?.(msg);
    });
    room.onMessage(MessageType.QUESTS_UPDATE, (msg: QuestsUpdateMessage) => {
      this.onQuests?.(msg);
    });
    const players = (room.state as WorldStateLike).players;
    players.onAdd?.((player, key) => {
      logger.info("Jogador entrou (estado)", { key, name: player.name });
    });
    players.onRemove?.((_player, key) => {
      logger.info("Jogador saiu (estado)", { key });
    });
  }

  /**
   * Atravessa um portal (Etapa 5): sai da sala atual e entra na sala
   * do mapa de destino apresentando o código emitido pelo servidor.
   */
  async transfer(
    toMap: string,
    code: string,
    playerName: string,
    options: { token?: string; characterId?: string } = {},
  ): Promise<Room> {
    if (this.room) {
      const old = this.room;
      this.intentionalLeave = true; // saída proposital (portal)
      await old.leave(true);
      if (this.room === old) this.room = null;
    }
    return this.connect(playerName, {
      ...options,
      roomName: RoomNames.worldRoomName(toMap),
      transferCode: code,
    });
  }

  /** Coleta um item do chão (Etapa 7; o servidor valida tudo). */
  sendPickup(groundItemId: string): void {
    this.room?.send(MessageType.PICKUP, { groundItemId });
  }

  /** Equipa uma pilha do inventário (Etapa 7). */
  sendEquip(rowId: string): void {
    this.room?.send(MessageType.EQUIP, { rowId });
  }

  /** Desequipa um slot (Etapa 7). */
  sendUnequip(slot: string): void {
    this.room?.send(MessageType.UNEQUIP, { slot });
  }

  /** Usa um item do inventário (Etapa 7). */
  sendUseItem(rowId: string): void {
    this.room?.send(MessageType.USE_ITEM, { rowId });
  }

  /** Invoca um pet (Etapa 8; o servidor valida a posse). */
  sendPetSummon(petId: string): void {
    this.room?.send(MessageType.PET_SUMMON, { petId });
  }

  /** Guarda o pet ativo (Etapa 8). */
  sendPetDismiss(): void {
    this.room?.send(MessageType.PET_DISMISS, {});
  }

  /** Pets ativos do estado sincronizado (somente leitura). */
  getPets(): WorldStateLike["pets"] | null {
    if (!this.room) return null;
    return (this.room.state as WorldStateLike).pets;
  }

  /** Distribui um ponto de evolução (Etapa 9; servidor valida o saldo). */
  sendAllocatePoint(attr: "attack" | "defense" | "maxHp"): void {
    this.room?.send(MessageType.ALLOCATE_POINT, { attr });
  }

  /** Compra em loja de NPC (Etapa 9) — requestId único = idempotência. */
  sendShopBuy(npcId: string, itemId: string, qty = 1): void {
    this.room?.send(MessageType.SHOP_BUY, {
      npcId,
      itemId,
      qty,
      requestId: crypto.randomUUID(),
    });
  }

  /** Vende uma pilha à loja (Etapa 9) — requestId único = idempotência. */
  sendShopSell(npcId: string, rowId: string, qty = 1): void {
    this.room?.send(MessageType.SHOP_SELL, {
      npcId,
      rowId,
      qty,
      requestId: crypto.randomUUID(),
    });
  }

  /** Deposita no armazém (Etapa 9). */
  sendStorageDeposit(rowId: string, qty: number): void {
    this.room?.send(MessageType.STORAGE_DEPOSIT, { rowId, qty });
  }

  /** Retira do armazém (Etapa 9). */
  sendStorageWithdraw(rowId: string, qty: number): void {
    this.room?.send(MessageType.STORAGE_WITHDRAW, { rowId, qty });
  }

  /** Aceita uma missão (Etapa 9). */
  /** Chat (Etapa 10): o servidor impõe nome/canal e o rate limit. */
  sendChat(channel: "local" | "global" | "private", text: string, to?: string): void {
    this.room?.send(MessageType.CHAT_SEND, { channel, text, to });
  }

  /** Party (Etapa 10). */
  sendPartyInvite(targetName: string): void {
    this.room?.send(MessageType.PARTY_INVITE, { targetName });
  }

  sendPartyAccept(): void {
    this.room?.send(MessageType.PARTY_ACCEPT, {});
  }

  sendPartyLeave(): void {
    this.room?.send(MessageType.PARTY_LEAVE, {});
  }

  sendQuestAccept(questId: string): void {
    this.room?.send(MessageType.QUEST_ACCEPT, { questId });
  }

  /** Entrega uma missão pronta (Etapa 9). */
  sendQuestTurnin(questId: string): void {
    this.room?.send(MessageType.QUEST_TURNIN, { questId });
  }

  /** Pede conversa com um NPC (o servidor valida a distância). */
  sendTalk(npcId: string): void {
    this.room?.send(MessageType.TALK_NPC, { npcId });
  }

  /** NPCs do estado sincronizado (somente leitura). */
  getNpcs(): WorldStateLike["npcs"] | null {
    if (!this.room) return null;
    return (this.room.state as WorldStateLike).npcs;
  }

  /** Ataca (Etapa 6): o servidor escolhe o alvo e calcula o dano. */
  sendAttack(): void {
    this.room?.send(MessageType.ATTACK, {});
  }

  /** Monstros do estado sincronizado (somente leitura). */
  getMonsters(): WorldStateLike["monsters"] | null {
    if (!this.room) return null;
    return (this.room.state as WorldStateLike).monsters;
  }

  /** Itens de chão do estado sincronizado (somente leitura). */
  getGroundItems(): WorldStateLike["groundItems"] | null {
    if (!this.room) return null;
    return (this.room.state as WorldStateLike).groundItems;
  }

  /**
   * Acesso somente-leitura ao mapa de jogadores do estado sincronizado
   * (usado pelas cenas para desenhar os jogadores remotos).
   */
  getPlayers(): WorldStateLike["players"] | null {
    if (!this.room) return null;
    return (this.room.state as WorldStateLike).players;
  }

  /** O próprio jogador no estado sincronizado (para reconciliação). */
  getOwnPlayer(): PlayerState | null {
    const players = this.getPlayers();
    if (!players || !this.sessionId) return null;
    let own: PlayerState | null = null;
    players.forEach((player, key) => {
      if (key === this.sessionId) own = player;
    });
    return own;
  }

  /**
   * Envia um COMANDO DE ENTRADA (direção desejada) ao servidor.
   * O servidor é quem calcula a posição — o cliente nunca a define.
   * Envia na mudança do vetor e, enquanto ele for diferente de zero,
   * repete a cada 150 ms (heartbeat simples contra perda de pacote).
   */
  sendInput(dx: number, dy: number): void {
    if (!this.room) return;
    const now = performance.now();
    const changed =
      Math.abs(dx - this.lastSentInput.x) > 0.01 ||
      Math.abs(dy - this.lastSentInput.y) > 0.01;
    const heartbeat = (dx !== 0 || dy !== 0) && now - this.lastInputSentAt >= 150;
    if (!changed && !heartbeat) return;
    this.lastSentInput = { x: dx, y: dy };
    this.lastInputSentAt = now;
    const message: InputMessage = { dx, dy, seq: ++this.inputSeq };
    this.room.send(MessageType.INPUT, message);
  }

  /**
   * Reconexão: usa o token guardado para recuperar a MESMA sessão
   * (o servidor mantém a entidade durante a janela de reconexão).
   */
  async reconnect(): Promise<Room | null> {
    if (!this.reconnectionToken) return null;
    try {
      const room = await this.client.reconnect(this.reconnectionToken);
      this.attachRoom(room);
      logger.info("Reconectado à sala", { sessionId: room.sessionId });
      return room;
    } catch (err) {
      logger.warn("Reconexão falhou (janela expirada?)", err);
      return null;
    }
  }

  async disconnect(): Promise<void> {
    if (this.room) {
      await this.room.leave();
      this.room = null;
      logger.info("Conexão encerrada");
    }
  }
}
