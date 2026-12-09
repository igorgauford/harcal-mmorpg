-- Migration 003 — pets (Etapa 8).
--
-- character_pets: cada linha é uma INSTÂNCIA única de pet de um
-- personagem (espécie do catálogo, nível/XP próprios). No máximo um
-- pet ATIVO (invocado) por personagem — índice único parcial.

CREATE TABLE IF NOT EXISTS character_pets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  species_id text NOT NULL,
  level integer NOT NULL DEFAULT 1 CHECK (level >= 1),
  xp integer NOT NULL DEFAULT 0 CHECK (xp >= 0),
  active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pets_character
  ON character_pets (character_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pets_one_active
  ON character_pets (character_id)
  WHERE active;
