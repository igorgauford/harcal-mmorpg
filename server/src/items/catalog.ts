import { readFileSync } from "node:fs";
import path from "node:path";
import { logger } from "../logger";

/**
 * Catálogo de ITENS (Etapa 7) — configuração externa (regra 8):
 * `server/data/items.json`. Categorias: weapon, armor, helmet,
 * shield, boots, cape, necklace, ring, brinco, pulseira, potion,
 * material, rare, pet. Itens novos = entradas novas no arquivo; o
 * motor não muda.
 *
 * Slots `brinco`/`pulseira` (expansão do Pacote 05): o sistema de
 * equipamentos é genérico sobre `ItemDef.slot` e a coluna
 * `equipped_slot` é texto livre (sem enum no banco), então os dois
 * slots novos funcionam sem migration e sem tocar na lógica de
 * equipar/desequipar — só entraram no tipo e no catálogo gerado.
 */
export type ItemCategory =
  | "weapon"
  | "armor"
  | "helmet"
  | "shield"
  | "boots"
  | "cape"
  | "necklace"
  | "ring"
  | "brinco"
  | "pulseira"
  | "potion"
  | "material"
  | "rare"
  | "pet";

export type EquipSlot =
  | "weapon"
  | "armor"
  | "helmet"
  | "shield"
  | "boots"
  | "cape"
  | "necklace"
  | "ring"
  | "brinco"
  | "pulseira";

export interface ItemBonuses {
  attack?: number;
  defense?: number;
  maxHp?: number;
}

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  stackable: boolean;
  maxStack: number;
  /** Slot de equipamento (apenas categorias equipáveis). */
  slot?: EquipSlot;
  bonuses?: ItemBonuses;
  /** Cura de poções utilizáveis. */
  heal?: number;
  /** Preço-base (loja da Etapa 9). */
  price: number;
  /** Id do ícone no catálogo do cliente (itens do Pacote 05). */
  icon?: string;
}

const CATALOG_FILE = path.resolve(__dirname, "../../data/items.json");

let cache: Map<string, ItemDef> | null = null;

/** Carrega (e cacheia) o catálogo de itens do disco. */
export function loadItemCatalog(): Map<string, ItemDef> {
  if (cache) return cache;
  const raw = JSON.parse(readFileSync(CATALOG_FILE, "utf8")) as { items: ItemDef[] };
  cache = new Map();
  for (const def of raw.items) {
    if (!def.id || !def.category || typeof def.maxStack !== "number") {
      throw new Error(`Entrada inválida no catálogo de itens: ${JSON.stringify(def)}`);
    }
    cache.set(def.id, def);
  }
  logger.info({ itens: cache.size }, "Catálogo de itens carregado");
  return cache;
}

/** Definição de um item pelo id (undefined se não existir). */
export function getItemDef(itemId: string): ItemDef | undefined {
  return loadItemCatalog().get(itemId);
}
