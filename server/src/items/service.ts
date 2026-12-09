import { pool } from "../database/pool";
import type { InvStack } from "./inventory";
import { logger } from "../logger";

/**
 * Persistência do inventário (Etapa 7) — PostgreSQL.
 *
 * A sala mantém o inventário em memória (fonte rápida) e persiste o
 * SNAPSHOT a cada mudança para personagens autenticados. Toda
 * movimentação gera linha em `item_history` (auditoria) com o motivo.
 */
interface InventoryRow {
  id: string;
  item_id: string;
  qty: number;
  equipped_slot: string | null;
}

/** Carrega o inventário persistido de um personagem. */
export async function loadInventory(characterId: string): Promise<InvStack[]> {
  const { rows } = await pool.query<InventoryRow>(
    `SELECT id, item_id, qty, equipped_slot FROM character_inventory
      WHERE character_id = $1 ORDER BY created_at ASC`,
    [characterId],
  );
  return rows.map((r) => ({
    rowId: r.id,
    itemId: r.item_id,
    qty: r.qty,
    equippedSlot: (r.equipped_slot as InvStack["equippedSlot"]) ?? null,
  }));
}

/**
 * Persiste o snapshot completo do inventário numa transação e grava
 * os eventos de auditoria informados.
 */
export async function saveInventory(
  characterId: string,
  stacks: InvStack[],
  history: Array<{ itemId: string; qtyDelta: number; reason: string }> = [],
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM character_inventory WHERE character_id = $1", [
      characterId,
    ]);
    for (const stack of stacks) {
      await client.query(
        `INSERT INTO character_inventory (id, character_id, item_id, qty, equipped_slot)
         VALUES ($1, $2, $3, $4, $5)`,
        [stack.rowId, characterId, stack.itemId, stack.qty, stack.equippedSlot],
      );
    }
    for (const event of history) {
      await client.query(
        `INSERT INTO item_history (character_id, item_id, qty_delta, reason)
         VALUES ($1, $2, $3, $4)`,
        [characterId, event.itemId, event.qtyDelta, event.reason],
      );
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    logger.error({ err, characterId }, "Falha ao persistir inventário");
    throw err;
  } finally {
    client.release();
  }
}
