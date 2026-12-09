import type { Direction } from "@harcal/shared";

/**
 * Sistema de ANIMAÇÃO do motor próprio — matemática pura de frames.
 *
 * Convenção dos spritesheets de personagem (32×32 por frame):
 * 3 colunas (parado, passo A, passo B) × 4 linhas, na ordem:
 * linha 0 = sul (down), 1 = oeste (left), 2 = leste (right), 3 = norte (up).
 * Frames numerados em row-major: down 0-2, left 3-5, right 6-8, up 9-11.
 *
 * Quem anda acumula `animTimeMs`; o frame é função do tempo — sem
 * estado escondido, testável sem navegador.
 */
export const DIRECTION_ROW: Record<Direction, number> = {
  down: 0,
  left: 1,
  right: 2,
  up: 3,
};

/** Duração de cada frame da caminhada (ms) — cadência de 8 fps. */
export const WALK_FRAME_MS = 125;

/**
 * Frame a desenhar para uma entidade.
 * Parada: frame 0 da linha da direção. Andando: ciclo 0→1→2→1... na
 * prática usamos o ciclo simples 0,1,2 repetido (folha de teste).
 */
export function frameIndexFor(
  dir: Direction,
  moving: boolean,
  animTimeMs: number,
): number {
  const row = DIRECTION_ROW[dir];
  if (!moving) return row * 3;
  const step = Math.floor(animTimeMs / WALK_FRAME_MS) % 3;
  return row * 3 + step;
}

/** Retângulo de origem (sx, sy) de um frame num spritesheet 3×4 de 32px. */
export function frameSource(frame: number): { sx: number; sy: number } {
  return { sx: (frame % 3) * 32, sy: Math.floor(frame / 3) * 32 };
}

/**
 * Frame a desenhar a partir da ANIMAÇÃO DO CATÁLOGO (folhas reais
 * 4×4 dos Pacotes 03/04): parada usa `idleFrame` (coluna 0 da linha);
 * andando, percorre o ciclo `frames` na cadência `frameMs`.
 * Sem animação no catálogo para a direção, cai na convenção legada
 * (`frameIndexFor`) — compatibilidade com assets antigos (regra 12).
 */
export function frameIndexForAnimation(
  anim: { frames: number[]; frameMs?: number; idleFrame?: number } | undefined,
  dir: Direction,
  moving: boolean,
  animTimeMs: number,
): number {
  if (!anim || anim.frames.length === 0) return frameIndexFor(dir, moving, animTimeMs);
  if (!moving) return anim.idleFrame ?? anim.frames[0]!;
  const step = Math.floor(animTimeMs / (anim.frameMs ?? WALK_FRAME_MS)) % anim.frames.length;
  return anim.frames[step]!;
}
