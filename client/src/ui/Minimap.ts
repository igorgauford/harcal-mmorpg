import type { MapData } from "@harcal/shared";

/**
 * Minimapa (Etapa 11): projeção proporcional do mapa completo.
 * As funções de cor/layout/projeção são puras e testáveis; a classe
 * DOM apenas desenha o resultado num canvas pequeno.
 */
export type MinimapMarkerKind = "local" | "player" | "npc" | "monster" | "pet";

export interface MinimapMarker {
  x: number;
  y: number;
  kind: MinimapMarkerKind;
}

export interface MinimapLayout {
  cell: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
}

interface MinimapContext {
  fillStyle: string | CanvasGradient | CanvasPattern;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  arc(x: number, y: number, radius: number, start: number, end: number): void;
  fill(): void;
}

const GROUND_COLORS: Record<number, string> = {
  0: "#3f9e4d", // grama
  1: "#b8a88a", // caminho
  2: "#3d78c2", // água
  3: "#e3d091", // areia
  4: "#8d9299", // pedra
  5: "#6b4f35", // parede
  6: "#2e7d32", // árvore
  7: "#757575", // rocha
  8: "#a855f7", // portal
};

const OBJECT_COLORS: Record<number, string> = {
  5: "#54382a",
  6: "#1b5e20",
  7: "#616161",
  8: "#c084fc",
};

const MARKER_COLORS: Record<MinimapMarkerKind, string> = {
  local: "#ffeb3b",
  player: "#ffffff",
  npc: "#ff9800",
  monster: "#ef5350",
  pet: "#64b5f6",
};

/** Cor de um tile do minimapa; objetos têm prioridade visual sobre o chão. */
export function minimapTileColor(tileId: number, objectId = -1): string {
  if (objectId >= 0 && OBJECT_COLORS[objectId]) return OBJECT_COLORS[objectId]!;
  return GROUND_COLORS[tileId] ?? "#263238";
}

/** Calcula a área proporcional ocupada pelo mapa dentro do canvas. */
export function minimapLayout(
  map: Pick<MapData, "width" | "height">,
  canvasWidth: number,
  canvasHeight: number,
): MinimapLayout {
  const cell = Math.max(
    0.1,
    Math.min(canvasWidth / Math.max(1, map.width), canvasHeight / Math.max(1, map.height)),
  );
  const width = map.width * cell;
  const height = map.height * cell;
  return {
    cell,
    width,
    height,
    offsetX: (canvasWidth - width) / 2,
    offsetY: (canvasHeight - height) / 2,
  };
}

/** Converte uma posição em pixels do mundo para coordenadas do minimapa. */
export function worldToMinimap(
  map: Pick<MapData, "width" | "height" | "tileSize">,
  x: number,
  y: number,
  canvasWidth: number,
  canvasHeight: number,
): { x: number; y: number } {
  const layout = minimapLayout(map, canvasWidth, canvasHeight);
  return {
    x: layout.offsetX + (x / Math.max(1, map.tileSize)) * layout.cell,
    y: layout.offsetY + (y / Math.max(1, map.tileSize)) * layout.cell,
  };
}

/** Desenha mapa, objetos e marcadores num contexto 2D estrutural. */
export function drawMinimap(
  ctx: MinimapContext,
  map: MapData,
  markers: readonly MinimapMarker[],
  canvasWidth: number,
  canvasHeight: number,
): void {
  const layout = minimapLayout(map, canvasWidth, canvasHeight);
  ctx.fillStyle = "#10151f";
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  for (let ty = 0; ty < map.height; ty += 1) {
    for (let tx = 0; tx < map.width; tx += 1) {
      const index = ty * map.width + tx;
      ctx.fillStyle = minimapTileColor(map.tiles[index] ?? 0, map.objects[index] ?? -1);
      ctx.fillRect(
        layout.offsetX + tx * layout.cell,
        layout.offsetY + ty * layout.cell,
        Math.ceil(layout.cell),
        Math.ceil(layout.cell),
      );
    }
  }

  for (const marker of markers) {
    const point = worldToMinimap(map, marker.x, marker.y, canvasWidth, canvasHeight);
    ctx.fillStyle = MARKER_COLORS[marker.kind];
    ctx.beginPath();
    ctx.arc(point.x, point.y, marker.kind === "local" ? 3.5 : 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Componente DOM do minimapa. */
export class MinimapPanel {
  readonly canvas: HTMLCanvasElement;

  constructor(parent: HTMLElement) {
    this.canvas = document.createElement("canvas");
    this.canvas.id = "minimap";
    this.canvas.width = 168;
    this.canvas.height = 168;
    this.canvas.setAttribute("aria-label", "Minimapa");
    parent.appendChild(this.canvas);
  }

  setVisible(visible: boolean): void {
    this.canvas.style.display = visible ? "block" : "none";
  }

  update(map: MapData, markers: readonly MinimapMarker[]): void {
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    drawMinimap(ctx, map, markers, this.canvas.width, this.canvas.height);
  }
}
