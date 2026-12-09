import {
  AppError,
  ErrorCode,
  DEFAULT_ATTRIBUTES,
  isValidAppearance,
  validateCharacterName,
  validateEmail,
  validatePassword,
  type AccountPublic,
  type AuthTokens,
  type CharacterData,
} from "@harcal/shared";
import { pool } from "../database/pool";
import { config } from "../config";
import { logger } from "../logger";
import { hashPassword, verifyPassword } from "./password";
import {
  generateRefreshToken,
  hashRefreshToken,
  signAccessToken,
} from "./tokens";

/**
 * Serviço de CONTAS E PERSONAGENS (Etapa 4) — toda a lógica de negócio
 * e acesso ao PostgreSQL. As rotas HTTP e a sala do Colyseus chamam
 * ESTE serviço; nada acessa o banco por fora daqui (nesta etapa).
 * Toda operação confere a AUTORIA no servidor (regra 4).
 */

interface AccountRow {
  id: string;
  email: string;
  password_hash: string;
  role: string;
  banned: boolean;
  created_at: Date;
}

interface CharacterRow {
  id: string;
  account_id: string;
  name: string;
  appearance: string;
  level: number;
  xp: number;
  coins: string; // bigint vem como string do pg
  map_id: string;
  x: number;
  y: number;
  dir: string;
  attributes: CharacterData["attributes"];
  attribute_points: number;
  created_at: Date;
}

function toAccountPublic(row: AccountRow): AccountPublic {
  return {
    id: row.id,
    email: row.email,
    role: row.role as AccountPublic["role"],
    createdAt: row.created_at.toISOString(),
  };
}

function toCharacter(row: CharacterRow): CharacterData {
  return {
    id: row.id,
    accountId: row.account_id,
    name: row.name,
    appearance: row.appearance,
    level: row.level,
    xp: row.xp,
    coins: Number(row.coins),
    mapId: row.map_id,
    x: row.x,
    y: row.y,
    dir: row.dir,
    attributes: row.attributes,
    attributePoints: row.attribute_points ?? 0,
    createdAt: row.created_at.toISOString(),
  };
}

/**
 * Bootstrap de GM por configuração (env GM_EMAILS): se o e-mail da
 * conta está na lista de GMs, garante a role máxima do sistema
 * ("admin" — a mesma que libera os comandos de moderação da Etapa 10).
 *
 * - Idempotente: conta já "admin" não gera UPDATE nem log novo.
 * - Aplicado no CADASTRO e no LOGIN (registerAccount/loginAccount):
 *   cobre tanto a conta nova do dono quanto uma conta criada antes
 *   de o e-mail entrar na configuração.
 * - Cada promoção é registrada no log estruturado (auditoria).
 * - Nenhum e-mail é hardcoded: a lista vem só da variável de ambiente.
 */
async function ensureGmRole(row: AccountRow): Promise<AccountRow> {
  if (row.role === "admin" || !config.gmEmails.has(row.email)) return row;
  const { rows } = await pool.query<AccountRow>(
    "UPDATE accounts SET role = 'admin' WHERE id = $1 RETURNING *",
    [row.id],
  );
  const updated = rows[0] ?? { ...row, role: "admin" };
  logger.info(
    {
      accountId: updated.id,
      email: updated.email,
      roleAnterior: row.role,
      roleNova: "admin",
      origem: "GM_EMAILS",
    },
    "Conta promovida a admin (bootstrap GM_EMAILS)",
  );
  return updated;
}

async function issueTokens(row: AccountRow): Promise<AuthTokens> {
  const refreshToken = generateRefreshToken();
  const expires = new Date(
    Date.now() + config.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
  );
  await pool.query(
    "INSERT INTO refresh_tokens (account_id, token_hash, expires_at) VALUES ($1, $2, $3)",
    [row.id, hashRefreshToken(refreshToken), expires],
  );
  return {
    accessToken: signAccessToken(row.id, row.role),
    refreshToken,
    account: toAccountPublic(row),
  };
}

// ---------------------------------------------------------------------------
// Contas
// ---------------------------------------------------------------------------

export async function registerAccount(
  emailRaw: unknown,
  passwordRaw: unknown,
): Promise<AuthTokens> {
  const emailError = validateEmail(emailRaw);
  if (emailError) throw new AppError(emailError, ErrorCode.VALIDATION_ERROR, 400);
  const passwordError = validatePassword(passwordRaw);
  if (passwordError) {
    throw new AppError(passwordError, ErrorCode.VALIDATION_ERROR, 400);
  }
  const email = (emailRaw as string).trim().toLowerCase();
  const existing = await pool.query("SELECT 1 FROM accounts WHERE email = $1", [email]);
  if (existing.rows.length > 0) {
    throw new AppError("Já existe uma conta com este e-mail", ErrorCode.VALIDATION_ERROR, 409);
  }
  const passwordHash = await hashPassword(passwordRaw as string);
  const { rows } = await pool.query<AccountRow>(
    "INSERT INTO accounts (email, password_hash) VALUES ($1, $2) RETURNING *",
    [email, passwordHash],
  );
  // E-mail GM já nasce admin (bootstrap GM_EMAILS).
  return issueTokens(await ensureGmRole(rows[0]!));
}

export async function loginAccount(
  emailRaw: unknown,
  passwordRaw: unknown,
): Promise<AuthTokens> {
  const email = typeof emailRaw === "string" ? emailRaw.trim().toLowerCase() : "";
  const password = typeof passwordRaw === "string" ? passwordRaw : "";
  const { rows } = await pool.query<AccountRow>(
    "SELECT * FROM accounts WHERE email = $1",
    [email],
  );
  const account = rows[0];
  // Mesma resposta para e-mail inexistente e senha errada (não vaza cadastro).
  if (!account || !(await verifyPassword(password, account.password_hash))) {
    throw new AppError("E-mail ou senha incorretos", ErrorCode.UNAUTHORIZED, 401);
  }
  if (account.banned) {
    throw new AppError("Conta banida", ErrorCode.UNAUTHORIZED, 403);
  }
  // Conta comum cujo e-mail entrou em GM_EMAILS é promovida no login.
  return issueTokens(await ensureGmRole(account));
}

/** Recuperação de sessão: troca um refresh válido por tokens novos (rotação). */
export async function refreshSession(refreshTokenRaw: unknown): Promise<AuthTokens> {
  if (typeof refreshTokenRaw !== "string" || refreshTokenRaw.length < 10) {
    throw new AppError("Sessão inválida", ErrorCode.UNAUTHORIZED, 401);
  }
  const tokenHash = hashRefreshToken(refreshTokenRaw);
  const { rows } = await pool.query<{ account_id: string }>(
    `SELECT account_id FROM refresh_tokens
      WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()`,
    [tokenHash],
  );
  const found = rows[0];
  if (!found) throw new AppError("Sessão expirada ou revogada", ErrorCode.UNAUTHORIZED, 401);
  // Rotação: o refresh usado é revogado e um novo é emitido.
  await pool.query("UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1", [tokenHash]);
  const accountRes = await pool.query<AccountRow>(
    "SELECT * FROM accounts WHERE id = $1",
    [found.account_id],
  );
  const account = accountRes.rows[0];
  if (!account || account.banned) {
    throw new AppError("Conta indisponível", ErrorCode.UNAUTHORIZED, 401);
  }
  return issueTokens(account);
}

/** Logout: revoga o refresh token apresentado. */
export async function logoutAccount(refreshTokenRaw: unknown): Promise<void> {
  if (typeof refreshTokenRaw !== "string") return;
  await pool.query(
    "UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL",
    [hashRefreshToken(refreshTokenRaw)],
  );
}

export async function getAccountPublic(accountId: string): Promise<AccountPublic> {
  const { rows } = await pool.query<AccountRow>(
    "SELECT * FROM accounts WHERE id = $1",
    [accountId],
  );
  const account = rows[0];
  if (!account) throw new AppError("Conta não encontrada", ErrorCode.NOT_FOUND, 404);
  return toAccountPublic(account);
}

// ---------------------------------------------------------------------------
// Personagens
// ---------------------------------------------------------------------------

export async function listCharacters(accountId: string): Promise<CharacterData[]> {
  const { rows } = await pool.query<CharacterRow>(
    `SELECT * FROM characters WHERE account_id = $1 AND deleted_at IS NULL
      ORDER BY created_at ASC`,
    [accountId],
  );
  return rows.map(toCharacter);
}

export async function createCharacter(
  accountId: string,
  nameRaw: unknown,
  appearanceRaw: unknown,
): Promise<CharacterData> {
  const nameError = validateCharacterName(nameRaw);
  if (nameError) throw new AppError(nameError, ErrorCode.VALIDATION_ERROR, 400);
  const appearance =
    typeof appearanceRaw === "string" && isValidAppearance(appearanceRaw)
      ? appearanceRaw
      : null;
  if (!appearance) {
    throw new AppError("Aparência inválida", ErrorCode.VALIDATION_ERROR, 400);
  }
  const name = nameRaw as string;
  try {
    const { rows } = await pool.query<CharacterRow>(
      `INSERT INTO characters (account_id, name, name_lower, appearance, attributes)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [accountId, name, name.toLowerCase(), appearance, JSON.stringify(DEFAULT_ATTRIBUTES)],
    );
    return toCharacter(rows[0]!);
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      throw new AppError("Já existe um personagem com este nome", ErrorCode.VALIDATION_ERROR, 409);
    }
    throw err;
  }
}

/** Busca um personagem ATIVO de uma conta (autoria conferida). */
export async function getCharacter(
  accountId: string,
  characterId: string,
): Promise<CharacterData> {
  const { rows } = await pool.query<CharacterRow>(
    `SELECT * FROM characters WHERE id = $1 AND account_id = $2 AND deleted_at IS NULL`,
    [characterId, accountId],
  );
  const character = rows[0];
  if (!character) {
    throw new AppError("Personagem não encontrado", ErrorCode.NOT_FOUND, 404);
  }
  return toCharacter(character);
}

/** Busca um personagem ativo pelo id (uso interno do servidor, ex.: sala). */
export async function getCharacterById(characterId: string): Promise<CharacterData | null> {
  const { rows } = await pool.query<CharacterRow>(
    `SELECT * FROM characters WHERE id = $1 AND deleted_at IS NULL`,
    [characterId],
  );
  return rows[0] ? toCharacter(rows[0]) : null;
}

/**
 * Exclusão com CONFIRMAÇÃO: o chamador precisa informar o nome exato
 * do personagem. É exclusão lógica (deleted_at) — libera o nome.
 */
export async function deleteCharacter(
  accountId: string,
  characterId: string,
  confirmNameRaw: unknown,
): Promise<void> {
  const character = await getCharacter(accountId, characterId);
  if (confirmNameRaw !== character.name) {
    throw new AppError(
      "Confirmação inválida: informe o nome exato do personagem para excluir",
      ErrorCode.VALIDATION_ERROR,
      400,
    );
  }
  await pool.query(
    "UPDATE characters SET deleted_at = now() WHERE id = $1 AND account_id = $2",
    [characterId, accountId],
  );
}

/** Salva a posição/direção/mapa de um personagem (saída do mundo/autosave). */
export async function saveCharacterPosition(
  characterId: string,
  mapId: string,
  x: number,
  y: number,
  dir: string,
): Promise<void> {
  await pool.query(
    "UPDATE characters SET map_id = $2, x = $3, y = $4, dir = $5 WHERE id = $1 AND deleted_at IS NULL",
    [characterId, mapId, Math.round(x * 100) / 100, Math.round(y * 100) / 100, dir],
  );
}

/** Salva progresso (nível/xp/moedas/atributos) — usado pelas próximas etapas. */
export async function saveCharacterProgress(
  characterId: string,
  progress: {
    level: number;
    xp: number;
    coins: number;
    attributes: CharacterData["attributes"];
    attributePoints?: number;
  },
): Promise<void> {
  await pool.query(
    `UPDATE characters
        SET level = $2, xp = $3, coins = $4, attributes = $5, attribute_points = $6
      WHERE id = $1 AND deleted_at IS NULL`,
    [
      characterId,
      progress.level,
      progress.xp,
      progress.coins,
      JSON.stringify(progress.attributes),
      progress.attributePoints ?? 0,
    ],
  );
}
