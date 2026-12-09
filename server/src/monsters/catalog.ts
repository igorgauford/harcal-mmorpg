import { readFileSync } from "node:fs";
import path from "node:path";
import { logger } from "../logger";

/**
 * Catálogo de MONSTROS (Etapa 6) — configuração externa (regra 8):
 * `server/data/monsters.json`. Nenhum atributo de monstro fica
 * hardcoded: nível, vida, ataque, defesa, velocidade, alcance de
 * aggro, cooldown, XP, moedas, drops e tempo de respawn vêm do JSON.
 * Monstros novos = entradas novas no arquivo.
 */
export interface MonsterDropDef {
  itemId: string;
  /** Probabilidade 0..1 de o item cair. */
  chance: number;
  minQty: number;
  maxQty: number;
}

export interface MonsterDef {
  id: string;
  name: string;
  /** Id do asset no catálogo do cliente. */
  sprite: string;
  level: number;
  maxHp: number;
  attack: number;
  defense: number;
  /** Velocidade de movimento em px/s. */
  speed: number;
  /** Distância (px) em que o monstro percebe um jogador. */
  aggroRange: number;
  /** Distância (px) para conseguir atacar. */
  attackRange: number;
  attackCooldownMs: number;
  xpReward: number;
  /** Faixa de moedas [min, max] ao morrer. */
  coins: [number, number];
  respawnMs: number;
  drops: MonsterDropDef[];
}

const CATALOG_FILE = path.resolve(__dirname, "../../data/monsters.json");

let cache: Map<string, MonsterDef> | null = null;

/** Carrega (e cacheia) o catálogo de monstros do disco. */
export function loadMonsterCatalog(): Map<string, MonsterDef> {
  if (cache) return cache;
  const raw = JSON.parse(readFileSync(CATALOG_FILE, "utf8")) as {
    monsters: MonsterDef[];
  };
  cache = new Map();
  for (const def of raw.monsters) {
    if (!def.id || typeof def.maxHp !== "number") {
      throw new Error(`Entrada inválida no catálogo de monstros: ${JSON.stringify(def)}`);
    }
    cache.set(def.id, def);
  }
  logger.info({ monstros: [...cache.keys()] }, "Catálogo de monstros carregado");
  return cache;
}

/** Definição de um monstro pelo id (undefined se não existir). */
export function getMonsterDef(monsterId: string): MonsterDef | undefined {
  return loadMonsterCatalog().get(monsterId);
}
