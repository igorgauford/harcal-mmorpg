/**
 * Sistema de CÂMERA do motor próprio — lógica pura (sem DOM).
 * Câmera top-down: acompanha o alvo com suavização exponencial,
 * limitada aos limites do mapa, coordenadas arredondadas ao desenhar
 * (sem tremida de sub-pixel).
 *
 * O zoom NÃO muda por gestos — só pelas Configurações (Etapa 11);
 * aqui ele é apenas um valor aplicado na transformação.
 */
export class Camera {
  x = 0;
  y = 0;
  zoom = 1;

  /**
   * Move a câmera em direção ao alvo (centro desejado = alvo no centro
   * da tela). `viewW/viewH` são o tamanho visível em pixels CSS.
   */
  follow(
    targetX: number,
    targetY: number,
    viewW: number,
    viewH: number,
    mapPixelW: number,
    mapPixelH: number,
    dtMs: number,
  ): void {
    const visibleW = viewW / this.zoom;
    const visibleH = viewH / this.zoom;
    const desiredX = targetX - visibleW / 2;
    const desiredY = targetY - visibleH / 2;
    // Suavização independente da taxa de quadros (~lerp 0.12 a 60fps).
    const f = 1 - Math.pow(1 - 0.12, dtMs / 16.667);
    this.x += (desiredX - this.x) * f;
    this.y += (desiredY - this.y) * f;
    this.clamp(visibleW, visibleH, mapPixelW, mapPixelH);
  }

  /** Centraliza instantaneamente no alvo (nascimento/troca de mapa). */
  snapTo(
    targetX: number,
    targetY: number,
    viewW: number,
    viewH: number,
    mapPixelW: number,
    mapPixelH: number,
  ): void {
    const visibleW = viewW / this.zoom;
    const visibleH = viewH / this.zoom;
    this.x = targetX - visibleW / 2;
    this.y = targetY - visibleH / 2;
    this.clamp(visibleW, visibleH, mapPixelW, mapPixelH);
  }

  private clamp(visibleW: number, visibleH: number, mapW: number, mapH: number): void {
    const maxX = Math.max(0, mapW - visibleW);
    const maxY = Math.max(0, mapH - visibleH);
    this.x = Math.min(Math.max(0, this.x), maxX);
    this.y = Math.min(Math.max(0, this.y), maxY);
    // Mapa menor que a tela: centraliza.
    if (mapW < visibleW) this.x = (mapW - visibleW) / 2;
    if (mapH < visibleH) this.y = (mapH - visibleH) / 2;
  }

  /** Retângulo visível do mundo (para culling de tiles), arredondado. */
  viewRect(viewW: number, viewH: number): { x: number; y: number; w: number; h: number } {
    return {
      x: Math.floor(this.x),
      y: Math.floor(this.y),
      w: Math.ceil(viewW / this.zoom),
      h: Math.ceil(viewH / this.zoom),
    };
  }
}
