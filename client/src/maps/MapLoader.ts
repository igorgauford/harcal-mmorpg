import type { MapData } from "@harcal/shared";
import type { AssetManager } from "../engine/AssetManager";
import type { Renderer } from "../engine/Renderer";
import { logger } from "../logger";

/**
 * Sistema de CARREGAMENTO E DESENHO DE MAPAS do motor próprio.
 *
 * Estratégia para mapas grandes (docs/architecture/MOTOR-VISUAL.md):
 * - O cliente carrega SOMENTE o mapa atual (um JSON por mapa).
 * - O tileset do mapa é carregado pelo AssetManager a partir do
 *   MANIFEST do pacote (formato do Pacote 01); o chão é desenhado
 *   via Renderer.drawTile, apenas nos tiles visíveis da câmera.
 * - A camada de OBJETOS (árvores, pedras) entra na lista de desenho
 *   ordenada por Y (Y-sort), gerenciada por chunks no ChunkManager.
 */
export class MapView {
  readonly data: MapData;
  /** Nome lógico do tileset no AssetManager. */
  readonly tilesetName: string;
  private readonly renderer: Renderer;

  constructor(data: MapData, tilesetName: string, renderer: Renderer) {
    this.data = data;
    this.tilesetName = tilesetName;
    this.renderer = renderer;
  }

  get pixelWidth(): number {
    return this.data.width * this.data.tileSize;
  }
  get pixelHeight(): number {
    return this.data.height * this.data.tileSize;
  }

  /** Desenha o chão apenas nos tiles dentro do retângulo visível. */
  drawGround(view: { x: number; y: number; w: number; h: number }): void {
    const { tileSize } = this.data;
    const tx0 = Math.max(0, Math.floor(view.x / tileSize));
    const ty0 = Math.max(0, Math.floor(view.y / tileSize));
    const tx1 = Math.min(this.data.width - 1, Math.floor((view.x + view.w) / tileSize));
    const ty1 = Math.min(this.data.height - 1, Math.floor((view.y + view.h) / tileSize));
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const id = this.data.tiles[ty * this.data.width + tx] ?? 0;
        this.renderer.drawTile({
          tileset: this.tilesetName,
          tileId: id,
          x: tx * tileSize,
          y: ty * tileSize,
        });
      }
    }
  }
}

/**
 * Carrega um mapa (JSON + tileset do pacote) e devolve a vista pronta.
 * Mapas antigos sem o campo `tileset` usam a faixa horizontal legada
 * como tileset sintético (compatibilidade — regra 12).
 */
export async function loadMapView(
  assets: AssetManager,
  renderer: Renderer,
  mapId: string,
): Promise<MapView> {
  const data = await assets.loadJSON<MapData>(
    `map:${mapId}`,
    `assets/maps/${mapId}.json`,
  );
  let tilesetName: string;
  if (data.tileset) {
    await assets.loadTileset(data.tileset.name, data.tileset.manifest);
    tilesetName = data.tileset.name;
  } else {
    const image = await assets.loadImage(
      `tileset-img:${mapId}`,
      `assets/${data.tilesetImage}`,
    );
    tilesetName = `legacy:${mapId}`;
    assets.registerStripTileset(
      tilesetName,
      image,
      data.tileSize,
      Math.floor(image.width / data.tileSize),
    );
  }
  logger.info("Mapa carregado", {
    map: data.id,
    size: `${data.width}x${data.height}`,
    tileset: tilesetName,
  });
  return new MapView(data, tilesetName, renderer);
}
