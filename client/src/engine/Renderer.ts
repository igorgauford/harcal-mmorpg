import type { AssetManager } from "./AssetManager";
import { logger } from "../logger";

/**
 * RENDERER do motor próprio (Canvas 2D).
 * Desenha a partir do AssetManager: tiles pelo nome do tileset + id
 * (coordenadas resolvidas do JSON do pacote) e sprites pelo id do
 * catálogo. O Renderer NÃO conhece arquivos — só o catálogo.
 */
export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly assets: AssetManager;

  constructor(ctx: CanvasRenderingContext2D, assets: AssetManager) {
    this.ctx = ctx;
    this.assets = assets;
  }

  /**
   * Desenha um tile: resolve o tileset pelo nome e o retângulo pelo
   * tileId (via manifest + JSON de coordenadas do pacote).
   * (x, y) é o canto superior esquerdo no espaço do mundo.
   * Retorna false (e loga) se o tileset/tile não existir.
   */
  drawTile(args: {
    tileset: string;
    tileId: number;
    x: number;
    y: number;
  }): boolean {
    const tileset = this.assets.getTileset(args.tileset);
    if (!tileset) {
      logger.warn("drawTile: tileset não carregado", { tileset: args.tileset });
      return false;
    }
    const rect = tileset.getTileRect(args.tileId);
    if (!rect) {
      logger.warn("drawTile: tile inexistente no tileset", {
        tileset: args.tileset,
        tileId: args.tileId,
      });
      return false;
    }
    this.ctx.drawImage(
      tileset.image,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      args.x,
      args.y,
      rect.w,
      rect.h,
    );
    return true;
  }

  /**
   * Desenha um sprite do CATÁLOGO pelo id, no frame dado.
   * (x, y) é o canto superior esquerdo no espaço do mundo.
   */
  drawSprite(args: {
    asset: string;
    frame?: number;
    x: number;
    y: number;
  }): boolean {
    const loaded = this.assets.getAsset(args.asset);
    if (!loaded) {
      logger.warn("drawSprite: asset inexistente no catálogo", { asset: args.asset });
      return false;
    }
    const rect = loaded.frameRect(args.frame ?? 0);
    this.ctx.drawImage(
      loaded.image,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      args.x,
      args.y,
      rect.w,
      rect.h,
    );
    return true;
  }

  /**
   * Desenha um sprite do CATÁLOGO GIRANDO em torno de um ponto do
   * mundo: o centro de rotação da peça (`center`, em px da imagem
   * dela) é posicionado exatamente em (`cx`, `cy`) e a imagem é
   * rotacionada por `angleRad`. Usado pelas peças com
   * `CatalogEntry.rotatingPart` (ex.: pás do moinho).
   */
  drawSpriteRotated(args: {
    asset: string;
    frame?: number;
    cx: number;
    cy: number;
    center: { x: number; y: number };
    angleRad: number;
  }): boolean {
    const loaded = this.assets.getAsset(args.asset);
    if (!loaded) {
      logger.warn("drawSpriteRotated: asset inexistente no catálogo", { asset: args.asset });
      return false;
    }
    const rect = loaded.frameRect(args.frame ?? 0);
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(args.cx, args.cy);
    ctx.rotate(args.angleRad);
    ctx.drawImage(
      loaded.image,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      -args.center.x,
      -args.center.y,
      rect.w,
      rect.h,
    );
    ctx.restore();
    return true;
  }
}

/**
 * Ângulo (radianos, 0..2π) de uma rotação contínua no instante
 * `nowMs`, para uma volta completa a cada `periodMs`. Função pura —
 * o loop de render só amostra o relógio; quem decide a pose é aqui.
 */
export function rotationAngleAt(nowMs: number, periodMs: number): number {
  if (!Number.isFinite(nowMs) || !Number.isFinite(periodMs) || periodMs <= 0) return 0;
  const t = ((nowMs % periodMs) + periodMs) % periodMs;
  return (t / periodMs) * Math.PI * 2;
}
