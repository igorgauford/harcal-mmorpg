-- Migration 004 — progressão e economia (Etapa 9).
--
-- attribute_points: pontos de evolução DISPONÍVEIS do personagem
-- (ganhos ao subir de nível, gastos pelo jogador com validação).
-- coin_transactions: livro-razão de TODA movimentação de moedas.
-- character_storage: armazém (depósito) do personagem, mesmo modelo
-- de pilhas do inventário.
-- character_quests: estado das missões por personagem (recompensa
-- uma única vez: o status 'claimed' é terminal e a PK impede
-- duplicidade).
-- shop_purchases: registro de idempotência das compras/vendas
-- (request_id do cliente é a PK: repetir a requisição devolve o
-- resultado guardado, sem aplicar duas vezes).

ALTER TABLE characters
  ADD COLUMN IF NOT EXISTS attribute_points integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS coin_transactions (
  id bigserial PRIMARY KEY,
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  delta integer NOT NULL,
  balance_after integer NOT NULL,
  reason text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_coin_tx_character
  ON coin_transactions (character_id, created_at DESC);

CREATE TABLE IF NOT EXISTS character_storage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  item_id text NOT NULL,
  qty integer NOT NULL CHECK (qty > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_storage_character
  ON character_storage (character_id);

CREATE TABLE IF NOT EXISTS character_quests (
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  quest_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('active', 'completed', 'claimed')),
  progress integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (character_id, quest_id)
);

CREATE TABLE IF NOT EXISTS shop_purchases (
  request_id text PRIMARY KEY,
  character_id uuid NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
