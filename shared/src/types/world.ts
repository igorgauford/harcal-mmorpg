/**
 * Tipos e funções PURAS do mundo (tiles, mapas, colisão, chunks).
 *
 * Este módulo é compartilhado por cliente e servidor: o cliente usa as
 * funções para prever o movimento local e o servidor usa as MESMAS
 * funções para validar o movimento (Etapa 3). Nenhuma função aqui tem
 * efeito colateral nem depende de Phaser/Colyseus/Node/DOM.
 *
 * Convenções:
 * - Posições de entidades são em PIXELS, no ponto dos "pés" da entidade
 *   (centro inferior do sprite).
 * - Tiles são quadrados de `TileConstants.SIZE` pixels.
 * - Um mapa tem duas grades do mesmo tamanho (width × height):
 *   `tiles` (chão/base) e `objects` (objetos desenhados por cima:
 *   árvores, pedras...; -1 = vazio).
 * - Um tile é SÓLIDO se o seu id estiver em `solidTiles` (vale para as
 *   duas grades). Fora do mapa é sempre sólido.
 */

/** Direções cardeais de movimento/animação. */
export type Direction = "down" | "left" | "right" | "up";

/** Portal entre mapas: ao pisar no tile (x, y) o jogador vai para outro mapa. */
export interface PortalDef {
  id: string;
  /** Tile do portal neste mapa. */
  x: number;
  y: number;
  targetMap: string;
  /** Tile de destino no mapa alvo. */
  targetX: number;
  targetY: number;
}

/** Ponto de uma rota de NPC (em tiles). */
export interface RoutePoint {
  x: number;
  y: number;
}

/** Definição de NPC vinda dos dados do mapa (config externa — regra 8). */
export interface NpcDef {
  id: string;
  name: string;
  /** Posição em TILES. */
  x: number;
  y: number;
  /** Chave do spritesheet do NPC no cliente. */
  sprite: string;
  /** Linhas de diálogo exibidas em sequência. */
  dialogue: string[];
  /** Rota de patrulha (tiles). Sem rota = NPC fixo. */
  route?: RoutePoint[];
  /** Velocidade em px/s quando tem rota. */
  speed?: number;
}

/** Zona nomeada dentro do mapa (região retangular em tiles). */
export interface ZoneDef {
  id: string;
  name: string;
  /** Ex.: "city" (segura), "monster_area", "forest", "beach", "cave". */
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Ponto de nascimento de monstros (usado a partir da Etapa 6). */
export interface MonsterSpawnDef {
  monsterId: string;
  /** Tile central da área de nascimento. */
  x: number;
  y: number;
  /** Raio em tiles onde os monstros patrulham/nascem. */
  radius: number;
  count: number;
}

/**
 * Posicionamento de um asset do catálogo no mapa (decoração ou
 * construção dos pacotes de arte). Para DECORAÇÃO, (x, y) é o tile
 * onde cai a ÂNCORA do sprite (centro-inferior do tile, convenção do
 * Pacote 02). Para CONSTRUÇÕES, (x, y) é o tile superior-esquerdo da
 * pegada (convenção do Pacote 05).
 */
export interface AssetPlacement {
  /** Id do asset no catálogo do cliente (ex.: "tree_oak", "loja_mercado"). */
  asset: string;
  x: number;
  y: number;
}

/** Dados completos de um mapa (arquivo JSON em server/data/maps e no cliente). */
export interface MapData {
  id: string;
  name: string;
  /** Largura/altura em TILES. */
  width: number;
  height: number;
  tileSize: number;
  /** Nome do arquivo de imagem do tileset (em assets/). */
  tilesetImage: string;
  /**
   * Tileset no formato do Pacote 01 (opcional): nome lógico +
   * URL do manifest.json (spritesheet + JSON de coordenadas).
   * Quando presente, o cliente carrega via AssetManager.loadTileset.
   */
  tileset?: { name: string; manifest: string };
  /** Grade do chão (width × height), ids de tile. */
  tiles: number[];
  /** Grade de objetos (width × height), ids de tile ou -1 (vazio). */
  objects: number[];
  /** Ids de tile que bloqueiam movimento. */
  solidTiles: number[];
  /**
   * Células (índices lineares) bloqueadas pelos POSICIONAMENTOS
   * (decoração/construções): derivadas dos manifests dos pacotes
   * (pegada/colisão) pelo gerador de mapas — o mapa é autossuficiente
   * e cliente/servidor aplicam a mesma regra sem ler os manifests.
   */
  solidCells?: number[];
  /** Decoração posicionada (Pacote 02), desenhada com Y-sort. */
  decor?: AssetPlacement[];
  /** Construções posicionadas (Pacote 05), desenhadas com Y-sort. */
  buildings?: AssetPlacement[];
  portals: PortalDef[];
  npcs: NpcDef[];
  zones: ZoneDef[];
  monsterSpawns: MonsterSpawnDef[];
  /** Ponto de nascimento padrão (em TILES). */
  spawn: { x: number; y: number };
}

/** Direção dominante de um vetor (null se o vetor for ~zero). */
export function directionFromVector(dx: number, dy: number): Direction | null {
  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) return null;
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "right" : "left";
  return dy > 0 ? "down" : "up";
}

/** Índice linear de um tile dentro das grades do mapa. */
export function tileIndex(map: MapData, tx: number, ty: number): number {
  return ty * map.width + tx;
}

/** Verdadeiro se (tx, ty) está dentro do mapa. */
export function isInsideMap(map: MapData, tx: number, ty: number): boolean {
  return tx >= 0 && ty >= 0 && tx < map.width && ty < map.height;
}

/** O tile (tx, ty) bloqueia movimento? Fora do mapa bloqueia. */
export function isTileSolid(map: MapData, tx: number, ty: number): boolean {
  if (!isInsideMap(map, tx, ty)) return true;
  const i = tileIndex(map, tx, ty);
  if (map.solidCells?.includes(i)) return true;
  const base = map.tiles[i] ?? 0;
  const obj = map.objects[i] ?? -1;
  return map.solidTiles.includes(base) || (obj >= 0 && map.solidTiles.includes(obj));
}

/** O pixel (px, py) — ponto dos pés — está em tile caminhável? */
export function isPixelWalkable(map: MapData, px: number, py: number): boolean {
  const tx = Math.floor(px / map.tileSize);
  const ty = Math.floor(py / map.tileSize);
  return !isTileSolid(map, tx, ty);
}

/**
 * Move uma entidade com colisão, eixo a eixo (desliza nas paredes).
 * (x, y) é o ponto dos pés. A caixa de colisão é aproximada por três
 * pontos de amostragem: centro dos pés e ±`halfWidth` nas laterais.
 * Retorna a nova posição (pode ser igual à original se estiver preso).
 */
export function moveWithCollision(
  map: MapData,
  x: number,
  y: number,
  dx: number,
  dy: number,
  halfWidth = 9,
): { x: number; y: number } {
  const canStand = (px: number, py: number): boolean =>
    isPixelWalkable(map, px - halfWidth, py) &&
    isPixelWalkable(map, px + halfWidth, py) &&
    isPixelWalkable(map, px, py);

  let nx = x;
  let ny = y;
  if (dx !== 0 && canStand(x + dx, y)) nx = x + dx;
  if (dy !== 0 && canStand(nx, y + dy)) ny = y + dy;
  return { x: nx, y: ny };
}

/** Chave textual de um chunk (usada pelos gerenciadores de chunk). */
export function chunkKey(cx: number, cy: number): string {
  return `${cx},${cy}`;
}

/** Coordenadas do chunk que contém o tile (tx, ty). */
export function chunkOfTile(
  tx: number,
  ty: number,
  chunkSize: number,
): { cx: number; cy: number } {
  return { cx: Math.floor(tx / chunkSize), cy: Math.floor(ty / chunkSize) };
}

/**
 * Lista as chaves dos chunks num raio (em chunks) ao redor do tile dado —
 * o conjunto que deve estar carregado para aquela posição.
 */
export function chunkKeysAround(
  tx: number,
  ty: number,
  chunkSize: number,
  radiusChunks: number,
): string[] {
  const { cx, cy } = chunkOfTile(tx, ty, chunkSize);
  const keys: string[] = [];
  for (let y = cy - radiusChunks; y <= cy + radiusChunks; y++) {
    for (let x = cx - radiusChunks; x <= cx + radiusChunks; x++) {
      keys.push(chunkKey(x, y));
    }
  }
  return keys;
}

/** Converte coordenadas de TILE para o pixel central do tile. */
export function tileToPixelCenter(map: MapData, tx: number, ty: number): { x: number; y: number } {
  return {
    x: tx * map.tileSize + map.tileSize / 2,
    y: ty * map.tileSize + map.tileSize / 2,
  };
}

/** Converte coordenadas de TILE para o pixel da base (pés) do tile. */
export function tileToPixelFeet(map: MapData, tx: number, ty: number): { x: number; y: number } {
  return {
    x: tx * map.tileSize + map.tileSize / 2,
    y: (ty + 1) * map.tileSize - 1,
  };
}

/** Portal cujo tile contém o ponto (tx, ty), se houver. */
export function portalAt(map: MapData, tx: number, ty: number): PortalDef | undefined {
  return map.portals.find((p) => p.x === tx && p.y === ty);
}

/**
 * Zona que contém o pixel (px, py) — ponto dos pés —, se houver.
 * Quando zonas se sobrepõem (ex.: a floresta inteira + uma área de
 * monstros dentro dela), vence a MENOR (a mais específica).
 */
export function zoneAt(map: MapData, px: number, py: number): ZoneDef | undefined {
  const tx = Math.floor(px / map.tileSize);
  const ty = Math.floor(py / map.tileSize);
  let best: ZoneDef | undefined;
  for (const z of map.zones) {
    if (tx >= z.x && tx < z.x + z.width && ty >= z.y && ty < z.y + z.height) {
      if (!best || z.width * z.height < best.width * best.height) best = z;
    }
  }
  return best;
}
