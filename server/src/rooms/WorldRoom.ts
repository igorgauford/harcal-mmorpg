import { Room, ServerError, type Client } from "colyseus";
import {
  AppError,
  MessageType,
  NetworkConstants,
  PlayerConstants,
  directionFromVector,
  isPixelWalkable,
  moveWithCollision,
  portalAt,
  tileToPixelFeet,
  type CharacterData,
  type InputMessage,
  type JoinOptions,
  type MapData,
  type NpcDef,
  type TalkNpcMessage,
} from "@harcal/shared";
import { WorldState, Player, Npc, Monster, GroundItem, Pet } from "./state";
import { getPetSpecies } from "../pets/catalog";
import {
  listPets,
  createPet,
  setActivePet,
  addPetXp,
  type PetInstance,
} from "../pets/service";
import { pickHatchSpecies } from "../pets/pets";
import type { PetSummonMessage } from "@harcal/shared";
import {
  loadProgressionConfig,
  xpProgressFraction,
  levelForTotalXp as levelForXpConfigured,
} from "../economy/progression";
import { applyCoinDelta } from "../economy/coins";
import {
  getShop,
  getProcessedPurchase,
  recordProcessedPurchase,
} from "../economy/shops";
import {
  allQuestDefs,
  getQuestDef,
  loadQuestProgress,
  saveQuestProgress,
  type QuestProgress,
} from "../economy/quests";
import { loadStorage, saveStorage, STORAGE_CAPACITY } from "../economy/storage";
import type {
  AllocatePointMessage,
  QuestRefMessage,
  ChatSendMessage,
  PartyInviteMessage,
  ShopBuyMessage,
  ShopSellMessage,
  StorageMoveMessage,
} from "@harcal/shared";
import { acquireMap, releaseMap } from "../systems/MapService";
import { issuePortalTransfer, consumePortalTransfer } from "../systems/PortalService";
import {
  findByCharacterName,
  handleChatSend,
  notifyAccount,
  registerChatClient,
  unregisterChatClient,
} from "../social/ChatService";
import {
  acceptInvite,
  inviteToParty,
  leaveParty,
  setPartyNotifier,
} from "../social/PartyService";
import { getMonsterDef, type MonsterDef } from "../monsters/catalog";
import { getItemDef, type EquipSlot } from "../items/catalog";
import {
  BACKPACK_CAPACITY,
  addToInventory,
  removeFromStack,
  equipStack,
  unequipSlot,
  equipmentBonuses,
  type InvStack,
} from "../items/inventory";
import { loadInventory, saveInventory } from "../items/service";
import type {
  EquipMessage,
  PickupMessage,
  UnequipMessage,
  UseItemMessage,
} from "@harcal/shared";
import {
  PLAYER_ATTACK_RANGE_PX,
  PLAYER_ATTACK_COOLDOWN_MS,
  rollDamage,
  rollInt,
  levelForTotalXp,
  derivedStats,
} from "../combat/combat";
import { DEFAULT_ATTRIBUTES, type CharacterAttributes } from "@harcal/shared";
import { verifyAccessToken } from "../accounts/tokens";
import { getCharacter, saveCharacterPosition, saveCharacterProgress } from "../accounts/service";
import { config } from "../config";
import { logger } from "../logger";

/** Estado interno (não sincronizado) de um jogador na sala. */
interface PlayerRuntime {
  /** Último vetor de entrada recebido (já validado/normalizado). */
  input: { x: number; y: number };
  /** Última sequência de entrada recebida. */
  lastSeq: number;
  /** Personagem persistido vinculado (quando entrou com conta — Etapa 4). */
  characterId?: string;
  accountId?: string;
  /** Até quando (epoch ms) portais são ignorados para este jogador. */
  portalCooldownUntil: number;
  /** Atributos-base do personagem (combate — Etapa 6). */
  baseAttributes: CharacterAttributes;
  /** Instante do último ataque aceito (cooldown oficial). */
  lastAttackAt: number;
  /** Inventário do jogador (Etapa 7) — a sala é a fonte durante a sessão. */
  inventory: InvStack[];
  /** Pets do personagem (Etapa 8); vazio para convidados. */
  pets: PetInstance[];
  /** Pontos de evolução disponíveis (Etapa 9). */
  attributePoints: number;
  /** Armazém do jogador (Etapa 9). */
  storage: InvStack[];
  /** Progresso de missões (Etapa 9), por questId. */
  quests: Map<string, QuestProgress>;
}

/** Estado interno (não sincronizado) de um monstro. */
interface MonsterRuntime {
  def: MonsterDef;
  /** Ponto de nascimento (pixels, pés) — centro da patrulha/leash. */
  home: { x: number; y: number };
  /** Raio de patrulha em pixels. */
  radiusPx: number;
  targetSessionId: string | null;
  lastAttackAt: number;
  /** Quando renasce (epoch ms); 0 = vivo. */
  respawnAt: number;
  wanderTarget: { x: number; y: number } | null;
  wanderWaitUntil: number;
}

/** Estado interno (não sincronizado) de um NPC com rota. */
interface NpcRuntime {
  def: NpcDef;
  /** Índice do próximo ponto da rota. */
  waypoint: number;
  /** Pausa até este instante (epoch ms) ao chegar num ponto da rota. */
  waitUntil: number;
}

/** Distância máxima (px) para conversar com um NPC (~2,75 tiles). */
const TALK_RANGE_PX = 88;

/** Dados devolvidos pelo onAuth e lidos no onJoin via client.auth (Colyseus 0.15). */
interface AuthData {
  guest: boolean;
  accountId?: string;
  role?: string;
  character?: CharacterData;
}

/** Valida e normaliza o nome de exibição (2–20 caracteres imprimíveis). */
export function sanitizeNickname(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim().replace(/[\u0000-\u001f\u007f]/g, "");
  if (name.length < 2 || name.length > 20) return null;
  return name;
}

/**
 * Sala de mundo AUTORITATIVA (Etapa 3).
 *
 * - O cliente envia apenas comandos de entrada (INPUT: direção).
 * - O servidor simula o movimento num tick fixo: aplica a velocidade
 *   oficial e a colisão do mapa (funções puras do @harcal/shared).
 * - A posição no estado é a VERDADE; não existe mensagem que permita
 *   ao cliente definir a própria posição.
 * - Entrada/saída/reconexão: saída sem consentimento abre a janela de
 *   reconexão (a entidade permanece no estado, marcada desconectada).
 * - Limite de jogadores por sala: `maxClients` (configurável por env).
 */
setPartyNotifier((accountId, kind, payload) => {
  notifyAccount(accountId, kind, payload);
});

export class WorldRoom extends Room<WorldState> {

  /** Mensagem de sistema privada para um cliente. */
  protected sendSystem(client: Client, text: string): void {
    client.send(MessageType.SYSTEM, { text });
  }
  maxClients = config.roomMaxClients;

  /** Mapa desta sala (uma sala = um mapa). */
  protected mapId = "praca";
  protected map!: MapData;
  protected readonly runtime = new Map<string, PlayerRuntime>();
  protected readonly npcRuntime = new Map<string, NpcRuntime>();
  protected readonly monsterRuntime = new Map<string, MonsterRuntime>();
  private groundItemSeq = 0;

  onCreate(options: JoinOptions = {}): void {
    // Uma sala por mapa (Etapa 5): o nome da sala define o mapa
    // ("world_floresta" -> "floresta"); a sala "world" usa o mapa
    // das opções ou o inicial (compatibilidade).
    const fromRoomName = this.roomName?.startsWith("world_")
      ? this.roomName.slice("world_".length)
      : undefined;
    this.mapId = fromRoomName ?? options.mapId ?? "praca";
    this.map = acquireMap(this.mapId);
    const state = new WorldState();
    this.setState(state);
    // NPCs do mapa entram no estado (fixos ou com rota simulada).
    for (const def of this.map.npcs) {
      const pos = tileToPixelFeet(this.map, def.x, def.y);
      const npc = new Npc();
      npc.id = def.id;
      npc.name = def.name;
      npc.sprite = def.sprite;
      npc.x = pos.x;
      npc.y = pos.y;
      npc.dir = "down";
      npc.moving = false;
      state.npcs.set(def.id, npc);
      this.npcRuntime.set(def.id, { def, waypoint: 0, waitUntil: 0 });
    }
    this.setPatchRate(1000 / NetworkConstants.PATCH_RATE_HZ);
    this.setSimulationInterval(
      (deltaMs) => this.simulate(deltaMs),
      1000 / NetworkConstants.SIMULATION_TICK_HZ,
    );

    this.onMessage(MessageType.INPUT, (client, message: InputMessage) => {
      this.handleInput(client, message);
    });
    this.onMessage(MessageType.PING, (client) => {
      client.send(MessageType.PONG, { at: Date.now() });
    });
    this.onMessage(MessageType.TALK_NPC, (client, message: TalkNpcMessage) => {
      this.handleTalkNpc(client, message);
    });
    this.onMessage(MessageType.ATTACK, (client) => {
      this.handleAttack(client);
    });
    this.onMessage(MessageType.PICKUP, (client, message: PickupMessage) => {
      this.handlePickup(client, message);
    });
    this.onMessage(MessageType.EQUIP, (client, message: EquipMessage) => {
      this.handleEquip(client, message);
    });
    this.onMessage(MessageType.UNEQUIP, (client, message: UnequipMessage) => {
      this.handleUnequip(client, message);
    });
    this.onMessage(MessageType.USE_ITEM, (client, message: UseItemMessage) => {
      this.handleUseItem(client, message);
    });
    this.onMessage(MessageType.PET_SUMMON, (client, message: PetSummonMessage) => {
      void this.handlePetSummon(client, message);
    });
    this.onMessage(MessageType.PET_DISMISS, (client) => {
      void this.handlePetDismiss(client);
    });
    this.onMessage(MessageType.ALLOCATE_POINT, (client, message: AllocatePointMessage) => {
      this.handleAllocatePoint(client, message);
    });
    this.onMessage(MessageType.SHOP_BUY, (client, message: ShopBuyMessage) => {
      void this.handleShopBuy(client, message);
    });
    this.onMessage(MessageType.SHOP_SELL, (client, message: ShopSellMessage) => {
      void this.handleShopSell(client, message);
    });
    this.onMessage(MessageType.STORAGE_DEPOSIT, (client, message: StorageMoveMessage) => {
      this.handleStorageMove(client, message, "deposit");
    });
    this.onMessage(MessageType.STORAGE_WITHDRAW, (client, message: StorageMoveMessage) => {
      this.handleStorageMove(client, message, "withdraw");
    });
    this.onMessage(MessageType.QUEST_ACCEPT, (client, message: QuestRefMessage) => {
      void this.handleQuestAccept(client, message);
    });
    this.onMessage(MessageType.CHAT_SEND, (client, message: ChatSendMessage) => {
      void handleChatSend(client.sessionId, message, (payload) => {
        this.broadcast(MessageType.CHAT, payload);
      });
    });
    this.onMessage(MessageType.PARTY_INVITE, (client, message: PartyInviteMessage) => {
      this.handlePartyInvite(client, message);
    });
    this.onMessage(MessageType.PARTY_ACCEPT, (client) => {
      const runtime = this.runtime.get(client.sessionId);
      const player = this.state.players.get(client.sessionId);
      if (!runtime?.accountId || !player) {
        this.sendSystem(client, "Entre com uma conta para usar party.");
        return;
      }
      const result = acceptInvite(runtime.accountId, player.name);
      this.sendSystem(
        client,
        result.ok ? "Você entrou na party." : "Nenhum convite de party válido.",
      );
    });
    this.onMessage(MessageType.PARTY_LEAVE, (client) => {
      const runtime = this.runtime.get(client.sessionId);
      if (runtime?.accountId) leaveParty(runtime.accountId);
    });
    this.onMessage(MessageType.QUEST_TURNIN, (client, message: QuestRefMessage) => {
      void this.handleQuestTurnin(client, message);
    });
    // Monstros do mapa (pontos de nascimento da configuração — Etapa 6).
    for (const spawnDef of this.map.monsterSpawns) {
      const def = getMonsterDef(spawnDef.monsterId);
      if (!def) {
        logger.warn({ monsterId: spawnDef.monsterId, mapId: this.mapId }, "Spawn de monstro sem definição no catálogo — ignorado");
        continue;
      }
      const home = tileToPixelFeet(this.map, spawnDef.x, spawnDef.y);
      for (let i = 0; i < spawnDef.count; i++) {
        const id = `${spawnDef.monsterId}@${spawnDef.x},${spawnDef.y}#${i}`;
        // Espalha as instâncias ao redor do ponto central.
        const angle = i * 2.4;
        const distPx = i === 0 ? 0 : spawnDef.radius * this.map.tileSize * 0.5;
        let px = home.x + Math.cos(angle) * distPx;
        let py = home.y + Math.sin(angle) * distPx;
        if (!isPixelWalkable(this.map, px, py)) {
          px = home.x;
          py = home.y;
        }
        const monster = new Monster();
        monster.id = id;
        monster.monsterId = def.id;
        monster.name = def.name;
        monster.sprite = def.sprite;
        monster.x = px;
        monster.y = py;
        monster.dir = "down";
        monster.hp = def.maxHp;
        monster.maxHp = def.maxHp;
        monster.alive = true;
        state.monsters.set(id, monster);
        this.monsterRuntime.set(id, {
          def,
          home,
          radiusPx: spawnDef.radius * this.map.tileSize,
          targetSessionId: null,
          lastAttackAt: 0,
          respawnAt: 0,
          wanderTarget: null,
          wanderWaitUntil: 0,
        });
      }
    }

    // Autosave de posição dos personagens autenticados (a cada 60 s).
    this.clock.setInterval(() => this.saveAllCharacters(), 60_000);

    logger.info({ room: this.roomName, mapId: this.mapId }, "Sala de mundo criada");
  }

  /**
   * Autenticação da entrada (Etapa 4):
   * - Com token + characterId: verifica o JWT, carrega o personagem e
   *   confere a AUTORIA (o personagem precisa ser da conta do token).
   * - Sem token: só entra como convidado se o ambiente permitir
   *   (`ALLOW_GUESTS`; em produção o padrão é exigir conta).
   */
  async onAuth(_client: Client, options: JoinOptions = {}): Promise<AuthData> {
    if (options.token || options.characterId) {
      const payload = options.token ? verifyAccessToken(options.token) : null;
      if (!payload) throw new ServerError(401, "Token inválido ou expirado");
      if (!options.characterId) {
        throw new ServerError(400, "characterId é obrigatório ao entrar com token");
      }
      try {
        const character = await getCharacter(payload.sub, options.characterId);
        return { guest: false, accountId: payload.sub, role: payload.role, character };
      } catch (err) {
        if (err instanceof AppError) throw new ServerError(err.statusCode, err.message);
        throw err;
      }
    }
    if (!config.allowGuests) {
      throw new ServerError(401, "Login necessário para entrar no mundo");
    }
    return { guest: true };
  }

  /** Salva a posição de todos os personagens autenticados na sala. */
  protected saveAllCharacters(): void {
    for (const [sessionId, rt] of this.runtime) {
      if (!rt.characterId) continue;
      const player = this.state.players.get(sessionId);
      if (!player) continue;
      saveCharacterPosition(rt.characterId, this.mapId, player.x, player.y, player.dir).catch(
        (err) => logger.error({ err, characterId: rt.characterId }, "Falha no autosave de posição"),
      );
    }
  }

  /** Valida o comando de entrada e guarda o vetor (módulo limitado a 1). */
  protected handleInput(client: Client, message: InputMessage): void {
    const rt = this.runtime.get(client.sessionId);
    const player = this.state.players.get(client.sessionId);
    if (!rt || !player || !player.connected) return;
    const dx = Number(message?.dx);
    const dy = Number(message?.dy);
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      rt.input = { x: dx / len, y: dy / len };
    } else {
      rt.input = { x: dx, y: dy };
    }
    if (typeof message?.seq === "number" && Number.isFinite(message.seq)) {
      rt.lastSeq = message.seq;
    }
  }

  /** Conversa com NPC: o servidor confere a DISTÂNCIA antes de responder. */
  protected handleTalkNpc(client: Client, message: TalkNpcMessage): void {
    const player = this.state.players.get(client.sessionId);
    const npcId = typeof message?.npcId === "string" ? message.npcId : "";
    const npcState = this.state.npcs.get(npcId);
    const def = this.map.npcs.find((n) => n.id === npcId);
    if (!player || !npcState || !def) return;
    const dist = Math.hypot(player.x - npcState.x, player.y - npcState.y);
    if (dist > TALK_RANGE_PX) {
      client.send(MessageType.SYSTEM, {
        text: "Você está longe demais para conversar.",
      });
      return;
    }
    client.send(MessageType.DIALOGUE, {
      npcId: def.id,
      name: def.name,
      lines: def.dialogue,
    });
    // Se o NPC tem loja, o catálogo vai junto (Etapa 9).
    const shop = getShop(def.id);
    if (shop) {
      client.send(MessageType.SHOP_UPDATE, {
        npcId: def.id,
        name: shop.name,
        sellRatio: shop.sellRatio,
        items: shop.buy
          .map((itemId) => {
            const item = getItemDef(itemId);
            return item ? { itemId, name: item.name, price: item.price } : null;
          })
          .filter((i) => i !== null),
      });
    }
  }

  /** Simula os NPCs com rota: andam entre os pontos, com pausa e colisão. */
  protected simulateNpcs(dt: number): void {
    const now = Date.now();
    for (const [npcId, rt] of this.npcRuntime) {
      const npc = this.state.npcs.get(npcId);
      if (!npc || !rt.def.route || rt.def.route.length === 0) continue;
      if (now < rt.waitUntil) {
        if (npc.moving) npc.moving = false;
        continue;
      }
      const targetTile = rt.def.route[rt.waypoint % rt.def.route.length]!;
      const target = tileToPixelFeet(this.map, targetTile.x, targetTile.y);
      const dx = target.x - npc.x;
      const dy = target.y - npc.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 3) {
        rt.waypoint = (rt.waypoint + 1) % rt.def.route.length;
        rt.waitUntil = now + 1200;
        npc.moving = false;
        continue;
      }
      const speed = rt.def.speed ?? 60;
      const step = Math.min(dist, speed * dt);
      const next = moveWithCollision(
        this.map,
        npc.x,
        npc.y,
        (dx / dist) * step,
        (dy / dist) * step,
        PlayerConstants.COLLISION_HALF_WIDTH,
      );
      const dir = directionFromVector(next.x - npc.x, next.y - npc.y);
      if (dir) npc.dir = dir;
      npc.moving = next.x !== npc.x || next.y !== npc.y;
      npc.x = next.x;
      npc.y = next.y;
    }
  }

  /**
   * Portais: se o jogador está sobre um tile de portal (e fora do
   * cooldown), o servidor emite o código de transferência e avisa o
   * cliente, que entra na sala do mapa de destino apresentando o
   * código. O servidor é a única autoridade sobre teleporte.
   */
  protected checkPortals(): void {
    const now = Date.now();
    for (const [sessionId, player] of this.state.players) {
      const rt = this.runtime.get(sessionId);
      if (!rt || !player.connected || now < rt.portalCooldownUntil) continue;
      const tx = Math.floor(player.x / this.map.tileSize);
      const ty = Math.floor(player.y / this.map.tileSize);
      const portal = portalAt(this.map, tx, ty);
      if (!portal) continue;
      const code = issuePortalTransfer(portal.targetMap, portal.targetX, portal.targetY);
      rt.portalCooldownUntil = now + 5000;
      rt.input = { x: 0, y: 0 };
      const client = this.clients.find((c) => c.sessionId === sessionId);
      client?.send(MessageType.PORTAL, { toMap: portal.targetMap, code });
      logger.info(
        { sessionId, de: this.mapId, para: portal.targetMap },
        "Jogador pisou num portal — transferência emitida",
      );
    }
  }

  /** Tick de simulação: integra o movimento de todos os jogadores. */
  protected simulate(deltaMs: number): void {
    const dt = Math.min(deltaMs, 100) / 1000; // trava anti-espiral
    const speed = PlayerConstants.SPEED_PX_PER_SEC;
    for (const [sessionId, player] of this.state.players) {
      const rt = this.runtime.get(sessionId);
      if (!rt || !player.connected) continue;
      const { x: ix, y: iy } = rt.input;
      if (ix === 0 && iy === 0) {
        if (player.moving) player.moving = false;
        continue;
      }
      const next = moveWithCollision(
        this.map,
        player.x,
        player.y,
        ix * speed * dt,
        iy * speed * dt,
        PlayerConstants.COLLISION_HALF_WIDTH,
      );
      player.x = next.x;
      player.y = next.y;
      player.moving = true;
      const dir = directionFromVector(ix, iy);
      if (dir) player.dir = dir;
    }
    this.simulateNpcs(dt);
    this.simulateMonsters(dt);
    this.simulatePets(dt);
    this.checkPortals();
  }

  // ------------------------------------------------------------------
  // Combate (Etapa 6) — tudo validado e calculado no servidor.
  // ------------------------------------------------------------------

  /**
   * Ataque do jogador: o servidor impõe o cooldown oficial, escolhe
   * o monstro vivo MAIS PRÓXIMO dentro do alcance e calcula o dano.
   * O cliente só diz "ataquei" — nunca alvo válido, dano ou morte.
   */
  protected handleAttack(client: Client): void {
    const player = this.state.players.get(client.sessionId);
    const rt = this.runtime.get(client.sessionId);
    if (!player || !rt || !player.connected) return;
    const now = Date.now();
    if (now - rt.lastAttackAt < PLAYER_ATTACK_COOLDOWN_MS) return;
    rt.lastAttackAt = now;

    let target: Monster | null = null;
    let bestDist = PLAYER_ATTACK_RANGE_PX;
    for (const monster of this.state.monsters.values()) {
      if (!monster.alive) continue;
      const d = Math.hypot(monster.x - player.x, monster.y - player.y);
      if (d <= bestDist) {
        bestDist = d;
        target = monster;
      }
    }
    if (!target) return;
    const mrt = this.monsterRuntime.get(target.id);
    if (!mrt) return;
    const stats = this.combatStats(rt, player.level);
    const dmg = rollDamage(stats.attack, mrt.def.defense);
    target.hp = Math.max(0, target.hp - dmg);
    const dir = directionFromVector(target.x - player.x, target.y - player.y);
    if (dir) player.dir = dir;
    logger.debug(
      { jogador: player.name, monstro: target.id, dano: dmg, hpRestante: target.hp },
      "Ataque de jogador aplicado",
    );
    if (target.hp <= 0) this.killMonster(target, client.sessionId);
  }

  /** Morte de monstro: XP/moedas ao matador, drops no chão, respawn agendado. */
  protected killMonster(monster: Monster, killerSessionId: string): void {
    const mrt = this.monsterRuntime.get(monster.id);
    if (!mrt) return;
    monster.alive = false;
    monster.moving = false;
    mrt.respawnAt = Date.now() + mrt.def.respawnMs;
    mrt.targetSessionId = null;

    // Drops viram entidades de chão (coleta na Etapa 7).
    for (const drop of mrt.def.drops) {
      if (Math.random() > drop.chance) continue;
      const item = new GroundItem();
      item.id = `drop-${this.mapId}-${++this.groundItemSeq}`;
      item.itemId = drop.itemId;
      item.qty = rollInt(drop.minQty, drop.maxQty);
      item.x = monster.x + rollInt(-10, 10);
      item.y = monster.y + rollInt(-6, 6);
      this.state.groundItems.set(item.id, item);
    }

    const killer = this.state.players.get(killerSessionId);
    const krt = this.runtime.get(killerSessionId);
    if (!killer || !krt) return;
    // Pet ativo do matador também ganha XP (Etapa 8).
    const activePet = krt.pets.find((pet) => pet.active);
    if (activePet) {
      void addPetXp(activePet.id, mrt.def.xpReward)
        .then((updated) => {
          if (!updated) return;
          krt.pets = krt.pets.map((pet) => (pet.id === updated.id ? updated : pet));
          const entity = this.state.pets.get(updated.id);
          if (entity) {
            const species = getPetSpecies(updated.speciesId);
            entity.level = updated.level;
            if (species) {
              entity.name = species.name;
              entity.sprite = species.sprite;
              entity.speciesId = species.id;
            }
          }
          this.refreshEquipmentStats(killerSessionId);
          const killerClient = this.clients.find((c) => c.sessionId === killerSessionId);
          if (killerClient) this.sendPetsUpdate(killerClient);
        })
        .catch((err) => logger.error({ err }, "Falha ao dar XP ao pet"));
    }
    const coins = rollInt(mrt.def.coins[0], mrt.def.coins[1]);
    this.gainXp(killerSessionId, mrt.def.xpReward);
    // Moedas: autenticados passam pelo LIVRO-RAZÃO (Etapa 9);
    // convidados usam só o valor da sessão.
    if (krt.characterId) {
      applyCoinDelta(krt.characterId, coins, "monster_loot", {
        monsterId: mrt.def.id,
      })
        .then((balance) => {
          killer.coins = balance;
          this.persistProgress(killerSessionId);
        })
        .catch((err) => logger.error({ err }, "Falha ao creditar moedas do monstro"));
    } else {
      killer.coins += coins;
    }
    this.persistProgress(killerSessionId);
    this.progressQuests(killerSessionId, mrt.def.id);
    logger.info(
      { monstro: monster.id, por: killer.name, xp: mrt.def.xpReward, moedas: coins },
      "Monstro morto",
    );
  }

  /**
   * Ganho de XP (Etapa 9): curva configurável; subir de nível dá
   * pontos de evolução e restaura a vida.
   */
  protected gainXp(sessionId: string, amount: number): void {
    const player = this.state.players.get(sessionId);
    const rt = this.runtime.get(sessionId);
    if (!player || !rt) return;
    player.xp += amount;
    const cfg = loadProgressionConfig();
    player.xpProgress = xpProgressFraction(player.xp, cfg.xpBase, cfg.maxLevel);
    const newLevel = levelForXpConfigured(player.xp, cfg.xpBase, cfg.maxLevel);
    if (newLevel > player.level) {
      const gained = newLevel - player.level;
      player.level = newLevel;
      rt.attributePoints += cfg.attributePointsPerLevel * gained;
      player.attributePoints = rt.attributePoints;
      player.maxHp = this.combatStats(rt, newLevel).maxHp;
      player.hp = player.maxHp;
      logger.info(
        { jogador: player.name, nivel: newLevel, pontos: rt.attributePoints },
        "Jogador subiu de nível",
      );
    }
  }

  /** Persiste nível/XP/moedas/atributos/pontos (autenticados). */
  protected persistProgress(sessionId: string): void {
    const player = this.state.players.get(sessionId);
    const rt = this.runtime.get(sessionId);
    if (!player || !rt?.characterId) return;
    saveCharacterProgress(rt.characterId, {
      level: player.level,
      xp: player.xp,
      coins: player.coins,
      attributes: rt.baseAttributes,
      attributePoints: rt.attributePoints,
    }).catch((err) => logger.error({ err }, "Falha ao salvar progresso"));
  }

  /** Avança missões de caça ativas quando um monstro morre. */
  protected progressQuests(sessionId: string, monsterId: string): void {
    const rt = this.runtime.get(sessionId);
    if (!rt) return;
    let changed = false;
    for (const progress of rt.quests.values()) {
      if (progress.status !== "active") continue;
      const def = getQuestDef(progress.questId);
      if (!def || def.type !== "kill" || def.monsterId !== monsterId) continue;
      progress.progress = Math.min(def.count, progress.progress + 1);
      changed = true;
      if (progress.progress >= def.count) {
        progress.status = "completed";
        const client = this.clients.find((c) => c.sessionId === sessionId);
        client?.send(MessageType.SYSTEM, {
          text: `Missão pronta: "${def.name}" — volte ao NPC para entregar.`,
        });
      }
      if (rt.characterId) {
        saveQuestProgress(rt.characterId, progress).catch((err) =>
          logger.error({ err }, "Falha ao salvar progresso de missão"),
        );
      }
    }
    if (changed) {
      const client = this.clients.find((c) => c.sessionId === sessionId);
      if (client) this.sendQuestsUpdate(client);
    }
  }

  /** Aplica dano a um jogador; trata a morte (respawn na cidade). */
  protected damagePlayer(sessionId: string, rawAttack: number): void {
    const player = this.state.players.get(sessionId);
    const rt = this.runtime.get(sessionId);
    if (!player || !rt) return;
    const stats = this.combatStats(rt, player.level);
    const dmg = rollDamage(rawAttack, stats.defense);
    player.hp = Math.max(0, player.hp - dmg);
    if (player.hp > 0) return;

    // Morte: vida restaurada e retorno à praça (a cidade).
    player.hp = player.maxHp;
    rt.input = { x: 0, y: 0 };
    const client = this.clients.find((c) => c.sessionId === sessionId);
    if (this.mapId === "praca") {
      const spawn = tileToPixelFeet(this.map, this.map.spawn.x, this.map.spawn.y);
      player.x = spawn.x;
      player.y = spawn.y;
    } else {
      const pracaSpawn = { x: 25, y: 20 };
      const code = issuePortalTransfer("praca", pracaSpawn.x, pracaSpawn.y);
      client?.send(MessageType.SYSTEM, {
        text: "Você foi derrotado e acordou na praça.",
      });
      client?.send(MessageType.PORTAL, { toMap: "praca", code });
    }
    logger.info({ jogador: player.name, mapa: this.mapId }, "Jogador morreu — respawn na praça");
  }

  // ------------------------------------------------------------------
  // Inventário e itens (Etapa 7) — tudo validado no servidor.
  // ------------------------------------------------------------------

  /** Atributos de combate efetivos: base + nível + equipamentos + passiva do pet. */
  protected combatStats(
    rt: PlayerRuntime,
    level: number,
  ): { attack: number; defense: number; maxHp: number } {
    const derived = derivedStats(rt.baseAttributes, level);
    const bonus = equipmentBonuses(rt.inventory);
    const stats = {
      attack: derived.attack + bonus.attack,
      defense: derived.defense + bonus.defense,
      maxHp: derived.maxHp + bonus.maxHp,
    };
    // Passiva do pet ativo (Etapa 8), aplicada pelo servidor.
    const activePet = rt.pets.find((pet) => pet.active);
    const species = activePet ? getPetSpecies(activePet.speciesId) : undefined;
    if (species) {
      if (species.passive.type === "attack_bonus") stats.attack += species.passive.value;
      if (species.passive.type === "defense_bonus") stats.defense += species.passive.value;
      if (species.passive.type === "max_hp_bonus") stats.maxHp += species.passive.value;
    }
    return stats;
  }

  /** Recalcula maxHp após mudança de equipamento (vida atual é limitada). */
  protected refreshEquipmentStats(sessionId: string): void {
    const player = this.state.players.get(sessionId);
    const rt = this.runtime.get(sessionId);
    if (!player || !rt) return;
    player.maxHp = this.combatStats(rt, player.level).maxHp;
    if (player.hp > player.maxHp) player.hp = player.maxHp;
  }

  /** Envia o inventário completo ao dono (e só a ele). */
  protected sendInventoryUpdate(client: Client): void {
    const rt = this.runtime.get(client.sessionId);
    if (!rt) return;
    client.send(MessageType.INVENTORY_UPDATE, {
      capacity: BACKPACK_CAPACITY,
      items: rt.inventory.map((stack) => {
        const def = getItemDef(stack.itemId);
        return {
          rowId: stack.rowId,
          itemId: stack.itemId,
          name: def?.name ?? stack.itemId,
          category: def?.category ?? "material",
          qty: stack.qty,
          stackable: def?.stackable ?? true,
          equippedSlot: stack.equippedSlot,
          heal: def?.heal,
        };
      }),
    });
  }

  /** Persiste o inventário (personagens autenticados) com auditoria. */
  protected persistInventory(
    rt: PlayerRuntime,
    history: Array<{ itemId: string; qtyDelta: number; reason: string }> = [],
  ): void {
    if (!rt.characterId) return;
    saveInventory(rt.characterId, rt.inventory, history).catch((err) =>
      logger.error({ err }, "Falha ao persistir inventário"),
    );
  }

  /**
   * Coleta de item do chão: o servidor valida existência, DISTÂNCIA
   * e espaço na mochila (com empilhamento). Coleta parcial é
   * permitida quando só cabe parte da pilha.
   */
  protected handlePickup(client: Client, message: PickupMessage): void {
    const player = this.state.players.get(client.sessionId);
    const rt = this.runtime.get(client.sessionId);
    const itemId = typeof message?.groundItemId === "string" ? message.groundItemId : "";
    const ground = this.state.groundItems.get(itemId);
    if (!player || !rt || !ground) return;
    const dist = Math.hypot(ground.x - player.x, ground.y - player.y);
    if (dist > 56) {
      client.send(MessageType.SYSTEM, { text: "Você está longe demais para pegar o item." });
      return;
    }
    const def = getItemDef(ground.itemId);
    if (!def) return;
    const { stacks, added } = addToInventory(rt.inventory, def, ground.qty);
    if (added <= 0) {
      client.send(MessageType.SYSTEM, { text: "Sua mochila está cheia." });
      return;
    }
    rt.inventory = stacks;
    if (added >= ground.qty) this.state.groundItems.delete(itemId);
    else ground.qty -= added;
    this.persistInventory(rt, [{ itemId: def.id, qtyDelta: added, reason: "pickup" }]);
    this.sendInventoryUpdate(client);
    logger.debug({ jogador: player.name, item: def.id, qtd: added }, "Item coletado");
  }

  /** Equipar: valida categoria/slot no servidor e recalcula atributos. */
  protected handleEquip(client: Client, message: EquipMessage): void {
    const rt = this.runtime.get(client.sessionId);
    if (!rt || typeof message?.rowId !== "string") return;
    const next = equipStack(rt.inventory, message.rowId);
    if (!next) {
      client.send(MessageType.SYSTEM, { text: "Esse item não pode ser equipado." });
      return;
    }
    rt.inventory = next;
    this.refreshEquipmentStats(client.sessionId);
    this.persistInventory(rt);
    this.sendInventoryUpdate(client);
  }

  /** Desequipar um slot (falha se a mochila estiver cheia). */
  protected handleUnequip(client: Client, message: UnequipMessage): void {
    const rt = this.runtime.get(client.sessionId);
    if (!rt || typeof message?.slot !== "string") return;
    const next = unequipSlot(rt.inventory, message.slot as EquipSlot);
    if (!next) {
      client.send(MessageType.SYSTEM, { text: "Não foi possível desequipar." });
      return;
    }
    rt.inventory = next;
    this.refreshEquipmentStats(client.sessionId);
    this.persistInventory(rt);
    this.sendInventoryUpdate(client);
  }

  /** Usar item (poção): consome 1 e aplica o efeito no servidor. */
  protected handleUseItem(client: Client, message: UseItemMessage): void {
    const player = this.state.players.get(client.sessionId);
    const rt = this.runtime.get(client.sessionId);
    if (!player || !rt || typeof message?.rowId !== "string") return;
    const stack = rt.inventory.find((s) => s.rowId === message.rowId);
    if (!stack || stack.equippedSlot !== null) return;
    const def = getItemDef(stack.itemId);
    if (def?.category === "pet") {
      // Ovo misterioso: choca um pet (exige personagem persistido).
      if (!rt.characterId) {
        client.send(MessageType.SYSTEM, { text: "Pets precisam de uma conta para serem guardados." });
        return;
      }
      const afterEgg = removeFromStack(rt.inventory, message.rowId, 1);
      if (!afterEgg) return;
      rt.inventory = afterEgg;
      const species = pickHatchSpecies();
      void createPet(rt.characterId, species.id)
        .then((pet) => {
          rt.pets = [...rt.pets, pet];
          this.persistInventory(rt, [{ itemId: def.id, qtyDelta: -1, reason: "hatch" }]);
          this.sendInventoryUpdate(client);
          this.sendPetsUpdate(client);
          client.send(MessageType.SYSTEM, {
            text: `O ovo chocou: nasceu um ${species.name} (${species.rarity})!`,
          });
        })
        .catch((err) => logger.error({ err }, "Falha ao chocar ovo"));
      return;
    }
    if (!def?.heal) {
      client.send(MessageType.SYSTEM, { text: "Esse item não pode ser usado assim." });
      return;
    }
    const next = removeFromStack(rt.inventory, message.rowId, 1);
    if (!next) return;
    rt.inventory = next;
    player.hp = Math.min(player.maxHp, player.hp + def.heal);
    this.persistInventory(rt, [{ itemId: def.id, qtyDelta: -1, reason: "use" }]);
    this.sendInventoryUpdate(client);
  }

  // ------------------------------------------------------------------
  // Progressão e economia (Etapa 9) — pontos, loja, armazém, missões.
  // ------------------------------------------------------------------

  /** Verdadeiro se o jogador está perto (≤ 88 px) do NPC indicado. */
  protected nearNpc(client: Client, npcId: string): boolean {
    const player = this.state.players.get(client.sessionId);
    const npc = this.state.npcs.get(npcId);
    if (!player || !npc) return false;
    return Math.hypot(player.x - npc.x, player.y - npc.y) <= TALK_RANGE_PX;
  }

  /** Verdadeiro se há QUALQUER NPC perto (regra do armazém). */
  protected nearAnyNpc(client: Client): boolean {
    const player = this.state.players.get(client.sessionId);
    if (!player) return false;
    for (const npc of this.state.npcs.values()) {
      if (Math.hypot(player.x - npc.x, player.y - npc.y) <= TALK_RANGE_PX) return true;
    }
    return false;
  }

  /**
   * Distribuir ponto de evolução: o servidor confere o saldo de
   * pontos (ganhos ao subir de nível) e aplica no atributo-base.
   */
  protected handleAllocatePoint(client: Client, message: AllocatePointMessage): void {
    const player = this.state.players.get(client.sessionId);
    const rt = this.runtime.get(client.sessionId);
    if (!player || !rt) return;
    const attr = message?.attr;
    if (attr !== "attack" && attr !== "defense" && attr !== "maxHp") return;
    if (rt.attributePoints <= 0) {
      client.send(MessageType.SYSTEM, { text: "Você não tem pontos de evolução." });
      return;
    }
    rt.attributePoints -= 1;
    rt.baseAttributes = {
      ...rt.baseAttributes,
      [attr]: rt.baseAttributes[attr] + (attr === "maxHp" ? 5 : 1),
    };
    player.attributePoints = rt.attributePoints;
    this.refreshEquipmentStats(client.sessionId);
    this.persistProgress(client.sessionId);
    client.send(MessageType.SYSTEM, {
      text: `Ponto aplicado em ${attr === "attack" ? "ataque" : attr === "defense" ? "defesa" : "vida máxima"}.`,
    });
  }

  /**
   * Compra em loja de NPC: valida proximidade, catálogo da loja,
   * espaço e moedas; o `requestId` torna a operação IDEMPOTENTE
   * (repetir a requisição devolve o resultado sem aplicar de novo).
   */
  protected async handleShopBuy(client: Client, message: ShopBuyMessage): Promise<void> {
    const player = this.state.players.get(client.sessionId);
    const rt = this.runtime.get(client.sessionId);
    const requestId = typeof message?.requestId === "string" ? message.requestId : "";
    if (!player || !rt || !requestId) return;
    const reply = (ok: boolean, text: string): void => {
      client.send(MessageType.SHOP_RESULT, { requestId, ok, message: text });
    };
    if (rt.characterId) {
      const previous = await getProcessedPurchase(requestId);
      if (previous) {
        client.send(MessageType.SHOP_RESULT, previous);
        this.sendInventoryUpdate(client);
        return;
      }
    }
    const shop = typeof message?.npcId === "string" ? getShop(message.npcId) : undefined;
    const def = typeof message?.itemId === "string" ? getItemDef(message.itemId) : undefined;
    const qty = Math.max(1, Math.min(10, Math.floor(Number(message?.qty ?? 1)) || 1));
    if (!shop || !def || !shop.buy.includes(def.id)) {
      reply(false, "Item indisponível nesta loja.");
      return;
    }
    if (!this.nearNpc(client, message.npcId)) {
      reply(false, "Você está longe demais da loja.");
      return;
    }
    const sim = addToInventory(rt.inventory, def, qty);
    if (sim.added < qty) {
      reply(false, "Sua mochila está cheia.");
      return;
    }
    const total = def.price * qty;
    if (rt.characterId) {
      try {
        player.coins = await applyCoinDelta(rt.characterId, -total, "shop_buy", {
          itemId: def.id,
          qty,
          npcId: message.npcId,
        });
      } catch {
        reply(false, "Moedas insuficientes.");
        return;
      }
    } else {
      if (player.coins < total) {
        reply(false, "Moedas insuficientes.");
        return;
      }
      player.coins -= total;
    }
    rt.inventory = sim.stacks;
    this.persistInventory(rt, [{ itemId: def.id, qtyDelta: qty, reason: "buy" }]);
    const text = `Você comprou ${def.name} ×${qty} por ${total} moedas.`;
    if (rt.characterId) {
      await recordProcessedPurchase(requestId, rt.characterId, {
        requestId,
        ok: true,
        message: text,
      });
    }
    reply(true, text);
    this.sendInventoryUpdate(client);
  }

  /** Venda à loja: valida posse, proximidade e paga a razão da loja. */
  protected async handleShopSell(client: Client, message: ShopSellMessage): Promise<void> {
    const player = this.state.players.get(client.sessionId);
    const rt = this.runtime.get(client.sessionId);
    const requestId = typeof message?.requestId === "string" ? message.requestId : "";
    if (!player || !rt || !requestId) return;
    const reply = (ok: boolean, text: string): void => {
      client.send(MessageType.SHOP_RESULT, { requestId, ok, message: text });
    };
    if (rt.characterId) {
      const previous = await getProcessedPurchase(requestId);
      if (previous) {
        client.send(MessageType.SHOP_RESULT, previous);
        this.sendInventoryUpdate(client);
        return;
      }
    }
    const shop = typeof message?.npcId === "string" ? getShop(message.npcId) : undefined;
    if (!shop || !this.nearNpc(client, message.npcId)) {
      reply(false, "Você está longe demais da loja.");
      return;
    }
    const stack = rt.inventory.find((s) => s.rowId === message?.rowId);
    const def = stack ? getItemDef(stack.itemId) : undefined;
    const qty = Math.max(1, Math.min(stack?.qty ?? 0, Math.floor(Number(message?.qty ?? 1)) || 1));
    if (!stack || !def || stack.equippedSlot !== null || qty <= 0) {
      reply(false, "Item inválido para venda.");
      return;
    }
    const gain = Math.floor(def.price * shop.sellRatio) * qty;
    const next = removeFromStack(rt.inventory, stack.rowId, qty);
    if (!next) {
      reply(false, "Item inválido para venda.");
      return;
    }
    rt.inventory = next;
    if (rt.characterId) {
      try {
        player.coins = await applyCoinDelta(rt.characterId, gain, "shop_sell", {
          itemId: def.id,
          qty,
          npcId: message.npcId,
        });
      } catch (err) {
        logger.error({ err }, "Falha ao creditar venda");
      }
    } else {
      player.coins += gain;
    }
    this.persistInventory(rt, [{ itemId: def.id, qtyDelta: -qty, reason: "sell" }]);
    const text = `Você vendeu ${def.name} ×${qty} por ${gain} moedas.`;
    if (rt.characterId) {
      await recordProcessedPurchase(requestId, rt.characterId, {
        requestId,
        ok: true,
        message: text,
      });
    }
    reply(true, text);
    this.sendInventoryUpdate(client);
  }

  /** Conteúdo do armazém ao dono (privado). */
  protected sendStorageUpdate(client: Client): void {
    const rt = this.runtime.get(client.sessionId);
    if (!rt) return;
    client.send(MessageType.STORAGE_UPDATE, {
      capacity: STORAGE_CAPACITY,
      items: rt.storage.map((stack) => {
        const def = getItemDef(stack.itemId);
        return {
          rowId: stack.rowId,
          itemId: stack.itemId,
          name: def?.name ?? stack.itemId,
          category: def?.category ?? "material",
          qty: stack.qty,
          stackable: def?.stackable ?? true,
          equippedSlot: null,
          heal: def?.heal,
        };
      }),
    });
  }

  /** Persiste o armazém (autenticados). */
  protected persistStorage(rt: PlayerRuntime): void {
    if (!rt.characterId) return;
    saveStorage(rt.characterId, rt.storage).catch((err) =>
      logger.error({ err }, "Falha ao persistir armazém"),
    );
  }

  /**
   * Mover itens entre mochila e armazém (perto de qualquer NPC):
   * valida posse, quantidade e capacidade dos DOIS lados; a
   * movimentação é parcial se o destino encher.
   */
  protected handleStorageMove(
    client: Client,
    message: StorageMoveMessage,
    kind: "deposit" | "withdraw",
  ): void {
    const rt = this.runtime.get(client.sessionId);
    if (!rt || typeof message?.rowId !== "string") return;
    if (!this.nearAnyNpc(client)) {
      client.send(MessageType.SYSTEM, {
        text: "Procure um NPC para usar o armazém.",
      });
      return;
    }
    const qty = Math.max(1, Math.floor(Number(message?.qty ?? 1)) || 1);
    const from = kind === "deposit" ? rt.inventory : rt.storage;
    const to = kind === "deposit" ? rt.storage : rt.inventory;
    const stack = from.find((s) => s.rowId === message.rowId && s.equippedSlot === null);
    const def = stack ? getItemDef(stack.itemId) : undefined;
    if (!stack || !def) return;
    const capacity = kind === "deposit" ? STORAGE_CAPACITY : BACKPACK_CAPACITY;
    const sim = addToInventory(to, def, Math.min(qty, stack.qty), capacity);
    if (sim.added <= 0) {
      client.send(MessageType.SYSTEM, {
        text: kind === "deposit" ? "O armazém está cheio." : "Sua mochila está cheia.",
      });
      return;
    }
    const newFrom = removeFromStack(from, stack.rowId, sim.added);
    if (!newFrom) return;
    if (kind === "deposit") {
      rt.inventory = newFrom;
      rt.storage = sim.stacks;
    } else {
      rt.storage = newFrom;
      rt.inventory = sim.stacks;
    }
    this.persistInventory(rt);
    this.persistStorage(rt);
    this.sendInventoryUpdate(client);
    this.sendStorageUpdate(client);
  }

  /** Lista de missões (todas as definições + progresso) ao dono. */
  /** Convite de party: alvo precisa estar online e ter conta. */
  private handlePartyInvite(client: Client, message: PartyInviteMessage): void {
    const runtime = this.runtime.get(client.sessionId);
    const me = this.state.players.get(client.sessionId);
    if (!runtime?.accountId || !me) {
      this.sendSystem(client, "Entre com uma conta para usar party.");
      return;
    }
    const targetName =
      typeof message?.targetName === "string" ? message.targetName.trim() : "";
    const target = findByCharacterName(targetName);
    if (!target?.accountId) {
      this.sendSystem(client, `"${targetName}" não está online com uma conta.`);
      return;
    }
    const result = inviteToParty(
      runtime.accountId,
      me.name,
      target.accountId,
    );
    this.sendSystem(
      client,
      result.ok
        ? `Convite de party enviado para ${target.name}.`
        : result.reason === "already_in_party"
          ? `${target.name} já está numa party.`
          : "Não foi possível convidar.",
    );
  }

  protected sendQuestsUpdate(client: Client): void {
    const rt = this.runtime.get(client.sessionId);
    if (!rt) return;
    client.send(MessageType.QUESTS_UPDATE, {
      quests: allQuestDefs().map((def) => {
        const progress = rt.quests.get(def.id);
        return {
          questId: def.id,
          name: def.name,
          description: def.description,
          npcId: def.npcId,
          status: progress?.status ?? "available",
          progress: progress?.progress ?? 0,
          count: def.count,
        };
      }),
    });
  }

  /** Aceitar missão: NPC certo, perto, e missão ainda não concluída. */
  protected async handleQuestAccept(client: Client, message: QuestRefMessage): Promise<void> {
    const rt = this.runtime.get(client.sessionId);
    const def = typeof message?.questId === "string" ? getQuestDef(message.questId) : undefined;
    if (!rt || !def) return;
    if (!this.nearNpc(client, def.npcId)) {
      client.send(MessageType.SYSTEM, { text: "Você está longe demais do NPC da missão." });
      return;
    }
    const existing = rt.quests.get(def.id);
    if (existing?.status === "claimed") {
      client.send(MessageType.SYSTEM, { text: "Você já completou essa missão." });
      return;
    }
    if (existing) {
      client.send(MessageType.SYSTEM, { text: "Você já tem essa missão." });
      return;
    }
    const progress: QuestProgress = { questId: def.id, status: "active", progress: 0 };
    rt.quests.set(def.id, progress);
    if (rt.characterId) {
      await saveQuestProgress(rt.characterId, progress).catch((err) =>
        logger.error({ err }, "Falha ao salvar aceite de missão"),
      );
    }
    this.sendQuestsUpdate(client);
    client.send(MessageType.SYSTEM, { text: `Missão aceita: "${def.name}".` });
  }

  /**
   * Entregar missão pronta: recompensa UMA única vez (o status
   * 'claimed' é terminal e persistido). Se os itens da recompensa
   * não couberem na mochila, a entrega é recusada sem consumir.
   */
  protected async handleQuestTurnin(client: Client, message: QuestRefMessage): Promise<void> {
    const player = this.state.players.get(client.sessionId);
    const rt = this.runtime.get(client.sessionId);
    const def = typeof message?.questId === "string" ? getQuestDef(message.questId) : undefined;
    if (!player || !rt || !def) return;
    const progress = rt.quests.get(def.id);
    if (!progress || progress.status !== "completed") {
      client.send(MessageType.SYSTEM, { text: "Essa missão ainda não está pronta." });
      return;
    }
    if (!this.nearNpc(client, def.npcId)) {
      client.send(MessageType.SYSTEM, { text: "Você está longe demais do NPC da missão." });
      return;
    }
    // Espaço para os itens da recompensa (simulação antes de aplicar).
    let simInventory = rt.inventory;
    for (const reward of def.rewards.items) {
      const itemDef = getItemDef(reward.itemId);
      if (!itemDef) continue;
      const sim = addToInventory(simInventory, itemDef, reward.qty);
      if (sim.added < reward.qty) {
        client.send(MessageType.SYSTEM, {
          text: "Sua mochila está cheia para receber a recompensa.",
        });
        return;
      }
      simInventory = sim.stacks;
    }
    progress.status = "claimed";
    rt.inventory = simInventory;
    this.gainXp(client.sessionId, def.rewards.xp);
    if (rt.characterId) {
      try {
        player.coins = await applyCoinDelta(rt.characterId, def.rewards.coins, "quest_reward", {
          questId: def.id,
        });
      } catch (err) {
        logger.error({ err }, "Falha ao pagar recompensa de missão");
      }
      await saveQuestProgress(rt.characterId, progress).catch((err) =>
        logger.error({ err }, "Falha ao salvar entrega de missão"),
      );
      this.persistInventory(
        rt,
        def.rewards.items.map((r) => ({
          itemId: r.itemId,
          qtyDelta: r.qty,
          reason: "quest_reward",
        })),
      );
    } else {
      player.coins += def.rewards.coins;
    }
    this.persistProgress(client.sessionId);
    this.sendQuestsUpdate(client);
    this.sendInventoryUpdate(client);
    client.send(MessageType.SYSTEM, {
      text: `Missão entregue: "${def.name}" — recompensa recebida!`,
    });
  }

  // ------------------------------------------------------------------
  // Pets (Etapa 8) — instâncias únicas, follow e passivas no servidor.
  // ------------------------------------------------------------------

  /** Cria/atualiza a entidade sincronizada do pet ativo de um jogador. */
  protected spawnPetEntity(ownerSessionId: string, pet: PetInstance): void {
    const owner = this.state.players.get(ownerSessionId);
    const species = getPetSpecies(pet.speciesId);
    if (!owner || !species) return;
    const entity = new Pet();
    entity.id = pet.id;
    entity.ownerId = ownerSessionId;
    entity.name = species.name;
    entity.speciesId = species.id;
    entity.sprite = species.sprite;
    entity.level = pet.level;
    entity.x = owner.x - 20;
    entity.y = owner.y;
    entity.dir = "down";
    entity.moving = false;
    this.state.pets.set(pet.id, entity);
  }

  /** Remove a entidade do pet ativo de um jogador (se houver). */
  protected removePetEntity(ownerSessionId: string): void {
    for (const [petId, entity] of this.state.pets) {
      if (entity.ownerId === ownerSessionId) this.state.pets.delete(petId);
    }
  }

  /** Lista privada de pets ao dono. */
  protected sendPetsUpdate(client: Client): void {
    const rt = this.runtime.get(client.sessionId);
    if (!rt) return;
    client.send(MessageType.PETS_UPDATE, {
      pets: rt.pets.map((pet) => {
        const species = getPetSpecies(pet.speciesId);
        return {
          id: pet.id,
          speciesId: pet.speciesId,
          name: species?.name ?? pet.speciesId,
          sprite: species?.sprite ?? "",
          rarity: species?.rarity ?? "comum",
          level: pet.level,
          xp: pet.xp,
          active: pet.active,
        };
      }),
    });
  }

  /** Invocar um pet: valida posse, persiste o ativo e cria a entidade. */
  protected async handlePetSummon(client: Client, message: PetSummonMessage): Promise<void> {
    const rt = this.runtime.get(client.sessionId);
    if (!rt?.characterId || typeof message?.petId !== "string") return;
    const pet = rt.pets.find((p) => p.id === message.petId);
    if (!pet) {
      client.send(MessageType.SYSTEM, { text: "Esse pet não é seu." });
      return;
    }
    try {
      rt.pets = await setActivePet(rt.characterId, pet.id);
      this.removePetEntity(client.sessionId);
      const active = rt.pets.find((p) => p.active);
      if (active) this.spawnPetEntity(client.sessionId, active);
      this.refreshEquipmentStats(client.sessionId);
      this.sendPetsUpdate(client);
    } catch (err) {
      logger.error({ err }, "Falha ao invocar pet");
    }
  }

  /** Guardar o pet ativo. */
  protected async handlePetDismiss(client: Client): Promise<void> {
    const rt = this.runtime.get(client.sessionId);
    if (!rt?.characterId) return;
    try {
      rt.pets = await setActivePet(rt.characterId, null);
      this.removePetEntity(client.sessionId);
      this.refreshEquipmentStats(client.sessionId);
      this.sendPetsUpdate(client);
    } catch (err) {
      logger.error({ err }, "Falha ao guardar pet");
    }
  }

  /**
   * Follow do pet (servidor): segue o dono com colisão; se ficar
   * muito para trás (> 400 px), reaparece ao lado do dono.
   */
  protected simulatePets(dt: number): void {
    for (const entity of this.state.pets.values()) {
      const owner = this.state.players.get(entity.ownerId);
      if (!owner) continue;
      const dx = owner.x - entity.x;
      const dy = owner.y - entity.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 400) {
        entity.x = owner.x - 20;
        entity.y = owner.y;
        entity.moving = false;
        continue;
      }
      if (dist <= 36) {
        entity.moving = false;
        continue;
      }
      const rt = this.runtime.get(entity.ownerId);
      const pet = rt?.pets.find((p) => p.id === entity.id);
      const species = pet ? getPetSpecies(pet.speciesId) : undefined;
      const speed = species?.baseStats.speed ?? 150;
      const step = Math.min(dist - 28, speed * dt);
      const next = moveWithCollision(
        this.map,
        entity.x,
        entity.y,
        (dx / dist) * step,
        (dy / dist) * step,
        6,
      );
      const dir = directionFromVector(next.x - entity.x, next.y - entity.y);
      if (dir) entity.dir = dir;
      entity.moving = next.x !== entity.x || next.y !== entity.y;
      entity.x = next.x;
      entity.y = next.y;
    }
  }

  /**
   * IA dos monstros (servidor): patrulha ao redor do ponto de
   * nascimento, percebe jogadores no alcance de aggro, persegue,
   * ataca com cooldown e desiste (leash) se a luta sair da área.
   * Mortos renascem no ponto de nascimento após o respawn do catálogo.
   */
  protected simulateMonsters(dt: number): void {
    const now = Date.now();
    for (const [monsterId, mrt] of this.monsterRuntime) {
      const monster = this.state.monsters.get(monsterId);
      if (!monster) continue;

      if (!monster.alive) {
        if (now >= mrt.respawnAt) {
          monster.alive = true;
          monster.hp = mrt.def.maxHp;
          monster.x = mrt.home.x;
          monster.y = mrt.home.y;
          mrt.wanderTarget = null;
        }
        continue;
      }

      // Escolhe o jogador conectado mais próximo dentro do aggro.
      let target: Player | null = null;
      let targetSession: string | null = null;
      let targetDist = Number.POSITIVE_INFINITY;
      for (const [sessionId, player] of this.state.players) {
        if (!player.connected) continue;
        const d = Math.hypot(player.x - monster.x, player.y - monster.y);
        if (d < targetDist) {
          targetDist = d;
          target = player;
          targetSession = sessionId;
        }
      }
      const distHome = Math.hypot(monster.x - mrt.home.x, monster.y - mrt.home.y);
      const leash = mrt.def.aggroRange * 2.5 + mrt.radiusPx;
      const chasing =
        target !== null && targetDist <= mrt.def.aggroRange && distHome <= leash;
      mrt.targetSessionId = chasing ? targetSession : null;

      let moveTarget: { x: number; y: number } | null = null;
      if (chasing && target) {
        if (targetDist <= mrt.def.attackRange) {
          // Em alcance: ataca respeitando o cooldown do catálogo.
          if (now - mrt.lastAttackAt >= mrt.def.attackCooldownMs && targetSession) {
            mrt.lastAttackAt = now;
            this.damagePlayer(targetSession, mrt.def.attack);
          }
        } else {
          moveTarget = { x: target.x, y: target.y };
        }
      } else if (distHome > 10) {
        moveTarget = mrt.home; // volta para a área de patrulha
      } else {
        // Patrulha: escolhe pontos aleatórios dentro do raio.
        if (!mrt.wanderTarget || now >= mrt.wanderWaitUntil) {
          const angle = Math.random() * Math.PI * 2;
          const dist = Math.random() * mrt.radiusPx;
          const wx = mrt.home.x + Math.cos(angle) * dist;
          const wy = mrt.home.y + Math.sin(angle) * dist;
          if (isPixelWalkable(this.map, wx, wy)) mrt.wanderTarget = { x: wx, y: wy };
          mrt.wanderWaitUntil = now + 2500 + Math.random() * 2000;
        }
        moveTarget = mrt.wanderTarget;
      }

      if (moveTarget) {
        const dx = moveTarget.x - monster.x;
        const dy = moveTarget.y - monster.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 3) {
          const step = Math.min(dist, mrt.def.speed * dt);
          const next = moveWithCollision(
            this.map,
            monster.x,
            monster.y,
            (dx / dist) * step,
            (dy / dist) * step,
            PlayerConstants.COLLISION_HALF_WIDTH,
          );
          const dir = directionFromVector(next.x - monster.x, next.y - monster.y);
          if (dir) monster.dir = dir;
          monster.moving = next.x !== monster.x || next.y !== monster.y;
          monster.x = next.x;
          monster.y = next.y;
        } else {
          monster.moving = false;
        }
      } else {
        monster.moving = false;
      }
    }
  }

  onJoin(client: Client, options: JoinOptions = {}): void {
    const auth = (client as { auth?: AuthData }).auth;
    const character = auth?.character;
    const spawn = tileToPixelFeet(this.map, this.map.spawn.x, this.map.spawn.y);

    // Transferência de portal (Etapa 5): código de uso único emitido
    // pelo servidor. Válido apenas para o mapa desta sala; define o
    // ponto de nascimento (tem precedência sobre a posição salva).
    let transferPos: { x: number; y: number } | null = null;
    if (options.transferCode) {
      const transfer = consumePortalTransfer(options.transferCode);
      if (transfer && transfer.toMap === this.mapId) {
        transferPos = tileToPixelFeet(this.map, transfer.targetX, transfer.targetY);
      } else {
        logger.warn(
          { mapId: this.mapId },
          "Código de transferência inválido/expirado ignorado",
        );
      }
    }

    const player = new Player();
    player.id = client.sessionId;
    player.appearance = character?.appearance ?? "hero_male";
    if (transferPos) {
      player.name = character?.name ??
        sanitizeNickname(options.name) ??
        `player-${client.sessionId.slice(0, 6)}`;
      player.x = transferPos.x;
      player.y = transferPos.y;
      player.dir = "down";
      // Personagem autenticado: a nova posição (mapa novo) é salva já.
      if (character) {
        saveCharacterPosition(character.id, this.mapId, player.x, player.y, player.dir).catch(
          (err) => logger.error({ err }, "Falha ao salvar posição pós-portal"),
        );
      }
    } else if (character) {
      // Personagem persistido: nome, posição e direção vêm do banco.
      player.name = character.name;
      if (
        character.mapId === this.mapId &&
        isPixelWalkable(this.map, character.x, character.y)
      ) {
        player.x = character.x;
        player.y = character.y;
        player.dir = character.dir;
      } else {
        player.x = spawn.x;
        player.y = spawn.y;
        player.dir = "down";
      }
    } else {
      player.name =
        sanitizeNickname(options.name) ?? `player-${client.sessionId.slice(0, 6)}`;
      player.x = spawn.x;
      player.y = spawn.y;
      player.dir = "down";
    }
    player.moving = false;
    player.connected = true;
    player.mapId = this.mapId;
    // Combate (Etapa 6): vida cheia ao entrar; nível/XP/moedas e
    // atributos vêm do personagem (convidado usa os padrões).
    const baseAttributes = character?.attributes ?? { ...DEFAULT_ATTRIBUTES };
    const level = character?.level ?? 1;
    const stats = derivedStats(baseAttributes, level);
    player.level = level;
    player.xp = character?.xp ?? 0;
    {
      const cfg = loadProgressionConfig();
      player.xpProgress = xpProgressFraction(player.xp, cfg.xpBase, cfg.maxLevel);
    }
    player.coins = character?.coins ?? 0;
    player.maxHp = stats.maxHp;
    player.hp = stats.maxHp;
    this.state.players.set(client.sessionId, player);
    this.runtime.set(client.sessionId, {
      input: { x: 0, y: 0 },
      lastSeq: 0,
      characterId: character?.id,
      accountId: auth?.accountId,
      // Quem acabou de chegar por um portal não re-dispara portais já.
      portalCooldownUntil: Date.now() + (transferPos ? 3000 : 0),
      baseAttributes,
      lastAttackAt: 0,
      inventory: [],
      pets: [],
      attributePoints: character?.attributePoints ?? 0,
      storage: [],
      quests: new Map(),
    });
    player.attributePoints = character?.attributePoints ?? 0;
    // Inventário persistido (Etapa 7): carrega de forma assíncrona e
    // empurra a atualização ao cliente quando estiver pronto.
    if (character) {
      const rt = this.runtime.get(client.sessionId)!;
      loadInventory(character.id)
        .then((stacks) => {
          rt.inventory = stacks;
          this.refreshEquipmentStats(client.sessionId);
          this.sendInventoryUpdate(client);
        })
        .catch((err) => logger.error({ err }, "Falha ao carregar inventário"));
      loadStorage(character.id)
        .then((stacks) => {
          rt.storage = stacks;
          this.sendStorageUpdate(client);
        })
        .catch((err) => logger.error({ err }, "Falha ao carregar armazém"));
      loadQuestProgress(character.id)
        .then((quests) => {
          rt.quests = quests;
          this.sendQuestsUpdate(client);
        })
        .catch((err) => logger.error({ err }, "Falha ao carregar missões"));
      listPets(character.id)
        .then((pets) => {
          rt.pets = pets;
          const active = pets.find((pet) => pet.active);
          if (active) this.spawnPetEntity(client.sessionId, active);
          this.refreshEquipmentStats(client.sessionId);
          this.sendPetsUpdate(client);
        })
        .catch((err) => logger.error({ err }, "Falha ao carregar pets"));
    } else {
      this.sendInventoryUpdate(client);
    }

    // Social (Etapa 10): registra no chat global/privado do processo.
    registerChatClient({
      sessionId: client.sessionId,
      name: player.name,
      accountId: auth?.accountId,
      role: auth?.role,
      roomId: this.roomId,
      send: (payload) => client.send(MessageType.CHAT, payload),
      sendSystem: (text) => this.sendSystem(client, text),
      sendParty: (type, payload) => client.send(type, payload),
      kick: () => {
        try {
          client.leave();
        } catch {
          /* cliente já desconectado */
        }
      },
      lastSentAt: 0,
      windowStart: 0,
      windowCount: 0,
    });

    logger.info(
      {
        sessionId: client.sessionId,
        name: player.name,
        mapId: this.mapId,
        authenticated: Boolean(character),
        total: this.state.players.size,
      },
      "Jogador entrou na sala",
    );
  }

  /**
   * Saída: com consentimento, remove na hora. Sem consentimento (queda
   * de conexão), mantém a entidade e aguarda a reconexão na janela
   * configurada; se ela não vier, remove ao final da janela.
   */
  async onLeave(client: Client, consented?: boolean): Promise<void> {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;

    if (consented) {
      this.finalizeLeave(client);
      return;
    }

    player.connected = false;
    player.moving = false;
    const rt = this.runtime.get(client.sessionId);
    if (rt) rt.input = { x: 0, y: 0 };
    logger.info(
      { sessionId: client.sessionId, windowSeconds: config.reconnectWindowSeconds },
      "Jogador desconectou — aguardando reconexão",
    );
    try {
      await this.allowReconnection(client, config.reconnectWindowSeconds);
      player.connected = true;
      logger.info({ sessionId: client.sessionId }, "Jogador reconectou");
    } catch {
      this.finalizeLeave(client);
    }
  }

  /** Remoção definitiva da entidade (saída consentida ou janela expirada). */
  protected finalizeLeave(client: Client): void {
    unregisterChatClient(client.sessionId);
    {
      const rt = this.runtime.get(client.sessionId);
      if (rt?.accountId) leaveParty(rt.accountId);
    }
    const rt = this.runtime.get(client.sessionId);
    const player = this.state.players.get(client.sessionId);
    // Persiste a posição final do personagem autenticado (Etapa 4).
    if (rt?.characterId && player) {
      saveCharacterPosition(
        rt.characterId,
        this.mapId,
        player.x,
        player.y,
        player.dir,
      ).catch((err) =>
        logger.error({ err, characterId: rt.characterId }, "Falha ao salvar posição na saída"),
      );
    }
    this.removePetEntity(client.sessionId);
    this.state.players.delete(client.sessionId);
    this.runtime.delete(client.sessionId);
    logger.info({ sessionId: client.sessionId }, "Jogador saiu da sala (definitivo)");
  }

  onDispose(): void {
    releaseMap(this.mapId);
    logger.info({ room: this.roomName, mapId: this.mapId }, "Sala de mundo encerrada");
  }
}
