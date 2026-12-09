import { pool } from "../database/pool";
import { AppError, ErrorCode, validateCharacterName } from "@harcal/shared";
import { isAccountOnline } from "./ChatService";

/**
 * Serviço SOCIAL (Etapa 10) — amigos, clãs, bloqueios, denúncias e
 * perfil público. Tudo endereçado pelo NOME DO PERSONAGEM (é como os
 * jogadores se conhecem), resolvido para contas no servidor.
 * O perfil público NUNCA inclui e-mail ou dados da conta.
 */

/** Resolve um personagem ativo pelo nome -> conta dona. */
export async function findAccountByCharacterName(
  name: string,
): Promise<{ accountId: string; characterId: string; characterName: string } | null> {
  const { rows } = await pool.query<{
    account_id: string;
    id: string;
    name: string;
  }>(
    `SELECT account_id, id, name FROM characters
      WHERE name_lower = $1 AND deleted_at IS NULL
      ORDER BY created_at DESC LIMIT 1`,
    [name.trim().toLowerCase()],
  );
  const row = rows[0];
  return row
    ? { accountId: row.account_id, characterId: row.id, characterName: row.name }
    : null;
}

function orderedPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

async function isBlocked(a: string, b: string): Promise<boolean> {
  const { rows } = await pool.query(
    "SELECT 1 FROM blocks WHERE blocker_id = $1 AND blocked_id = $2",
    [a, b],
  );
  return rows.length > 0;
}

// ---------------------------------------------------------------------------
// Amigos
// ---------------------------------------------------------------------------

export async function requestFriend(
  accountId: string,
  targetName: string,
): Promise<void> {
  const target = await findAccountByCharacterName(targetName);
  if (!target) throw new AppError("Personagem não encontrado", ErrorCode.NOT_FOUND, 404);
  if (target.accountId === accountId) {
    throw new AppError("Você não pode adicionar a si mesmo", ErrorCode.VALIDATION_ERROR, 400);
  }
  if (await isBlocked(target.accountId, accountId)) {
    throw new AppError("Não foi possível enviar o pedido", ErrorCode.VALIDATION_ERROR, 400);
  }
  const [a, b] = orderedPair(accountId, target.accountId);
  const { rows } = await pool.query<{ status: string }>(
    "SELECT status FROM friendships WHERE account_a = $1 AND account_b = $2",
    [a, b],
  );
  if (rows[0]?.status === "accepted") {
    throw new AppError("Vocês já são amigos", ErrorCode.VALIDATION_ERROR, 400);
  }
  if (rows[0]?.status === "pending") {
    throw new AppError("Já existe um pedido pendente", ErrorCode.VALIDATION_ERROR, 400);
  }
  await pool.query(
    `INSERT INTO friendships (account_a, account_b, status, requested_by)
     VALUES ($1, $2, 'pending', $3)`,
    [a, b, accountId],
  );
}

export async function respondFriend(
  accountId: string,
  requesterName: string,
  accept: boolean,
): Promise<void> {
  const requester = await findAccountByCharacterName(requesterName);
  if (!requester) throw new AppError("Personagem não encontrado", ErrorCode.NOT_FOUND, 404);
  const [a, b] = orderedPair(accountId, requester.accountId);
  const { rows } = await pool.query<{ status: string; requested_by: string }>(
    "SELECT status, requested_by FROM friendships WHERE account_a = $1 AND account_b = $2",
    [a, b],
  );
  if (!rows[0] || rows[0].status !== "pending" || rows[0].requested_by === accountId) {
    throw new AppError("Nenhum pedido pendente dessa pessoa", ErrorCode.NOT_FOUND, 404);
  }
  if (accept) {
    await pool.query(
      "UPDATE friendships SET status = 'accepted' WHERE account_a = $1 AND account_b = $2",
      [a, b],
    );
  } else {
    await pool.query(
      "DELETE FROM friendships WHERE account_a = $1 AND account_b = $2",
      [a, b],
    );
  }
}

export interface FriendEntry {
  name: string;
  status: "pending" | "accepted";
  /** Direção do pedido pendente em relação a quem lista. */
  direction: "sent" | "received" | null;
  online: boolean;
}

export async function listFriends(accountId: string): Promise<FriendEntry[]> {
  const { rows } = await pool.query<{
    other_id: string;
    status: "pending" | "accepted";
    requested_by: string;
  }>(
    `SELECT CASE WHEN account_a = $1 THEN account_b ELSE account_a END AS other_id,
            status, requested_by
       FROM friendships WHERE account_a = $1 OR account_b = $1`,
    [accountId],
  );
  const friends: FriendEntry[] = [];
  for (const row of rows) {
    const { rows: charRows } = await pool.query<{ name: string }>(
      `SELECT name FROM characters WHERE account_id = $1 AND deleted_at IS NULL
        ORDER BY created_at DESC LIMIT 1`,
      [row.other_id],
    );
    friends.push({
      name: charRows[0]?.name ?? "(sem personagem)",
      status: row.status,
      direction:
        row.status === "pending"
          ? row.requested_by === accountId
            ? "sent"
            : "received"
          : null,
      online: isAccountOnline(row.other_id),
    });
  }
  return friends;
}

export async function removeFriend(accountId: string, targetName: string): Promise<void> {
  const target = await findAccountByCharacterName(targetName);
  if (!target) throw new AppError("Personagem não encontrado", ErrorCode.NOT_FOUND, 404);
  const [a, b] = orderedPair(accountId, target.accountId);
  await pool.query(
    "DELETE FROM friendships WHERE account_a = $1 AND account_b = $2",
    [a, b],
  );
}

// ---------------------------------------------------------------------------
// Bloqueios e denúncias
// ---------------------------------------------------------------------------

export async function blockAccount(accountId: string, targetName: string): Promise<void> {
  const target = await findAccountByCharacterName(targetName);
  if (!target) throw new AppError("Personagem não encontrado", ErrorCode.NOT_FOUND, 404);
  if (target.accountId === accountId) {
    throw new AppError("Você não pode bloquear a si mesmo", ErrorCode.VALIDATION_ERROR, 400);
  }
  await pool.query(
    `INSERT INTO blocks (blocker_id, blocked_id) VALUES ($1, $2)
     ON CONFLICT DO NOTHING`,
    [accountId, target.accountId],
  );
  // Bloquear também desfaz a amizade.
  const [a, b] = orderedPair(accountId, target.accountId);
  await pool.query(
    "DELETE FROM friendships WHERE account_a = $1 AND account_b = $2",
    [a, b],
  );
}

export async function unblockAccount(accountId: string, targetName: string): Promise<void> {
  const target = await findAccountByCharacterName(targetName);
  if (!target) throw new AppError("Personagem não encontrado", ErrorCode.NOT_FOUND, 404);
  await pool.query(
    "DELETE FROM blocks WHERE blocker_id = $1 AND blocked_id = $2",
    [accountId, target.accountId],
  );
}

export async function reportAccount(
  accountId: string,
  targetName: string,
  reason: string,
): Promise<void> {
  const target = await findAccountByCharacterName(targetName);
  if (!target) throw new AppError("Personagem não encontrado", ErrorCode.NOT_FOUND, 404);
  const clean = reason.trim().slice(0, 300);
  if (!clean) throw new AppError("Descreva o motivo da denúncia", ErrorCode.VALIDATION_ERROR, 400);
  await pool.query(
    "INSERT INTO reports (reporter_id, reported_id, reason) VALUES ($1, $2, $3)",
    [accountId, target.accountId, clean],
  );
}

// ---------------------------------------------------------------------------
// Perfil público (sem e-mail, sem dados de conta)
// ---------------------------------------------------------------------------

export async function getPublicProfile(name: string): Promise<{
  name: string;
  level: number;
  xp: number;
  appearance: string;
  clan: string | null;
  online: boolean;
} | null> {
  const target = await findAccountByCharacterName(name);
  if (!target) return null;
  const { rows } = await pool.query<{
    name: string;
    level: number;
    xp: number;
    appearance: string;
  }>(
    "SELECT name, level, xp, appearance FROM characters WHERE id = $1",
    [target.characterId],
  );
  const char = rows[0];
  if (!char) return null;
  const { rows: clanRows } = await pool.query<{ name: string }>(
    `SELECT c.name FROM clan_members m JOIN clans c ON c.id = m.clan_id
      WHERE m.account_id = $1`,
    [target.accountId],
  );
  return {
    name: char.name,
    level: char.level,
    xp: char.xp,
    appearance: char.appearance,
    clan: clanRows[0]?.name ?? null,
    online: isAccountOnline(target.accountId),
  };
}

// ---------------------------------------------------------------------------
// Clãs
// ---------------------------------------------------------------------------

export async function createClan(accountId: string, name: string): Promise<void> {
  const nameError = validateCharacterName(name);
  if (nameError) {
    throw new AppError(`Nome de clã inválido: ${nameError}`, ErrorCode.VALIDATION_ERROR, 400);
  }
  const existing = await getMyClan(accountId);
  if (existing) {
    throw new AppError("Você já está num clã", ErrorCode.VALIDATION_ERROR, 400);
  }
  const lower = name.trim().toLowerCase();
  const { rows } = await pool.query("SELECT 1 FROM clans WHERE name_lower = $1", [lower]);
  if (rows.length > 0) {
    throw new AppError("Já existe um clã com esse nome", ErrorCode.VALIDATION_ERROR, 409);
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows: clanRows } = await client.query<{ id: string }>(
      "INSERT INTO clans (name, name_lower, leader_account_id) VALUES ($1, $2, $3) RETURNING id",
      [name.trim(), lower, accountId],
    );
    await client.query(
      "INSERT INTO clan_members (clan_id, account_id, role) VALUES ($1, $2, 'leader')",
      [clanRows[0]!.id, accountId],
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function joinClan(accountId: string, clanName: string): Promise<void> {
  if (await getMyClan(accountId)) {
    throw new AppError("Você já está num clã", ErrorCode.VALIDATION_ERROR, 400);
  }
  const { rows } = await pool.query<{ id: string }>(
    "SELECT id FROM clans WHERE name_lower = $1",
    [clanName.trim().toLowerCase()],
  );
  if (!rows[0]) throw new AppError("Clã não encontrado", ErrorCode.NOT_FOUND, 404);
  await pool.query(
    "INSERT INTO clan_members (clan_id, account_id, role) VALUES ($1, $2, 'member')",
    [rows[0].id, accountId],
  );
}

export async function leaveClan(accountId: string): Promise<void> {
  const mine = await getMyClan(accountId);
  if (!mine) throw new AppError("Você não está num clã", ErrorCode.VALIDATION_ERROR, 400);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM clan_members WHERE account_id = $1", [accountId]);
    const { rows } = await client.query<{ account_id: string }>(
      `SELECT account_id FROM clan_members WHERE clan_id = $1 ORDER BY joined_at ASC`,
      [mine.id],
    );
    if (rows.length === 0) {
      // Último membro saiu: o clã se desfaz.
      await client.query("DELETE FROM clans WHERE id = $1", [mine.id]);
    } else if (mine.role === "leader") {
      // Liderança passa ao membro mais antigo.
      const next = rows[0]!.account_id;
      await client.query(
        "UPDATE clan_members SET role = 'leader' WHERE clan_id = $1 AND account_id = $2",
        [mine.id, next],
      );
      await client.query("UPDATE clans SET leader_account_id = $2 WHERE id = $1", [
        mine.id,
        next,
      ]);
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function getMyClan(
  accountId: string,
): Promise<{ id: string; name: string; role: string } | null> {
  const { rows } = await pool.query<{ id: string; name: string; role: string }>(
    `SELECT c.id, c.name, m.role FROM clan_members m
       JOIN clans c ON c.id = m.clan_id WHERE m.account_id = $1`,
    [accountId],
  );
  return rows[0] ?? null;
}

export async function listClans(): Promise<Array<{ name: string; members: number }>> {
  const { rows } = await pool.query<{ name: string; members: string }>(
    `SELECT c.name, COUNT(m.account_id)::text AS members
       FROM clans c LEFT JOIN clan_members m ON m.clan_id = c.id
      GROUP BY c.name ORDER BY c.name ASC`,
  );
  return rows.map((r) => ({ name: r.name, members: Number(r.members) }));
}
