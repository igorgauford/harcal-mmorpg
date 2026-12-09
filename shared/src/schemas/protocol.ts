/**
 * Contrato do protocolo de rede cliente <-> servidor.
 * Qualquer mudança aqui é uma mudança de contrato: cliente e servidor
 * precisam ser atualizados (e o PROTOCOL_VERSION incrementado se a
 * mudança quebrar compatibilidade).
 */

/** Versão do protocolo de mensagens. (2 = movimento autoritativo, Etapa 3; 3 = mundo: portais/NPCs/zonas, Etapa 5) */
export const PROTOCOL_VERSION = 9;

/** Nomes das salas do Colyseus. */
export const RoomNames = {
  WORLD: "world",
  /** Nome da sala de um mapa específico: uma sala por mapa (Etapa 5). */
  worldRoomName: (mapId: string): string => `world_${mapId}`,
} as const;

export type RoomName = (typeof RoomNames)[keyof typeof RoomNames];

/**
 * Tipos de mensagem trocadas dentro das salas.
 * Desde a Etapa 3 o movimento é AUTORITATIVO: o cliente envia apenas
 * COMANDOS DE ENTRADA (direção desejada) e o servidor calcula a posição.
 * Não existe mensagem que permita ao cliente definir a própria posição.
 */
export enum MessageType {
  /**
   * Cliente -> servidor: comando de movimento { dx, dy, seq }.
   * (dx, dy) é o vetor de direção desejado; o servidor normaliza o
   * módulo para no máximo 1, aplica a velocidade oficial e a colisão.
   */
  INPUT = "input",
  /** Cliente -> servidor: verificação de latência. */
  PING = "ping",
  /** Servidor -> cliente: resposta ao PING. */
  PONG = "pong",
  /**
   * Servidor -> cliente (Etapa 5): o jogador pisou num portal válido.
   * Traz o mapa de destino e um CÓDIGO de transferência de uso único
   * emitido pelo servidor — o cliente entra na sala do novo mapa
   * apresentando o código, e o servidor o valida (sem código válido,
   * ninguém nasce no ponto de chegada do portal).
   */
  PORTAL = "portal",
  /** Cliente -> servidor (Etapa 5): conversar com um NPC { npcId }. */
  TALK_NPC = "talk_npc",
  /** Servidor -> cliente (Etapa 5): linhas de diálogo de um NPC. */
  DIALOGUE = "dialogue",
  /** Servidor -> cliente (Etapa 5): aviso do sistema { text }. */
  SYSTEM = "system",
  /**
   * Cliente -> servidor (Etapa 6): atacar. Sem alvo: o servidor
   * escolhe o monstro vivo mais próximo dentro do alcance oficial,
   * aplica o cooldown e calcula o dano. O cliente nunca informa
   * dano, alvo válido ou resultado.
   */
  ATTACK = "attack",
  /**
   * Cliente -> servidor (Etapa 7): coletar um item do chão
   * { groundItemId }. O servidor valida distância, existência e
   * espaço na mochila.
   */
  PICKUP = "pickup",
  /** Cliente -> servidor (Etapa 7): equipar uma pilha { rowId }. */
  EQUIP = "equip",
  /** Cliente -> servidor (Etapa 7): desequipar um slot { slot }. */
  UNEQUIP = "unequip",
  /** Cliente -> servidor (Etapa 7): usar um item (poção) { rowId }. */
  USE_ITEM = "use_item",
  /**
   * Servidor -> cliente (Etapa 7): inventário completo do próprio
   * jogador (mochila + equipados). É privado: vai só ao dono.
   */
  INVENTORY_UPDATE = "inventory_update",
  /** Cliente -> servidor (Etapa 8): invocar um pet { petId }. */
  PET_SUMMON = "pet_summon",
  /** Cliente -> servidor (Etapa 8): guardar o pet ativo. */
  PET_DISMISS = "pet_dismiss",
  /** Servidor -> cliente (Etapa 8): lista de pets do próprio jogador. */
  PETS_UPDATE = "pets_update",
  /** Cliente -> servidor (Etapa 9): distribuir ponto de evolução { attr }. */
  ALLOCATE_POINT = "allocate_point",
  /** Cliente -> servidor (Etapa 9): comprar em loja de NPC { npcId, itemId, qty, requestId }. */
  SHOP_BUY = "shop_buy",
  /** Cliente -> servidor (Etapa 9): vender à loja { npcId, rowId, qty, requestId }. */
  SHOP_SELL = "shop_sell",
  /** Servidor -> cliente (Etapa 9): catálogo da loja ao conversar com o NPC lojista. */
  SHOP_UPDATE = "shop_update",
  /** Servidor -> cliente (Etapa 9): resultado de compra/venda { requestId, ok, message }. */
  SHOP_RESULT = "shop_result",
  /** Cliente -> servidor (Etapa 9): depositar no armazém { rowId, qty }. */
  STORAGE_DEPOSIT = "storage_deposit",
  /** Cliente -> servidor (Etapa 9): retirar do armazém { rowId, qty }. */
  STORAGE_WITHDRAW = "storage_withdraw",
  /** Servidor -> cliente (Etapa 9): conteúdo do armazém (privado). */
  STORAGE_UPDATE = "storage_update",
  /** Cliente -> servidor (Etapa 9): aceitar missão { questId }. */
  QUEST_ACCEPT = "quest_accept",
  /** Cliente -> servidor (Etapa 9): entregar missão pronta { questId }. */
  QUEST_TURNIN = "quest_turnin",
  /** Servidor -> cliente (Etapa 9): missões e progresso do jogador (privado). */
  QUESTS_UPDATE = "quests_update",
  /** Cliente -> servidor (Etapa 10): enviar mensagem de chat. */
  CHAT_SEND = "chat_send",
  /** Servidor -> cliente (Etapa 10): mensagem de chat. */
  CHAT = "chat",
  /** Cliente -> servidor (Etapa 10): convidar personagem online p/ party. */
  PARTY_INVITE = "party_invite",
  /** Cliente -> servidor (Etapa 10): aceitar convite de party pendente. */
  PARTY_ACCEPT = "party_accept",
  /** Cliente -> servidor (Etapa 10): sair da party. */
  PARTY_LEAVE = "party_leave",
  /** Servidor -> cliente (Etapa 10): estado atual da party. */
  PARTY_UPDATE = "party_update",
  /** Servidor -> cliente (Etapa 10): convite de party recebido. */
  PARTY_INVITED = "party_invited",
}

/** Payload da mensagem INPUT (comando de movimento). */
export interface InputMessage {
  /** Componente X do vetor de direção desejado (-1..1). */
  dx: number;
  /** Componente Y do vetor de direção desejado (-1..1). */
  dy: number;
  /** Sequência crescente do cliente (diagnóstico/ordenação). */
  seq: number;
}

/** Payload da mensagem PORTAL (servidor -> cliente). */
export interface PortalMessage {
  /** Mapa de destino. */
  toMap: string;
  /** Código de transferência de uso único, emitido pelo servidor. */
  code: string;
}

/** Payload da mensagem TALK_NPC (cliente -> servidor). */
export interface TalkNpcMessage {
  npcId: string;
}

/** Payload da mensagem DIALOGUE (servidor -> cliente). */
export interface DialogueMessage {
  npcId: string;
  name: string;
  lines: string[];
}

/** Payload da mensagem SYSTEM (servidor -> cliente). */
export interface SystemMessage {
  text: string;
}

/** Payloads das mensagens de inventário (Etapa 7). */
export interface PickupMessage {
  groundItemId: string;
}
export interface EquipMessage {
  rowId: string;
}
export interface UnequipMessage {
  slot: string;
}
export interface UseItemMessage {
  rowId: string;
}
export interface InventoryUpdateMessage {
  items: import("../types/types").InventoryEntryState[];
  capacity: number;
}

/** Payloads das mensagens de pets (Etapa 8). */
export interface PetSummonMessage {
  petId: string;
}
export interface PetsUpdateMessage {
  pets: import("../types/types").PetInstanceState[];
}

/** Payloads da Etapa 9 (progressão e economia). */
export interface AllocatePointMessage {
  attr: "attack" | "defense" | "maxHp";
}
export interface ShopBuyMessage {
  npcId: string;
  itemId: string;
  qty: number;
  requestId: string;
}
export interface ShopSellMessage {
  npcId: string;
  rowId: string;
  qty: number;
  requestId: string;
}
export interface ShopResultMessage {
  requestId: string;
  ok: boolean;
  message: string;
}
export interface ShopUpdateMessage {
  npcId: string;
  name: string;
  sellRatio: number;
  items: Array<{ itemId: string; name: string; price: number }>;
}
export interface StorageMoveMessage {
  rowId: string;
  qty: number;
}
export interface StorageUpdateMessage {
  items: import("../types/types").InventoryEntryState[];
  capacity: number;
}
export interface QuestRefMessage {
  questId: string;
}
/** Cliente -> servidor (Etapa 10): chat — o servidor impõe a identidade. */
export interface ChatSendMessage {
  channel: "local" | "global" | "private";
  text: string;
  to?: string;
}

/** Servidor -> cliente (Etapa 10): mensagem de chat entregue. */
export interface ChatMessage {
  channel: "local" | "global" | "private" | "system";
  from: string;
  text: string;
  at: number;
}

/** Cliente -> servidor (Etapa 10): convite de party pelo nome. */
export interface PartyInviteMessage {
  targetName: string;
}

/** Servidor -> cliente (Etapa 10): membros atuais da party. */
export interface PartyUpdateMessage {
  partyId: string;
  leaderAccountId: string;
  members: Array<{ accountId: string; name: string; leader: boolean }>;
}

/** Servidor -> cliente (Etapa 10): você foi convidado para uma party. */
export interface PartyInvitedMessage {
  partyId: string;
  fromName: string;
  expiresInSeconds: number;
}

export interface QuestsUpdateMessage {
  quests: Array<{
    questId: string;
    name: string;
    description: string;
    npcId: string;
    status: "available" | "active" | "completed" | "claimed";
    progress: number;
    count: number;
  }>;
}
