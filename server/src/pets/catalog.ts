import { readFileSync } from "node:fs";
import path from "node:path";
import { logger } from "../logger";

/**
 * Catálogo de ESPÉCIES de pets (Etapa 8) — configuração externa
 * (regra 8): `server/data/pets.json`. Espécies novas, evoluções e
 * passivas entram por configuração, sem tocar no motor.
 */
export type PetRarity = "comum" | "raro" | "epico" | "lendario";
export type PetPassiveType = "attack_bonus" | "defense_bonus" | "max_hp_bonus";

export interface PetSpeciesDef {
  id: string;
  name: string;
  /** Id do asset no catálogo do cliente. */
  sprite: string;
  rarity: PetRarity;
  baseStats: { attack: number; defense: number; speed: number };
  /** Passiva aplicada ao DONO enquanto o pet está ativo. */
  passive: { type: PetPassiveType; value: number };
  /** Evolução: ao atingir o nível, vira outra espécie do catálogo. */
  evolution?: { atLevel: number; toSpecies: string };
  /** Pode nascer de um ovo misterioso (sorteio de chocagem). */
  hatchable?: boolean;
}

const CATALOG_FILE = path.resolve(__dirname, "../../data/pets.json");

let cache: Map<string, PetSpeciesDef> | null = null;

/** Carrega (e cacheia) o catálogo de espécies. */
export function loadPetCatalog(): Map<string, PetSpeciesDef> {
  if (cache) return cache;
  const raw = JSON.parse(readFileSync(CATALOG_FILE, "utf8")) as {
    pets: PetSpeciesDef[];
  };
  cache = new Map();
  for (const def of raw.pets) {
    if (!def.id || !def.sprite || !def.passive) {
      throw new Error(`Entrada inválida no catálogo de pets: ${JSON.stringify(def)}`);
    }
    cache.set(def.id, def);
  }
  logger.info({ especies: cache.size }, "Catálogo de pets carregado");
  return cache;
}

/** Definição de uma espécie pelo id. */
export function getPetSpecies(speciesId: string): PetSpeciesDef | undefined {
  return loadPetCatalog().get(speciesId);
}

/** Espécies que podem nascer de um ovo (marcadas `hatchable` na config). */
export function hatchableSpecies(): PetSpeciesDef[] {
  return [...loadPetCatalog().values()].filter((s) => s.hatchable === true);
}
