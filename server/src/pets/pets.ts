import { getPetSpecies, hatchableSpecies, type PetSpeciesDef } from "./catalog";

/**
 * Regras PURAS de pets (Etapa 8): curva de XP, evolução e escolha de
 * espécie ao chocar um ovo. Sem efeitos colaterais — testável.
 */

/** XP total para ESTAR no nível de pet dado (nível 1 = 0). */
export function totalXpForPetLevel(level: number): number {
  // 50 + 100 + 150 + ... (progressão de 50 por nível)
  return (50 * (level - 1) * level) / 2;
}

/** Nível de um pet a partir do XP total (máx. 50). */
export function petLevelForXp(totalXp: number): number {
  let level = 1;
  while (level < 50 && totalXp >= totalXpForPetLevel(level + 1)) level++;
  return level;
}

/**
 * Resolve a espécie atual de um pet: aplica a evolução se o nível
 * alcançou o marco da espécie de origem (uma vez — a espécie
 * evoluída pode ter sua própria evolução, resolvida em cadeia).
 */
export function resolveSpecies(speciesId: string, level: number): string {
  let current = speciesId;
  for (let guard = 0; guard < 10; guard++) {
    const def = getPetSpecies(current);
    if (!def?.evolution || level < def.evolution.atLevel) break;
    current = def.evolution.toSpecies;
  }
  return current;
}

/** Escolhe a espécie de um ovo chocado (rng injetável para testes). */
export function pickHatchSpecies(rng: () => number = Math.random): PetSpeciesDef {
  const pool = hatchableSpecies();
  // Comuns têm peso 3; raros, peso 1.
  const weighted: PetSpeciesDef[] = [];
  for (const species of pool) {
    const weight = species.rarity === "comum" ? 3 : 1;
    for (let i = 0; i < weight; i++) weighted.push(species);
  }
  const idx = Math.min(weighted.length - 1, Math.floor(rng() * weighted.length));
  return weighted[idx]!;
}
