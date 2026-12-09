import { readFileSync } from "node:fs";
import path from "node:path";
import { pool } from "../database/pool";
import { logger } from "../logger";

/**
 * Lojas de NPC (Etapa 9) — configuração externa (regra 8):
 * `server/data/shops.json`, uma loja por NPC: itens à venda (preço do
 * catálogo de itens) e a razão de recompra (fração do preço que o NPC
 * paga ao comprar do jogador).
 */
export interface ShopDef {
  name: string;
  /** Ids de itens (catálogo de itens) que a loja vende. */
  buy: string[];
  /** Fração do preço-base paga ao jogador na venda (0..1). */
  sellRatio: number;
}

const SHOPS_FILE = path.resolve(__dirname, "../../data/shops.json");

let cache: Map<string, ShopDef> | null = null;

/** Carrega (e cacheia) as lojas por npcId. */
export function loadShops(): Map<string, ShopDef> {
  if (cache) return cache;
  const raw = JSON.parse(readFileSync(SHOPS_FILE, "utf8")) as {
    shops: Record<string, ShopDef>;
  };
  cache = new Map(Object.entries(raw.shops));
  logger.info({ lojas: [...cache.keys()] }, "Lojas de NPC carregadas");
  return cache;
}

/** Loja de um NPC (undefined se o NPC não tem loja). */
export function getShop(npcId: string): ShopDef | undefined {
  return loadShops().get(npcId);
}

/**
 * Idempotência de compras/vendas: cada requisição do cliente traz um
 * `requestId` único. Se ele já foi processado, devolvemos o
 * resultado guardado SEM aplicar de novo (anti-duplicação).
 */
export async function getProcessedPurchase(
  requestId: string,
): Promise<Record<string, unknown> | null> {
  const { rows } = await pool.query<{ result: Record<string, unknown> }>(
    "SELECT result FROM shop_purchases WHERE request_id = $1",
    [requestId],
  );
  return rows[0]?.result ?? null;
}

/** Registra o resultado de uma compra/venda processada. */
export async function recordProcessedPurchase(
  requestId: string,
  characterId: string | null,
  result: Record<string, unknown>,
): Promise<void> {
  await pool.query(
    `INSERT INTO shop_purchases (request_id, character_id, result)
     VALUES ($1, $2, $3) ON CONFLICT (request_id) DO NOTHING`,
    [requestId, characterId, JSON.stringify(result)],
  );
}
