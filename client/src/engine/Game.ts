import { logger } from "../logger";

/**
 * Núcleo do motor próprio (Canvas 2D): canvas, contexto, redimensionamento
 * (devicePixelRatio) e o loop principal (requestAnimationFrame).
 *
 * A cena ativa implementa update(dtMs) e render(ctx, view), onde `view`
 * é o tamanho visível em pixels CSS. O Game cuida de:
 * - manter o canvas no tamanho da janela × devicePixelRatio;
 * - limitar o dt (anti-espiral após travas/alt-tab);
 * - desligar a suavização de imagem (pixel art nítida).
 */
export interface ViewSize {
  width: number;
  height: number;
}

export interface SceneLike {
  update(dtMs: number): void;
  render(ctx: CanvasRenderingContext2D, view: ViewSize): void;
}

export class Game {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  private scene: SceneLike | null = null;
  private rafId = 0;
  private lastTs = 0;
  private running = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D não suportado neste navegador");
    this.ctx = ctx;
    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  /** Tamanho visível em pixels CSS. */
  get view(): ViewSize {
    return { width: this.canvas.clientWidth, height: this.canvas.clientHeight };
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.imageSmoothingEnabled = false;
  }

  start(scene: SceneLike): void {
    this.scene = scene;
    if (this.running) return;
    this.running = true;
    this.lastTs = performance.now();
    const loop = (ts: number) => {
      if (!this.running) return;
      const dtMs = Math.min(ts - this.lastTs, 100);
      this.lastTs = ts;
      try {
        this.scene?.update(dtMs);
        const { ctx } = this;
        ctx.save();
        ctx.clearRect(0, 0, this.view.width, this.view.height);
        this.scene?.render(ctx, this.view);
        ctx.restore();
      } catch (err) {
        logger.error("Erro no loop do jogo", err);
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
    logger.info("Motor Canvas iniciado", { view: this.view });
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }
}
