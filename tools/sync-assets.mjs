/**
 * SINCRONIZAÇÃO DOS ASSETS REAIS (Pacotes 01–05) PARA O CLIENTE.
 *
 * Os pacotes de arte aprovados vivem em `assets/` (raiz do projeto) e
 * são a FONTE — este script NUNCA escreve lá, só lê. Ele copia os
 * arquivos para `client/public/assets/` (padrão já usado pelo projeto:
 * o cliente serve tudo de `public/`) e GERA os catálogos no formato
 * que o motor consome (AssetManager.loadTileset / loadCatalog):
 *
 * - tilesets/reais/{manifest.json, coords.json, master_sheet.png}
 *     Pacote 01 convertido: ids numéricos estáveis (ordem do manifest
 *     do pacote) + `solid` derivado da regra de terreno (abaixo).
 * - catalogo.json ........ personagens (Pacote 03) + monstros/pets
 *     (Pacote 04), com animações 4×4 reais (idle + ciclo de caminhada).
 * - catalogo-mundo.json .. decoração (Pacote 02) + construções
 *     (Pacote 05), com âncora/pegada/colisão dos manifests.
 * - catalogo-itens.json .. itens (Pacote 05), ícones 32×32.
 * - characters/ monsters/ decor/ buildings/ items/ .. cópias dos PNGs.
 *
 * Também remove os sprites procedurais de TESTE antigos de
 * `client/public/assets/` (hero.png, npc_*.png, monster_*.png,
 * pet_*.png, tileset.png): a arte real os substitui. O tileset
 * `tilesets/teste/` PERMANECE — é fixture dos testes do AssetManager.
 *
 * REGRA DE SOLIDEZ DOS TILES (Pacote 01): um tile bloqueia se o
 * terreno-base dele é água ou lava. Tiles-base: `water_*` e `lava_*`.
 * Transições `A_over_B_*`: quem manda é o B (o terreno de baixo);
 * ex.: `sand_over_water_*` é sólido, `water_over_grass_*` não é.
 *
 * Uso: node tools/sync-assets.mjs   (depois: node tools/gen-maps.mjs)
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const assetsDir = path.join(root, "assets");
const publicDir = path.join(root, "client/public/assets");

const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
const writeJson = (p, data) => {
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(data, null, 1));
};
const copy = (from, to) => {
  if (!existsSync(from)) throw new Error(`Arquivo do pacote não encontrado: ${from}`);
  mkdirSync(path.dirname(to), { recursive: true });
  copyFileSync(from, to);
};

// ---------------------------------------------------------------------------
// Pacote 01 — tilesets: manifest do motor + coords + sheet mestre
// ---------------------------------------------------------------------------
const SOLID_BASES = new Set(["water", "lava"]);
function tileSolid(tile) {
  const id = tile.id;
  const base = id.split("_")[0]; // water_1, lava_2, grass_light_1...
  if (tile.tipo === "base") return SOLID_BASES.has(base);
  // transição A_over_B_<dir>: o terreno de baixo (B) decide
  const m = id.match(/_over_([a-z_]+?)_(inner_)?(n|s|e|w|ne|nw|se|sw)$/);
  if (!m) throw new Error(`Nome de transição inesperado: ${id}`);
  return SOLID_BASES.has(m[1].split("_")[0]);
}

function syncTilesets() {
  const manifest = readJson(path.join(assetsDir, "tilesets/manifest.json"));
  const master = readJson(path.join(assetsDir, "tilesets/master_sheet.json"));
  const tiles = manifest.tiles.map((t, i) => ({ id: i, name: t.id, solid: tileSolid(t) }));
  const coords = {};
  for (const [name, r] of Object.entries(master.tiles)) {
    coords[name] = { x: r.x, y: r.y, w: r.w, h: r.h };
  }
  const outDir = path.join(publicDir, "tilesets/reais");
  writeJson(path.join(outDir, "manifest.json"), {
    name: "reais",
    version: 1,
    tileSize: 32,
    sheet: "master_sheet.png",
    coords: "coords.json",
    tiles,
  });
  writeJson(path.join(outDir, "coords.json"), coords);
  copy(path.join(assetsDir, "tilesets/master_sheet.png"), path.join(outDir, "master_sheet.png"));
  return tiles.length;
}

// ---------------------------------------------------------------------------
// Animações das folhas 4×4 reais (Pacotes 03/04): linhas na ordem
// sul, norte, leste, oeste; colunas [idle, passo1, meio, passo2];
// ciclo de caminhada = [passo1, meio, passo2, meio] a 8 fps.
// ---------------------------------------------------------------------------
const DIR_ROWS = { down: 0, up: 1, right: 2, left: 3 }; // sul, norte, leste, oeste
function sheetAnimations(cols, fps) {
  const frameMs = Math.round(1000 / fps);
  const anims = {};
  for (const [dir, row] of Object.entries(DIR_ROWS)) {
    const base = row * cols;
    anims[dir] = {
      row,
      frames: [base + 1, base + 2, base + 3, base + 2],
      frameMs,
      idleFrame: base,
    };
  }
  return anims;
}

function syncSheets(manifestPath, subdir, categoryOf) {
  const manifest = readJson(manifestPath);
  const entries = [];
  for (const a of manifest.assets) {
    copy(path.join(assetsDir, subdir, a.arquivo), path.join(publicDir, subdir, a.arquivo));
    const cols = Math.round(a.largura / a.frameLargura);
    entries.push({
      id: a.id,
      name: a.nome,
      category: categoryOf(a),
      sheet: `${subdir}/${a.arquivo}`,
      frameWidth: a.frameLargura,
      frameHeight: a.frameAltura,
      animations: sheetAnimations(cols, a.animacao?.estados?.walk?.fps ?? 8),
    });
  }
  return entries;
}

function syncDecor() {
  const manifest = readJson(path.join(assetsDir, "decor/manifest.json"));
  const entries = [];
  for (const a of manifest.assets) {
    copy(path.join(assetsDir, "decor", a.arquivo), path.join(publicDir, "decor", a.arquivo));
    const entry = {
      id: a.id,
      name: a.nome ?? a.id,
      category: "decor",
      sheet: `decor/${a.arquivo}`,
      rect: { x: 0, y: 0, w: a.largura, h: a.altura },
      anchor: a.ancora,
      footprint: { w: a.pegada.largura, h: a.pegada.altura },
      solid: a.colisao === true,
    };
    if (a.animacao?.tipo === "loop") {
      entry.animGroup = a.animacao.grupoAnimacao;
      entry.animFrames = a.animacao.frames;
    }
    entries.push(entry);
  }
  return entries;
}

function syncBuildings() {
  const manifest = readJson(path.join(assetsDir, "buildings/manifest.json"));
  const entries = [];
  for (const a of manifest.assets) {
    copy(path.join(assetsDir, "buildings", a.arquivo), path.join(publicDir, "buildings", a.arquivo));
    const entry = {
      id: a.id,
      name: a.nome,
      category: "building",
      sheet: `buildings/${a.arquivo}`,
      rect: { x: 0, y: 0, w: a.largura, h: a.altura },
      anchor: a.ancora,
      footprint: { w: a.pegada.w, h: a.pegada.h },
      solid: a.colisao === true,
    };
    // Peça animada por ROTAÇÃO (ex.: pás do moinho): o manifest da
    // construção dona declara `pecaAnimada` com o id da peça, o ponto
    // de montagem (na imagem da construção) e o centro de rotação
    // (na imagem da peça). O cliente gira a peça no loop de render.
    if (a.pecaAnimada) {
      entry.rotatingPart = {
        asset: a.pecaAnimada.id,
        mount: a.pecaAnimada.pontoMontagem,
        center: a.pecaAnimada.centroRotacao,
        periodMs: 9000,
      };
    }
    // A peça em si (ex.: moinho_pas) aponta para a construção dona.
    if (a.pertenceA) {
      entry.partOf = a.pertenceA;
      entry.rotationCenter = a.centroRotacao;
    }
    entries.push(entry);
  }
  return entries;
}

function syncItems() {
  const manifest = readJson(path.join(assetsDir, "items/manifest.json"));
  const entries = [];
  for (const a of manifest.assets) {
    copy(path.join(assetsDir, "items", a.arquivo), path.join(publicDir, "items", a.arquivo));
    const entry = {
      id: a.id,
      name: a.nome,
      category: "item",
      sheet: `items/${a.arquivo}`,
      rect: { x: 0, y: 0, w: a.largura, h: a.altura },
      packCategory: a.categoria,
    };
    if (a.slot) entry.slot = a.slot;
    if (a.tier) entry.tier = a.tier;
    entries.push(entry);
  }
  return entries;
}

// ---------------------------------------------------------------------------
const tileCount = syncTilesets();
const characters = syncSheets(path.join(assetsDir, "characters/manifest.json"), "characters", (a) =>
  a.categoria === "characters/heroi" ? "character" : "npc",
);
const monsters = syncSheets(path.join(assetsDir, "monsters/manifest.json"), "monsters", (a) =>
  a.tipo === "pet" ? "pet" : "monster",
);
const decor = syncDecor();
const buildings = syncBuildings();
const items = syncItems();

writeJson(path.join(publicDir, "catalogo.json"), {
  name: "catalogo-entidades-reais",
  version: 2,
  entries: [...characters, ...monsters],
});
writeJson(path.join(publicDir, "catalogo-mundo.json"), {
  name: "catalogo-mundo-real",
  version: 1,
  entries: [...decor, ...buildings],
});
writeJson(path.join(publicDir, "catalogo-itens.json"), {
  name: "catalogo-itens-reais",
  version: 1,
  entries: items,
});

// Sprites procedurais de teste substituídos pela arte real.
const legacy = [
  "tileset.png", "hero.png",
  "npc_mercador.png", "npc_ferreiro.png", "npc_viajante.png",
  "monster_slime.png", "monster_morcego.png", "monster_esqueleto.png",
  "pet_cachorro.png", "pet_gato.png", "pet_passaro.png",
];
for (const name of legacy) {
  const p = path.join(publicDir, name);
  if (existsSync(p)) rmSync(p);
}

console.log(
  `sync-assets: ${tileCount} tiles, ${characters.length} personagens, ` +
    `${monsters.length} monstros/pets, ${decor.length} decor, ` +
    `${buildings.length} construções, ${items.length} itens -> client/public/assets/`,
);
