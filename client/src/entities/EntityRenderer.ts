import { frameIndexForAnimation } from "../animations/AnimationManager";
import type { LoadedAsset } from "../engine/AssetManager";
import type { Direction } from "@harcal/shared";

/**
 * Renderizador de ENTIDADES (motor próprio): desenha personagens,
 * monstros, pets e NPCs a partir dos spritesheets 32×32.
 * (x, y) é o ponto dos PÉS (centro inferior do sprite) — a mesma
 * convenção da colisão e da ordenação por Y.
 */
export interface CharacterDrawState {
  x: number;
  y: number;
  dir: Direction;
  moving: boolean;
  animTimeMs: number;
  name?: string;
  /** Cor do nome (ex.: dourado para o jogador local). */
  nameColor?: string;
}

/**
 * Desenha um personagem a partir de um asset do CATÁLOGO
 * (o frame é resolvido pelo retângulo do asset — nada de arquivo
 * solto fora do catálogo).
 */
export function drawCharacter(
  ctx: CanvasRenderingContext2D,
  asset: LoadedAsset,
  state: CharacterDrawState,
): void {
  const frame = frameIndexForAnimation(
    asset.entry.animations?.[state.dir],
    state.dir,
    state.moving,
    state.animTimeMs,
  );
  const rect = asset.frameRect(frame);
  ctx.drawImage(
    asset.image,
    rect.x,
    rect.y,
    rect.w,
    rect.h,
    state.x - rect.w / 2,
    state.y - rect.h,
    rect.w,
    rect.h,
  );
  if (state.name) drawName(ctx, state.name, state.x, state.y - 36, state.nameColor ?? "#ffffff");
}

/** Desenha um nome acima da cabeça, com contorno para legibilidade. */
export function drawName(
  ctx: CanvasRenderingContext2D,
  name: string,
  x: number,
  y: number,
  color = "#ffffff",
): void {
  ctx.font = "11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(0,0,0,0.85)";
  ctx.strokeText(name, x, y);
  ctx.fillStyle = color;
  ctx.fillText(name, x, y);
}

/** Um item da lista de desenho ordenada por Y (Y-sort). */
export interface Drawable {
  /** Y usado na ordenação (base/pés). */
  sortY: number;
  draw: (ctx: CanvasRenderingContext2D) => void;
}

/** Desenha a lista ordenada por sortY crescente (quem está "atrás" primeiro). */
export function drawSorted(
  ctx: CanvasRenderingContext2D,
  drawables: Drawable[],
): void {
  drawables.sort((a, b) => a.sortY - b.sortY);
  for (const d of drawables) d.draw(ctx);
}

/** Barra de vida sobre uma entidade (fundo escuro + parte verde/vermelha). */
export function drawHealthBar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  width: number,
  frac: number,
): void {
  const w = width;
  const h = 4;
  const x = cx - w / 2;
  ctx.fillStyle = "rgba(0,0,0,0.65)";
  ctx.fillRect(x - 1, topY - 1, w + 2, h + 2);
  ctx.fillStyle = frac > 0.35 ? "#57d957" : "#e5484d";
  ctx.fillRect(x, topY, Math.max(0, Math.min(1, frac)) * w, h);
}

/** Item caído no chão: saquinho brilhante (desenho procedural, sem sprite). */
export function drawGroundItem(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  timeMs: number,
): void {
  const bob = Math.sin(timeMs / 300) * 2;
  ctx.save();
  ctx.translate(x, y - 6 + bob);
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.ellipse(0, 7 - bob, 8, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#c98f3d";
  ctx.beginPath();
  ctx.arc(0, 0, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#e8b45a";
  ctx.beginPath();
  ctx.arc(-2, -2, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff3b0";
  ctx.fillRect(-1, -11, 2, 4);
  ctx.restore();
}
