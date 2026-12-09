/**
 * Regras PURAS de combate (Etapa 6) — sem efeitos colaterais, para
 * serem testáveis isoladamente. O servidor é quem chama estas
 * funções: o cliente nunca informa dano nem resultado.
 */

/** Alcance oficial do ataque corpo a corpo do jogador (px). */
export const PLAYER_ATTACK_RANGE_PX = 60;
/** Cooldown oficial entre ataques do jogador (ms). */
export const PLAYER_ATTACK_COOLDOWN_MS = 450;

/** Variação pseudoaleatória de dano: ±20% (determinística via rng injetado). */
export function rollDamage(
  attack: number,
  defense: number,
  rng: () => number = Math.random,
): number {
  const variance = 1 + (rng() * 0.4 - 0.2);
  return Math.max(1, Math.round(attack * variance) - defense);
}

/**
 * XP total acumulado necessário para ESTAR no nível dado (nível 1 = 0).
 * A base é configurável (server/data/progression.json — Etapa 9);
 * o padrão 100 mantém a curva original.
 */
export function totalXpForLevel(level: number, base = 100): number {
  // Soma base + 2*base + ... + (level-1)*base
  return (base * (level - 1) * level) / 2;
}

/** Nível correspondente a um XP total (teto configurável). */
export function levelForTotalXp(totalXp: number, base = 100, maxLevel = 100): number {
  let level = 1;
  while (level < maxLevel && totalXp >= totalXpForLevel(level + 1, base)) level++;
  return level;
}

/** Atributos derivados do nível sobre os atributos-base do personagem. */
export function derivedStats(
  base: { attack: number; defense: number; maxHp: number },
  level: number,
): { attack: number; defense: number; maxHp: number } {
  const bonus = level - 1;
  return {
    attack: base.attack + bonus,
    defense: base.defense + Math.floor(bonus / 2),
    maxHp: base.maxHp + bonus * 5,
  };
}

/** Inteiro aleatório inclusivo em [min, max]. */
export function rollInt(min: number, max: number, rng: () => number = Math.random): number {
  return min + Math.floor(rng() * (max - min + 1));
}
