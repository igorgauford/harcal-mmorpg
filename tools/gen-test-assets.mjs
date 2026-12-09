/**
 * Gerador de ASSETS DE TESTE (placeholder) — Etapa 2.
 *
 * Gera proceduralmente, sem arte de terceiros:
 * - tileset.png ......... 8 tiles de 32×32 (grama, caminho, água, areia,
 *                         pedra, parede, árvore, rocha)
 * - hero.png ............ spritesheet do personagem: 3 frames × 4 direções
 *                         (linhas: sul, oeste, leste, norte), 32×32/frame
 * - monster_<id>.png .... spritesheets de monstros de teste (Etapa 6)
 * - pet_<id>.png ........ spritesheets de pets de teste (Etapa 8)
 * - npc_<id>.png ........ spritesheets de NPCs (cores próprias)
 *
 * Os arquivos vão para client/public/assets/ (servidos pelo Vite) e são
 * apenas placeholders até os assets definitivos entrarem (pasta assets/).
 *
 * ESTADO ATUAL (integração da arte real): os sprites de personagem/
 * monstro/pet/NPC daqui NÃO são mais usados — o catálogo do cliente é
 * gerado por `tools/sync-assets.mjs` a partir dos pacotes aprovados.
 * O tileset `tilesets/teste/` gerado aqui PERMANECE como fixture dos
 * testes do AssetManager (mecanismo de loadTileset).
 *
 * Uso: node tools/gen-test-assets.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas, encodePNG } from "./png.mjs";

const outDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../client/public/assets");
mkdirSync(outDir, { recursive: true });

const T = 32;

/** Desenha um tile base de 32×32 no canvas, na posição de grade (tx, ty). */
function tile(c, tx, ty, painter) {
  painter(tx * T, ty * T);
}

// ---------- Tileset ----------
function buildTileset() {
  const c = createCanvas(9 * T, T);
  const grass = [86, 148, 66], grass2 = [76, 136, 58];
  const dirt = [168, 128, 84], dirt2 = [152, 114, 74];
  const water = [52, 102, 178], water2 = [64, 118, 196];
  const sand = [226, 204, 144], sand2 = [214, 190, 126];
  const stone = [142, 142, 150], stone2 = [126, 126, 136];
  const wall = [122, 84, 62], wall2 = [106, 70, 50];
  const trunk = [96, 64, 38], leaf = [44, 102, 44], leaf2 = [58, 122, 56];
  const rock = [118, 118, 124], rock2 = [98, 98, 106];

  const speckle = (x0, base, alt, n = 26, seed = 7) => {
    let s = seed;
    const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    c.rect(x0, 0, T, T, base);
    for (let i = 0; i < n; i++) c.set(x0 + Math.floor(rnd() * T), Math.floor(rnd() * T), alt);
  };

  tile(c, 0, 0, (x) => speckle(x, grass, grass2, 30, 11)); // 0 grama
  tile(c, 1, 0, (x) => speckle(x, dirt, dirt2, 22, 23)); // 1 caminho
  tile(c, 2, 0, (x) => { // 2 água
    c.rect(x, 0, T, T, water);
    for (let i = 0; i < 5; i++) c.rect(x + 3 + i * 6, 6 + (i % 3) * 9, 4, 2, water2);
  });
  tile(c, 3, 0, (x) => speckle(x, sand, sand2, 18, 31)); // 3 areia
  tile(c, 4, 0, (x) => { // 4 pedra (chão de praça)
    c.rect(x, 0, T, T, stone);
    c.rect(x, 0, T, 2, stone2); c.rect(x, 30, T, 2, stone2);
    c.rect(x + 15, 0, 2, T, stone2);
  });
  tile(c, 5, 0, (x) => { // 5 parede (tijolos)
    c.rect(x, 0, T, T, wall);
    for (let row = 0; row < 4; row++) {
      c.rect(x, row * 8, T, 1, wall2);
      c.rect(x + (row % 2 ? 8 : 20), row * 8, 1, 8, wall2);
    }
  });
  tile(c, 6, 0, (x) => { // 6 árvore (fundo transparente: objeto Y-sort)
    c.rect(x + 14, 20, 4, 12, trunk);
    c.circle(x + 16, 13, 11, leaf);
    c.circle(x + 9, 17, 7, leaf2);
    c.circle(x + 23, 17, 7, leaf2);
  });
  tile(c, 7, 0, (x) => { // 7 rocha (objeto)
    c.circle(x + 16, 20, 10, rock);
    c.circle(x + 11, 24, 6, rock2);
    c.circle(x + 22, 25, 5, rock2);
  });
  tile(c, 8, 0, (x) => { // 8 portal (chão): círculo de pedra com runa
    c.rect(x, 0, T, T, [62, 48, 92]);
    c.circle(x + 16, 16, 12, [107, 90, 148]);
    c.circle(x + 16, 16, 8, [44, 33, 64]);
    c.circle(x + 16, 16, 3, [255, 213, 74]);
  });
  return c;
}

// ---------- Spritesheets de personagens (3 frames × 4 direções) ----------
// Linhas: 0=sul(down), 1=oeste(left), 2=leste(right), 3=norte(up)
// Colunas: 0=parado, 1=passo A, 2=passo B
function buildCharacter({ tunic, skin = [238, 198, 158], hair = [70, 48, 30], pants = [60, 60, 90] }) {
  const c = createCanvas(3 * T, 4 * T);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 3; col++) {
      const x = col * T, y = row * T;
      const legSwing = col === 1 ? 2 : col === 2 ? -2 : 0;
      // pernas
      c.rect(x + 11, y + 22, 4, 8 + Math.max(0, legSwing), pants);
      c.rect(x + 17, y + 22, 4, 8 + Math.max(0, -legSwing), pants);
      // corpo (túnica)
      c.rect(x + 10, y + 13, 12, 10, tunic);
      // braços
      c.rect(x + 7, y + 14, 3, 8, tunic);
      c.rect(x + 22, y + 14, 3, 8, tunic);
      // cabeça
      c.circle(x + 16, y + 8, 6, skin);
      c.rect(x + 10, y + 2, 12, 4, hair);
      // indicação de direção
      if (row === 0) { c.set(x + 13, y + 8, [40, 30, 30]); c.set(x + 19, y + 8, [40, 30, 30]); } // sul: olhos
      if (row === 1) { c.set(x + 11, y + 8, [40, 30, 30]); } // oeste: olho à esquerda
      if (row === 2) { c.set(x + 21, y + 8, [40, 30, 30]); } // leste: olho à direita
      if (row === 3) { c.rect(x + 10, y + 3, 12, 8, hair); } // norte: costas da cabeça
    }
  }
  return c;
}

// ---------- Monstros/pets de teste (mesma grade 3×4) ----------
function buildCreature({ body, belly, eye = [30, 30, 30] }) {
  const c = createCanvas(3 * T, 4 * T);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 3; col++) {
      const x = col * T, y = row * T;
      const bob = col === 1 ? -1 : col === 2 ? 1 : 0;
      c.circle(x + 16, y + 18 + bob, 10, body);
      c.circle(x + 16, y + 21 + bob, 6, belly);
      c.circle(x + 10, y + 10 + bob, 4, body);
      c.circle(x + 22, y + 10 + bob, 4, body);
      if (row === 0) { c.set(x + 13, y + 16 + bob, eye); c.set(x + 19, y + 16 + bob, eye); }
      if (row === 1) { c.set(x + 8, y + 16 + bob, eye); }
      if (row === 2) { c.set(x + 24, y + 16 + bob, eye); }
    }
  }
  return c;
}

const files = {
  "tileset.png": buildTileset(),
  "hero.png": buildCharacter({ tunic: [52, 96, 164] }),
  "npc_mercador.png": buildCharacter({ tunic: [164, 96, 40], hair: [200, 200, 200] }),
  "npc_ferreiro.png": buildCharacter({ tunic: [96, 96, 104], hair: [40, 32, 26] }),
  "npc_viajante.png": buildCharacter({ tunic: [72, 132, 84], hair: [120, 84, 40] }),
  "monster_slime.png": buildCreature({ body: [92, 196, 92], belly: [150, 230, 150] }),
  "monster_morcego.png": buildCreature({ body: [104, 84, 160], belly: [150, 134, 200] }),
  "monster_esqueleto.png": buildCreature({ body: [216, 216, 208], belly: [170, 170, 162] }),
  "pet_cachorro.png": buildCreature({ body: [178, 132, 82], belly: [222, 192, 148] }),
  "pet_gato.png": buildCreature({ body: [150, 150, 160], belly: [205, 205, 215] }),
  "pet_passaro.png": buildCreature({ body: [240, 190, 70], belly: [250, 225, 150] }),
};

for (const [name, canvas] of Object.entries(files)) {
  writeFileSync(path.join(outDir, name), encodePNG(canvas));
  console.log("gerado", name);
}
console.log("Assets de teste em", outDir);

// ---------- Pacote de tileset de TESTE no formato do Pacote 01 ----------
// Estrutura: tilesets/<nome>/{manifest.json, sheet.png, coords.json}
// manifest: tiles com id+nome; coords: nome -> {x,y,w,h} na spritesheet.
import { writeFileSync as _wf, mkdirSync as _mk } from "node:fs";
{
  const dir = path.join(outDir, "tilesets/teste");
  _mk(dir, { recursive: true });
  const names = ["grama", "caminho", "agua", "areia", "pedra", "parede", "arvore", "rocha", "portal"];
  const solids = new Set([2, 5, 6, 7]);
  const coords = {};
  names.forEach((n, i) => { coords[n] = { x: i * 32, y: 0, w: 32, h: 32 }; });
  const manifest = {
    name: "teste", version: 1, tileSize: 32,
    sheet: "sheet.png", coords: "coords.json",
    tiles: names.map((n, i) => ({ id: i, name: n, solid: solids.has(i) })),
  };
  _wf(path.join(dir, "sheet.png"), encodePNG(buildTileset()));
  _wf(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 1));
  _wf(path.join(dir, "coords.json"), JSON.stringify(coords, null, 1));
  console.log("pacote de tileset de teste gerado em", dir);
}

// ---------- Catálogo genérico de TESTE (regra do catálogo) ----------
// Todos os sprites do cliente entram por este catálogo: id, categoria,
// dimensão do frame e animações. Assets futuros (boss, pet...) entram
// como novas entradas aqui — sem mudar o motor.
{
  const anims = {
    down: { row: 0, frames: [0, 1, 2], frameMs: 125 },
    left: { row: 1, frames: [3, 4, 5], frameMs: 125 },
    right: { row: 2, frames: [6, 7, 8], frameMs: 125 },
    up: { row: 3, frames: [9, 10, 11], frameMs: 125 },
  };
  const charEntry = (id, name, category, sheet) => ({
    id, name, category, sheet, frameWidth: 32, frameHeight: 32, animations: anims,
  });
  const catalog = {
    name: "catalogo-teste",
    version: 1,
    entries: [
      charEntry("char.hero", "Aventureiro", "character", "hero.png"),
      charEntry("npc.mercador", "Mercador", "npc", "npc_mercador.png"),
      charEntry("npc.ferreiro", "Ferreiro", "npc", "npc_ferreiro.png"),
      charEntry("npc.viajante", "Viajante", "npc", "npc_viajante.png"),
      charEntry("monster.slime", "Slime", "monster", "monster_slime.png"),
      charEntry("monster.morcego", "Morcego", "monster", "monster_morcego.png"),
      charEntry("monster.esqueleto", "Esqueleto", "monster", "monster_esqueleto.png"),
      charEntry("pet.cachorro", "Cachorro", "pet", "pet_cachorro.png"),
      charEntry("pet.gato", "Gato", "pet", "pet_gato.png"),
      charEntry("pet.passaro", "Pássaro", "pet", "pet_passaro.png"),
    ],
  };
  writeFileSync(path.join(outDir, "catalogo.json"), JSON.stringify(catalog, null, 1));
  console.log("catalogo.json gerado com", catalog.entries.length, "assets");
}
