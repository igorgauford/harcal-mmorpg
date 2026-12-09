-- Migration 005 — social (Etapa 10).
--
-- friendships: par ORDENADO de contas (account_a < account_b) para
-- não duplicar a relação; status pending/accepted e quem pediu.
-- clans: nome único (name_lower); clan_members com papel.
-- blocks: bloqueios entre contas (chat privado respeita).
-- reports: denúncias registradas para a moderação (por ROLE).

CREATE TABLE IF NOT EXISTS friendships (
  account_a uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  account_b uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('pending', 'accepted')),
  requested_by uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_a, account_b),
  CHECK (account_a < account_b)
);

CREATE TABLE IF NOT EXISTS clans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  name_lower text NOT NULL UNIQUE,
  leader_account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS clan_members (
  clan_id uuid NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('leader', 'officer', 'member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (clan_id, account_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_clan_members_account
  ON clan_members (account_id);

CREATE TABLE IF NOT EXISTS blocks (
  blocker_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS reports (
  id bigserial PRIMARY KEY,
  reporter_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  reported_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reports_reported
  ON reports (reported_id, created_at DESC);
