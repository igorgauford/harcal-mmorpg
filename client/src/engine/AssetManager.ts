import { logger } from "../logger";

/**
 * ASSET MANAGER — carregador oficial de assets do motor próprio.
 *
 * REGRA DO CATÁLOGO (do usuário): nenhum sprite aleatório — TODO
 * asset entra por um CATÁLOGO com id, dimensão, categoria, animação e
 * arquivo de configuração. O motor carrega qualquer asset pelo
 * catálogo: um "Boss 50" ou "Pet 100" futuros entram SÓ por
 * configuração, sem mudar código. O manifest/catálogo é o contrato.
 *
 * Dois formatos de pacote são consumidos:
 * 1. **Tilesets (Pacote 01 — terrenos):** pasta com `manifest.json`
 *    (tiles: [{id, name, solid}]), a spritesheet (PNG) e o JSON de
 *    coordenadas (`nome -> {x, y, w, h}`). Carregado por
 *    `loadTileset(nome, caminhoDoManifest)`, com cache por nome.
 * 2. **Catálogo genérico (demais pacotes):** um JSON com `entries`
 *    (ver `CatalogEntry`), carregado por `loadCatalog(caminho)`;
 *    cada asset é resolvido por `getAsset(id)`.
 *
 * Erros de arquivo são logados e propagados (nada some em silêncio).
 * As dependências de ambiente (fetch/Image) são injetáveis para
 * testes em Node.
 */

// ---------------------------------------------------------------------------
// Tilesets (formato do Pacote 01)
// ---------------------------------------------------------------------------

export interface TileRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TilesetTileDef {
  id: number;
  name: string;
  solid?: boolean;
}

export interface TilesetManifest {
  name: string;
  version?: number;
  tileSize: number;
  /** Arquivo da spritesheet, relativo à pasta do manifest. */
  sheet: string;
  /** Arquivo do JSON de coordenadas, relativo à pasta do manifest. */
  coords: string;
  tiles: TilesetTileDef[];
}

export interface Tileset {
  name: string;
  tileSize: number;
  image: HTMLImageElement;
  manifest: TilesetManifest;
  /** tileId -> retângulo na spritesheet (resolvido via nome no coords). */
  getTileRect(tileId: number): TileRect | undefined;
  getTileDef(tileId: number): TilesetTileDef | undefined;
}

// ---------------------------------------------------------------------------
// Catálogo genérico (personagens, monstros, pets, construções, itens...)
// ---------------------------------------------------------------------------

export interface CatalogAnimation {
  /** Linha da spritesheet (para folhas 3×4 de personagens). */
  row?: number;
  /** Índices dos frames da animação (ciclo de movimento). */
  frames: number[];
  /** Duração de cada frame (ms). */
  frameMs?: number;
  /**
   * Frame global exibido quando a entidade está PARADA nesta direção.
   * Folhas reais 4×4 (Pacotes 03/04) têm o idle fora do ciclo de
   * caminhada (coluna 0); nas folhas legadas o idle é `frames[0]`.
   */
  idleFrame?: number;
}

export interface CatalogEntry {
  /** Id único do asset (ex.: "hero_male", "dragao_anciao", "pet_gato"). */
  id: string;
  name: string;
  /** Categoria: "character" | "npc" | "monster" | "pet" | "building" | "item" | ... */
  category: string;
  /** Spritesheet do asset, relativa à pasta do catálogo. */
  sheet: string;
  /** Retângulo fixo (asset estático de frame único). */
  rect?: TileRect;
  /** Dimensões do frame (spritesheets animadas). */
  frameWidth?: number;
  frameHeight?: number;
  animations?: Record<string, CatalogAnimation>;
  /** Tiles sólidos e afins (quando aplicável). */
  solid?: boolean;
  /** Ponto de apoio do sprite em px (decoração/construções dos pacotes). */
  anchor?: { x: number; y: number };
  /** Pegada em TILES (decoração/construções dos pacotes). */
  footprint?: { w: number; h: number };
  /** Grupo de animação em loop de assets estáticos (ex.: tocha acesa). */
  animGroup?: string;
  /** Quantidade de frames do grupo de animação (`<grupo>_1..N`). */
  animFrames?: number;
  /**
   * Peça animada por ROTAÇÃO contínua acoplada a este asset (ex.: as
   * pás do moinho, Pacote 05): `asset` é o id da peça no catálogo,
   * `mount` é o ponto da imagem DESTE asset onde o centro da peça se
   * encaixa, `center` é o centro de rotação na imagem da peça e
   * `periodMs` é o tempo de uma volta completa.
   */
  rotatingPart?: {
    asset: string;
    mount: { x: number; y: number };
    center: { x: number; y: number };
    periodMs: number;
  };
  /** Id da construção dona, quando esta entrada é uma peça rotativa. */
  partOf?: string;
  /** Centro de rotação da peça, em px da própria imagem. */
  rotationCenter?: { x: number; y: number };
}

export interface CatalogFile {
  name: string;
  version: number;
  entries: CatalogEntry[];
}

/** Asset resolvido e pronto para desenho. */
export interface LoadedAsset {
  entry: CatalogEntry;
  image: HTMLImageElement;
  /** Retângulo de um frame: pelo índice global de frame da folha. */
  frameRect(frame: number): TileRect;
}

export interface AssetManagerDeps {
  fetchJson?: (url: string) => Promise<unknown>;
  loadImage?: (url: string) => Promise<HTMLImageElement>;
}

async function defaultFetchJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} ao carregar ${url}`);
  return res.json() as Promise<unknown>;
}

async function defaultLoadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

export class AssetManager {
  private readonly fetchJson: (url: string) => Promise<unknown>;
  private readonly loadImageFn: (url: string) => Promise<HTMLImageElement>;
  private readonly images = new Map<string, HTMLImageElement>();
  private readonly jsons = new Map<string, unknown>();
  private readonly tilesets = new Map<string, Tileset>();
  private readonly catalogAssets = new Map<string, LoadedAsset>();
  private readonly loadedCatalogs = new Set<string>();

  constructor(deps: AssetManagerDeps = {}) {
    this.fetchJson = deps.fetchJson ?? defaultFetchJson;
    this.loadImageFn = deps.loadImage ?? defaultLoadImage;
  }

  // -------------------------------------------------------------- imagens/JSON
  async loadImage(key: string, url: string): Promise<HTMLImageElement> {
    const cached = this.images.get(key);
    if (cached) return cached;
    const img = await this.loadImageFn(url);
    this.images.set(key, img);
    logger.debug("Imagem carregada", { key, url });
    return img;
  }

  async loadJSON<T>(key: string, url: string): Promise<T> {
    const cached = this.jsons.get(key);
    if (cached !== undefined) return cached as T;
    const data = (await this.fetchJson(url)) as T;
    this.jsons.set(key, data);
    return data;
  }

  image(key: string): HTMLImageElement {
    const img = this.images.get(key);
    if (!img) throw new Error(`Imagem não carregada: ${key}`);
    return img;
  }

  json<T>(key: string): T {
    const data = this.jsons.get(key);
    if (data === undefined) throw new Error(`JSON não carregado: ${key}`);
    return data as T;
  }

  // ---------------------------------------------------------------- tilesets
  /**
   * Carrega um TILESET pelo manifest do pacote (formato Pacote 01).
   * `caminho` é a URL do manifest.json. Cache por `nome`: carregar o
   * mesmo nome duas vezes NÃO baixa nada de novo.
   */
  async loadTileset(nome: string, caminho: string): Promise<Tileset> {
    const cached = this.tilesets.get(nome);
    if (cached) {
      logger.debug("Tileset já estava em cache", { nome });
      return cached;
    }
    try {
      const manifest = (await this.fetchJson(caminho)) as TilesetManifest;
      if (
        !manifest ||
        typeof manifest.sheet !== "string" ||
        typeof manifest.coords !== "string" ||
        !Array.isArray(manifest.tiles)
      ) {
        throw new Error(`Manifest de tileset inválido: ${caminho}`);
      }
      const base = caminho.slice(0, caminho.lastIndexOf("/") + 1);
      const [image, coords] = await Promise.all([
        this.loadImageFn(base + manifest.sheet),
        this.fetchJson(base + manifest.coords) as Promise<Record<string, TileRect>>,
      ]);
      const rectById = new Map<number, TileRect>();
      const defById = new Map<number, TilesetTileDef>();
      for (const tile of manifest.tiles) {
        const rect = coords[tile.name];
        if (!rect) {
          throw new Error(
            `Tileset '${nome}': tile '${tile.name}' (id ${tile.id}) sem coordenadas no JSON`,
          );
        }
        rectById.set(tile.id, rect);
        defById.set(tile.id, tile);
      }
      const tileset: Tileset = {
        name: nome,
        tileSize: manifest.tileSize,
        image,
        manifest,
        getTileRect: (id) => rectById.get(id),
        getTileDef: (id) => defById.get(id),
      };
      this.tilesets.set(nome, tileset);
      logger.info("Tileset carregado", {
        nome,
        tiles: manifest.tiles.length,
        caminho,
      });
      return tileset;
    } catch (err) {
      logger.error("Falha ao carregar tileset", { nome, caminho, err });
      throw err;
    }
  }

  getTileset(nome: string): Tileset | undefined {
    return this.tilesets.get(nome);
  }

  /**
   * Registra um tileset sintético a partir de uma spritesheet em faixa
   * horizontal (compatibilidade com mapas antigos sem manifest):
   * tile i ocupa (i × tileSize, 0).
   */
  registerStripTileset(
    nome: string,
    image: HTMLImageElement,
    tileSize: number,
    tileCount: number,
  ): Tileset {
    const rectById = new Map<number, TileRect>();
    for (let i = 0; i < tileCount; i++) {
      rectById.set(i, { x: i * tileSize, y: 0, w: tileSize, h: tileSize });
    }
    const tileset: Tileset = {
      name: nome,
      tileSize,
      image,
      manifest: {
        name: nome,
        tileSize,
        sheet: "",
        coords: "",
        tiles: [...rectById.keys()].map((id) => ({ id, name: `tile-${id}` })),
      },
      getTileRect: (id) => rectById.get(id),
      getTileDef: (id) => ({ id, name: `tile-${id}` }),
    };
    this.tilesets.set(nome, tileset);
    return tileset;
  }

  // ---------------------------------------------------------- catálogo geral
  /**
   * Carrega um CATÁLOGO genérico (personagens/monstros/pets/etc.) e
   * registra todos os assets por id. Carregar o mesmo catálogo duas
   * vezes é no-op (cache). Assets novos = entradas novas no JSON.
   */
  async loadCatalog(caminho: string): Promise<CatalogFile> {
    if (this.loadedCatalogs.has(caminho)) {
      logger.debug("Catálogo já estava carregado", { caminho });
      return this.json<CatalogFile>(`catalog:${caminho}`);
    }
    try {
      const catalog = (await this.fetchJson(caminho)) as CatalogFile;
      if (!catalog || !Array.isArray(catalog.entries)) {
        throw new Error(`Catálogo inválido: ${caminho}`);
      }
      const base = caminho.slice(0, caminho.lastIndexOf("/") + 1);
      // Carga em PARALELO: os catálogos reais têm centenas de assets
      // pequenos; carregar um a um em série atrasaria a abertura.
      const novos = catalog.entries.filter((e) => !this.catalogAssets.has(e.id));
      const imagens = await Promise.all(
        novos.map((entry) => this.loadImageFn(base + entry.sheet)),
      );
      novos.forEach((entry, i) => {
        const image = imagens[i]!;
        this.catalogAssets.set(entry.id, {
          entry,
          image,
          frameRect: (frame: number): TileRect => {
            if (entry.rect) return entry.rect;
            const fw = entry.frameWidth ?? image.width;
            const fh = entry.frameHeight ?? image.height;
            const cols = Math.max(1, Math.floor(image.width / fw));
            return {
              x: (frame % cols) * fw,
              y: Math.floor(frame / cols) * fh,
              w: fw,
              h: fh,
            };
          },
        });
      });
      this.jsons.set(`catalog:${caminho}`, catalog);
      this.loadedCatalogs.add(caminho);
      logger.info("Catálogo carregado", {
        nome: catalog.name,
        assets: catalog.entries.length,
        caminho,
      });
      return catalog;
    } catch (err) {
      logger.error("Falha ao carregar catálogo", { caminho, err });
      throw err;
    }
  }

  /** Resolve um asset do catálogo pelo id (undefined se não existir). */
  getAsset(id: string): LoadedAsset | undefined {
    return this.catalogAssets.get(id);
  }

  /** Ids de assets carregados de uma categoria (diagnóstico/UI). */
  assetIdsByCategory(category: string): string[] {
    return [...this.catalogAssets.values()]
      .filter((a) => a.entry.category === category)
      .map((a) => a.entry.id);
  }
}
