/**
 * @harcal/shared — contratos e tipos compartilhados entre cliente e servidor.
 * Pacote TypeScript puro: não pode depender de Phaser, Colyseus, Node ou DOM.
 *
 * Organização (árvore oficial):
 * - types/     — tipos de domínio (jogador, mundo, contas, itens, pets...)
 * - constants/ — constantes de rede/mundo/jogo
 * - schemas/   — protocolo de rede e erros (contratos de comunicação)
 *
 * As re-exportações são NOMEADAS de propósito (em vez de `export *`):
 * assim o bundler do cliente (Rollup/Vite) consegue detectar
 * estaticamente cada export no pacote CommonJS compilado.
 */
export type { PlayerState, JoinOptions, HealthStatus, MonsterState, GroundItemState, InventoryEntryState, PetState, PetInstanceState } from "./types/types";
export type {
  Direction,
  PortalDef,
  RoutePoint,
  NpcDef,
  ZoneDef,
  MonsterSpawnDef,
  MapData,
} from "./types/world";
export {
  directionFromVector,
  tileIndex,
  isInsideMap,
  isTileSolid,
  isPixelWalkable,
  moveWithCollision,
  chunkKey,
  chunkOfTile,
  chunkKeysAround,
  tileToPixelCenter,
  tileToPixelFeet,
  portalAt,
  zoneAt,
} from "./types/world";

export type {
  AccountRole,
  AccountPublic,
  CharacterAttributes,
  CharacterData,
  AppearanceDef,
  AuthTokens,
} from "./types/accounts";
export {
  DEFAULT_ATTRIBUTES,
  APPEARANCE_CATALOG,
  RESERVED_NAMES,
  isValidAppearance,
  validateEmail,
  validatePassword,
  validateCharacterName,
} from "./types/accounts";

export { RoomNames, MessageType, PROTOCOL_VERSION } from "./schemas/protocol";
export type { RoomName, InputMessage, PortalMessage, TalkNpcMessage, DialogueMessage, SystemMessage, PickupMessage, EquipMessage, UnequipMessage, UseItemMessage, InventoryUpdateMessage, PetSummonMessage, PetsUpdateMessage, AllocatePointMessage, ShopBuyMessage, ShopSellMessage, ShopResultMessage, ShopUpdateMessage, StorageMoveMessage, StorageUpdateMessage, QuestRefMessage, QuestsUpdateMessage, ChatSendMessage, ChatMessage, PartyInviteMessage, PartyUpdateMessage, PartyInvitedMessage } from "./schemas/protocol";

export { AppError, ErrorCode } from "./schemas/errors";
export type { ApiErrorBody } from "./schemas/errors";

export {
  NetworkConstants,
  WorldConstants,
  TileConstants,
  PlayerConstants,
} from "./constants/constants";
