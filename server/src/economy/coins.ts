import { pool } from "../database/pool";
import { AppError, ErrorCode } from "@harcal/shared";

/**
 * Livro-razão de moedas (Etapa 9). TODA movimentação de moedas de um
 * personagem passa por aqui: trava a linha do personagem, confere o
 * saldo (gasto nunca deixa saldo negativo), atualiza e grava a
 * transação com o saldo resultante. Nada muda moedas "por fora".
 */
export async function applyCoinDelta(
  characterId: string,
  delta: number,
  reason: string,
  metadata: Record<string, unknown> = {},
): Promise<number> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ coins: string }>(
      "SELECT coins FROM characters WHERE id = $1 AND deleted_at IS NULL FOR UPDATE",
      [characterId],
    );
    if (!rows[0]) {
      throw new AppError("Personagem não encontrado", ErrorCode.NOT_FOUND, 404);
    }
    const balance = Number(rows[0].coins) + delta;
    if (balance < 0) {
      throw new AppError("Moedas insuficientes", ErrorCode.VALIDATION_ERROR, 400);
    }
    await client.query("UPDATE characters SET coins = $2 WHERE id = $1", [
      characterId,
      balance,
    ]);
    await client.query(
      `INSERT INTO coin_transactions (character_id, delta, balance_after, reason, metadata)
       VALUES ($1, $2, $3, $4, $5)`,
      [characterId, delta, balance, reason, JSON.stringify(metadata)],
    );
    await client.query("COMMIT");
    return balance;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/** Saldo atual + últimas transações (extrato). */
export async function getCoinStatement(
  characterId: string,
  limit = 20,
): Promise<{
  balance: number;
  transactions: Array<{ delta: number; balanceAfter: number; reason: string; at: string }>;
}> {
  const { rows: charRows } = await pool.query<{ coins: string }>(
    "SELECT coins FROM characters WHERE id = $1",
    [characterId],
  );
  const { rows } = await pool.query<{
    delta: number;
    balance_after: number;
    reason: string;
    created_at: Date;
  }>(
    `SELECT delta, balance_after, reason, created_at FROM coin_transactions
      WHERE character_id = $1 ORDER BY id DESC LIMIT $2`,
    [characterId, limit],
  );
  return {
    balance: Number(charRows[0]?.coins ?? 0),
    transactions: rows.map((r) => ({
      delta: r.delta,
      balanceAfter: r.balance_after,
      reason: r.reason,
      at: r.created_at.toISOString(),
    })),
  };
}
