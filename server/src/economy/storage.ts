import { pool } from "../database/pool";
import type { InvStack } from "../items/inventory";
import { logger } from "../logger";

/**
 * Armazém/depósito do personagem (Etapa 9): mesmo modelo de pilhas
 * do inventário, persistido em `character_storage` por snapshot.
 * Capacidade própria, separada da mochila.
 */
export const STORAGE_CAPACITY = 48;

interface StorageRow {
  id: string;
  item_id: string;
  qty: number;
}

/** Carrega o armazém persistido de um personagem. */
export async function loadStorage(characterId: string): Promise<InvStack[]> {
  const { rows } = await pool.query<StorageRow>(
    `SELECT id, item_id, qty FROM character_storage
      WHERE character_id = $1 ORDER BY created_at ASC`,
    [characterId],
  );
  return rows.map((r) => ({
    rowId: r.id,
    itemId: r.item_id,
    qty: r.qty,
    equippedSlot: null,
  }));
}

/** Persiste o snapshot do armazém (transação). */
export async function saveStorage(
  characterId: string,
  stacks: InvStack[],
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM character_storage WHERE character_id = $1", [
      characterId,
    ]);
    for (const stack of stacks) {
      await client.query(
        `INSERT INTO character_storage (id, character_id, item_id, qty)
         VALUES ($1, $2, $3, $4)`,
        [stack.rowId, characterId, stack.itemId, stack.qty],
      );
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    logger.error({ err, characterId }, "Falha ao persistir armazém");
    throw err;
  } finally {
    client.release();
  }
}
