import { readFileSync } from "node:fs";
import path from "node:path";
import { pool } from "../database/pool";
import { logger } from "../logger";

/**
 * Missões (Etapa 9) — configuração externa (regra 8):
 * `server/data/quests.json`. Estado por personagem persistido em
 * `character_quests`; a recompensa é entregue UMA única vez (o
 * status 'claimed' é terminal).
 */
export interface QuestDef {
  id: string;
  name: string;
  description: string;
  /** NPC que entrega e recebe a missão. */
  npcId: string;
  type: "kill";
  monsterId: string;
  count: number;
  rewards: {
    xp: number;
    coins: number;
    items: Array<{ itemId: string; qty: number }>;
  };
}

export type QuestStatus = "active" | "completed" | "claimed";

export interface QuestProgress {
  questId: string;
  status: QuestStatus;
  progress: number;
}

const QUESTS_FILE = path.resolve(__dirname, "../../data/quests.json");

let cache: Map<string, QuestDef> | null = null;

/** Carrega (e cacheia) as definições de missões. */
export function loadQuests(): Map<string, QuestDef> {
  if (cache) return cache;
  const raw = JSON.parse(readFileSync(QUESTS_FILE, "utf8")) as { quests: QuestDef[] };
  cache = new Map(raw.quests.map((q) => [q.id, q]));
  logger.info({ missoes: [...cache.keys()] }, "Missões carregadas");
  return cache;
}

export function getQuestDef(questId: string): QuestDef | undefined {
  return loadQuests().get(questId);
}

export function allQuestDefs(): QuestDef[] {
  return [...loadQuests().values()];
}

/** Estado persistido das missões de um personagem. */
export async function loadQuestProgress(
  characterId: string,
): Promise<Map<string, QuestProgress>> {
  const { rows } = await pool.query<{
    quest_id: string;
    status: QuestStatus;
    progress: number;
  }>(
    "SELECT quest_id, status, progress FROM character_quests WHERE character_id = $1",
    [characterId],
  );
  return new Map(
    rows.map((r) => [
      r.quest_id,
      { questId: r.quest_id, status: r.status, progress: r.progress },
    ]),
  );
}

/** Grava (upsert) o estado de uma missão do personagem. */
export async function saveQuestProgress(
  characterId: string,
  progress: QuestProgress,
): Promise<void> {
  await pool.query(
    `INSERT INTO character_quests (character_id, quest_id, status, progress, updated_at)
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (character_id, quest_id)
     DO UPDATE SET status = EXCLUDED.status, progress = EXCLUDED.progress, updated_at = now()`,
    [characterId, progress.questId, progress.status, progress.progress],
  );
}
