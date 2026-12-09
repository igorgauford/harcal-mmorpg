-- Migration 002 — itens e inventário (Etapa 7).
--
-- character_inventory: uma linha por PILHA (stack) do personagem.
-- equipped_slot NULL = mochila; preenchido = item equipado naquele
-- slot ('weapon', 'armor', 'helmet', 'boots', 'cape', 'necklace',
-- 'ring'). No máximo um item equipado por slot (garantido pela
-- lógica do servidor e pelo índice único parcial abaixo).
--
-- item_history: auditoria de TODA movimentação de itens
-- (coleta, uso, compra, venda, descarte...), com o motivo.

CREATE TABLE IF NOT EXISTS character_inventory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  item_id text NOT NULL,
  qty integer NOT NULL CHECK (qty > 0),
  equipped_slot text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inventory_character
  ON character_inventory (character_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_equipped_slot
  ON character_inventory (character_id, equipped_slot)
  WHERE equipped_slot IS NOT NULL;

CREATE TABLE IF NOT EXISTS item_history (
  id bigserial PRIMARY KEY,
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  item_id text NOT NULL,
  qty_delta integer NOT NULL,
  reason text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_item_history_character
  ON item_history (character_id, created_at DESC);
