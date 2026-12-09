-- Migration 001 — contas, tokens de atualização e personagens (Etapa 4).
-- Aplicada pelo runner em server/src/database/migrate.ts.

CREATE TABLE IF NOT EXISTS accounts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role          text NOT NULL DEFAULT 'player',
  banned        boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_account
  ON refresh_tokens(account_id);

CREATE TABLE IF NOT EXISTS characters (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name        text NOT NULL,
  name_lower  text NOT NULL,
  appearance  text NOT NULL DEFAULT 'hero',
  level       integer NOT NULL DEFAULT 1,
  xp          integer NOT NULL DEFAULT 0,
  coins       bigint  NOT NULL DEFAULT 0,
  map_id      text NOT NULL DEFAULT 'praca',
  x           double precision NOT NULL DEFAULT 816,
  y           double precision NOT NULL DEFAULT 671,
  dir         text NOT NULL DEFAULT 'down',
  attributes  jsonb NOT NULL DEFAULT '{"attack":5,"defense":2,"maxHp":30}'::jsonb,
  deleted_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Nome único (case-insensitive) apenas entre personagens ATIVOS:
-- excluir um personagem libera o nome para reuso.
CREATE UNIQUE INDEX IF NOT EXISTS uq_characters_name_lower_active
  ON characters(name_lower) WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_characters_account
  ON characters(account_id) WHERE deleted_at IS NULL;
