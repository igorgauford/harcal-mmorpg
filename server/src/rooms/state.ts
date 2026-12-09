import { Schema, MapSchema, type } from "@colyseus/schema";

/**
 * Estado sincronizado da sala de mundo.
 * Espelha os contratos do pacote @harcal/shared (PlayerState etc.).
 * O Colyseus calcula o delta e envia só o que mudou aos clientes.
 */
export class Player extends Schema {
  @type("string")
  id = "";

  @type("string")
  name = "";

  /** Aparência persistida do personagem (Etapa 11). */
  @type("string")
  appearance = "hero_male";

  /** Posição em pixels (ponto dos pés). A verdade é do servidor. */
  @type("number")
  x = 0;

  @type("number")
  y = 0;

  /** Direção atual: down | left | right | up. */
  @type("string")
  dir = "down";

  @type("boolean")
  moving = false;

  /** Falso enquanto o jogador está na janela de reconexão. */
  @type("boolean")
  connected = true;

  @type("string")
  mapId = "";

  /** Combate (Etapa 6). */
  @type("number")
  hp = 0;

  @type("number")
  maxHp = 0;

  @type("number")
  level = 1;

  @type("number")
  xp = 0;

  /** Progresso de XP dentro do nível atual, 0..1 (HUD — Etapa 11). */
  @type("number")
  xpProgress = 0;

  @type("number")
  coins = 0;

  /** Pontos de evolução disponíveis (Etapa 9). */
  @type("number")
  attributePoints = 0;
}

/** Monstro sincronizado (Etapa 6): a IA roda no servidor. */
export class Monster extends Schema {
  @type("string")
  id = "";

  @type("string")
  monsterId = "";

  @type("string")
  name = "";

  @type("string")
  sprite = "";

  @type("number")
  x = 0;

  @type("number")
  y = 0;

  @type("string")
  dir = "down";

  @type("boolean")
  moving = false;

  @type("number")
  hp = 0;

  @type("number")
  maxHp = 0;

  @type("boolean")
  alive = true;
}

/** Item caído no chão (drop de monstro — coleta na Etapa 7). */
export class GroundItem extends Schema {
  @type("string")
  id = "";

  @type("string")
  itemId = "";

  @type("number")
  qty = 1;

  @type("number")
  x = 0;

  @type("number")
  y = 0;
}

/** NPC sincronizado (Etapa 5): simulado pelo servidor (rotas no mapa). */
export class Npc extends Schema {
  @type("string")
  id = "";

  @type("string")
  name = "";

  /** Id do asset no catálogo do cliente (ex.: "npc_merchant"). */
  @type("string")
  sprite = "";

  @type("number")
  x = 0;

  @type("number")
  y = 0;

  @type("string")
  dir = "down";

  @type("boolean")
  moving = false;
}

/** Pet ativo sincronizado (Etapa 8): segue o dono, simulado no servidor. */
export class Pet extends Schema {
  @type("string")
  id = "";

  /** sessionId do dono. */
  @type("string")
  ownerId = "";

  @type("string")
  name = "";

  @type("string")
  speciesId = "";

  @type("string")
  sprite = "";

  @type("number")
  level = 1;

  @type("number")
  x = 0;

  @type("number")
  y = 0;

  @type("string")
  dir = "down";

  @type("boolean")
  moving = false;
}

export class WorldState extends Schema {
  @type({ map: Player })
  players = new MapSchema<Player>();

  @type({ map: Npc })
  npcs = new MapSchema<Npc>();

  @type({ map: Monster })
  monsters = new MapSchema<Monster>();

  @type({ map: GroundItem })
  groundItems = new MapSchema<GroundItem>();

  @type({ map: Pet })
  pets = new MapSchema<Pet>();
}
