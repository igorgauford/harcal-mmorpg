import {
  TileConstants,
  chunkKeysAround,
  type MapData,
} from "@harcal/shared";

/** Um objeto do mapa pronto para entrar na lista de desenho (Y-sort). */
export interface ObjectDrawable {
  tileId: number;
  /** Posição em pixels (centro X, base Y). */
  x: number;
  y: number;
}

/**
 * Gerenciador de CHUNKS dos objetos do mapa (motor próprio).
 *
 * Os objetos (árvores, pedras — grade `objects`) participam da
 * ordenação de profundidade (Y-sort): a ordenação usa o Y da base,
 * então o personagem passa ATRÁS da copa quando está acima e NA
 * FRENTE quando está abaixo.
 *
 * Para mapas grandes, os objetos só são coletados nos chunks ao redor
 * do jogador (raio `TileConstants.CHUNK_RADIUS`); a matemática de
 * chunk é pura e fica no @harcal/shared (testável sem navegador).
 */
export class ChunkManager {
  private readonly map: MapData;
  private loadedKeys = new Set<string>();
  private objectsByChunk = new Map<string, ObjectDrawable[]>();

  constructor(map: MapData) {
    this.map = map;
  }

  /** Atualiza os chunks carregados em torno da posição (pixels) dada. */
  update(centerPx: number, centerPy: number): void {
    const tx = Math.floor(centerPx / this.map.tileSize);
    const ty = Math.floor(centerPy / this.map.tileSize);
    const needed = new Set(
      chunkKeysAround(tx, ty, TileConstants.CHUNK_SIZE, TileConstants.CHUNK_RADIUS),
    );
    if (
      needed.size === this.loadedKeys.size &&
      [...needed].every((k) => this.loadedKeys.has(k))
    ) {
      return;
    }
    this.loadedKeys = needed;
    this.objectsByChunk = new Map();
    for (const key of needed) {
      this.objectsByChunk.set(key, this.collectChunk(key));
    }
  }

  private collectChunk(key: string): ObjectDrawable[] {
    const [cx, cy] = key.split(",").map(Number) as [number, number];
    const size = TileConstants.CHUNK_SIZE;
    const out: ObjectDrawable[] = [];
    for (let ty = cy * size; ty < (cy + 1) * size; ty++) {
      for (let tx = cx * size; tx < (cx + 1) * size; tx++) {
        if (tx < 0 || ty < 0 || tx >= this.map.width || ty >= this.map.height) continue;
        const obj = this.map.objects[ty * this.map.width + tx] ?? -1;
        if (obj < 0) continue;
        out.push({
          tileId: obj,
          x: tx * this.map.tileSize + this.map.tileSize / 2,
          y: (ty + 1) * this.map.tileSize,
        });
      }
    }
    return out;
  }

  /** Todos os objetos dos chunks carregados (para a lista de Y-sort). */
  collectObjects(): ObjectDrawable[] {
    const out: ObjectDrawable[] = [];
    for (const list of this.objectsByChunk.values()) out.push(...list);
    return out;
  }

  /** Número de chunks carregados (diagnóstico/testes). */
  get loadedChunkCount(): number {
    return this.loadedKeys.size;
  }
}
