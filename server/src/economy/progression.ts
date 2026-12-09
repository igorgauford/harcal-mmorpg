import { readFileSync } from "node:fs";
import path from "node:path";
import { logger } from "../logger";

/**
 * Configuração de PROGRESSÃO (Etapa 9) — externa (regra 8):
 * `server/data/progression.json`. A curva de XP usa a base daqui:
 * o XP total para o nível L é base·(L−1)·L/2.
 */
export interface ProgressionConfig {
  /** Base da curva de XP dos personagens. */
  xpBase: number;
  /** Base da curva de XP dos pets. */
  petXpBase: number;
  /** Pontos de atributo ganhos por nível. */
  attributePointsPerLevel: number;
  maxLevel: number;
}

const CONFIG_FILE = path.resolve(__dirname, "../../data/progression.json");

let cache: ProgressionConfig | null = null;

/** Carrega (e cacheia) a configuração de progressão. */
export function loadProgressionConfig(): ProgressionConfig {
  if (cache) return cache;
  cache = JSON.parse(readFileSync(CONFIG_FILE, "utf8")) as ProgressionConfig;
  logger.info({ ...cache }, "Configuração de progressão carregada");
  return cache;
}

/** XP total acumulado necessário para ESTAR no nível (curva configurável). */
export function totalXpForLevel(level: number, base: number): number {
  return (base * (level - 1) * level) / 2;
}

/** Fração (0..1) do caminho entre o nível atual e o próximo. */
export function xpProgressFraction(totalXp: number, base: number, maxLevel: number): number {
  const level = levelForTotalXp(totalXp, base, maxLevel);
  if (level >= maxLevel) return 1;
  const current = totalXpForLevel(level, base);
  const next = totalXpForLevel(level + 1, base);
  if (next <= current) return 0;
  return Math.min(1, Math.max(0, (totalXp - current) / (next - current)));
}

/** Nível correspondente a um XP total, respeitando o teto da config. */
export function levelForTotalXp(totalXp: number, base: number, maxLevel: number): number {
  let level = 1;
  while (level < maxLevel && totalXp >= totalXpForLevel(level + 1, base)) level++;
  return level;
}
