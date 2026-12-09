/**
 * Testes de INTEGRAÇÃO DA ARTE REAL (Pacotes 01–05) — validação
 * cruzada, sem subir servidor nem banco:
 *
 * - mapas do servidor e do cliente são idênticos;
 * - todo tile referenciado existe no tileset "reais" (Pacote 01);
 * - `solidCells` de cada mapa é EXATAMENTE a colisão derivada dos
 *   manifests de decoração (Pacote 02) e construções (Pacote 05);
 * - spawn, portais (origem E destino), NPCs, rotas e spawns de
 *   monstros estão em tiles caminháveis;
 * - sprites de NPCs/monstros/pets e aparências existem nos
 *   catálogos do cliente; drops, missões e loja só referenciam
 *   ids que existem nas configs.
 *
 * Executar: npm test -w @harcal/server
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isTileSolid, APPEARANCE_CATALOG, type MapData } from "@harcal/shared";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const readJson = (p: string) => JSON.parse(readFileSync(p, "utf8"));

const MAP_IDS = ["praca", "floresta", "caverna", "deserto", "gelo", "pantano", "castelo"];
const serverMaps = new Map<string, MapData>();
const clientMaps = new Map<string, MapData>();
for (const id of MAP_IDS) {
  serverMaps.set(id, readJson(path.join(root, `server/data/maps/${id}.json`)));
  clientMaps.set(id, readJson(path.join(root, `client/public/assets/maps/${id}.json`)));
}

function catalogEntries(file: string): Map<string, any> {
  const cat = readJson(path.join(root, `client/public/assets/${file}`));
  return new Map(cat.entries.map((e: any) => [e.id, e]));
}
const entityCatalog = catalogEntries("catalogo.json");
const worldCatalog = catalogEntries("catalogo-mundo.json");
const itemCatalog = catalogEntries("catalogo-itens.json");

const tileset = readJson(path.join(root, "client/public/assets/tilesets/reais/manifest.json"));
const monstersCfg = readJson(path.join(root, "server/data/monsters.json"));
const petsCfg = readJson(path.join(root, "server/data/pets.json"));
const itemsCfg = readJson(path.join(root, "server/data/items.json"));
const questsCfg = readJson(path.join(root, "server/data/quests.json"));
const shopsCfg = readJson(path.join(root, "server/data/shops.json"));
const monsterIds = new Set(monstersCfg.monsters.map((m: any) => m.id));
const itemIds = new Set(itemsCfg.items.map((i: any) => i.id));

test("mapas: servidor e cliente idênticos; tiles dentro do tileset real", () => {
  for (const id of MAP_IDS) {
    const s = serverMaps.get(id)!;
    assert.deepEqual(clientMaps.get(id), s, `mapa ${id} difere entre servidor e cliente`);
    assert.equal(s.tiles.length, s.width * s.height);
    assert.equal(s.objects.length, s.width * s.height);
    for (const t of s.tiles) {
      assert.ok(t >= 0 && t < tileset.tiles.length, `${id}: tile ${t} fora do tileset reais`);
    }
    assert.equal(s.tileset?.name, "reais");
    // solidCells: únicas e dentro do mapa
    assert.equal(new Set(s.solidCells).size, (s.solidCells ?? []).length, `${id}: solidCells duplicadas`);
    for (const c of s.solidCells ?? []) assert.ok(c >= 0 && c < s.width * s.height);
  }
});

test("mapas: solidCells == colisão derivada dos manifests (decor + construções)", () => {
  const decor = new Map(
    readJson(path.join(root, "assets/decor/manifest.json")).assets.map((a: any) => [a.id, a]),
  );
  const buildings = new Map(
    readJson(path.join(root, "assets/buildings/manifest.json")).assets.map((a: any) => [a.id, a]),
  );
  for (const id of MAP_IDS) {
    const m = serverMaps.get(id)!;
    const expected = new Set<number>();
    for (const p of m.decor ?? []) {
      const def = decor.get(p.asset);
      assert.ok(def, `${id}: decor desconhecido ${p.asset}`);
      assert.ok(worldCatalog.has(p.asset), `${id}: decor ${p.asset} fora do catálogo do cliente`);
      if (!def.colisao) continue;
      const left = p.x - Math.floor(def.ancora.x / 32);
      for (let i = 0; i < def.pegada.largura; i++) {
        const x = left + i;
        if (x >= 0 && x < m.width) expected.add(p.y * m.width + x);
      }
    }
    for (const p of m.buildings ?? []) {
      const def = buildings.get(p.asset);
      assert.ok(def, `${id}: construção desconhecida ${p.asset}`);
      assert.ok(worldCatalog.has(p.asset), `${id}: construção ${p.asset} fora do catálogo`);
      for (const [dx, dy] of def.tilesColisao ?? []) expected.add((p.y + dy) * m.width + (p.x + dx));
    }
    assert.deepEqual(
      new Set(m.solidCells ?? []),
      expected,
      `${id}: solidCells divergem da colisão dos manifests`,
    );
  }
});

test("mapas: pontos críticos caminháveis e referências válidas", () => {
  const npcIds = new Set<string>();
  for (const id of MAP_IDS) {
    const m = serverMaps.get(id)!;
    const walk = (x: number, y: number, label: string, map: MapData = m) =>
      assert.ok(!isTileSolid(map, x, y), `${id}: ${label} em tile sólido (${x},${y})`);
    walk(m.spawn.x, m.spawn.y, "spawn");
    for (const p of m.portals) {
      walk(p.x, p.y, `portal ${p.id}`);
      const target = serverMaps.get(p.targetMap);
      assert.ok(target, `${id}: portal ${p.id} aponta para mapa inexistente ${p.targetMap}`);
      walk(p.targetX, p.targetY, `destino do portal ${p.id}`, target);
    }
    for (const n of m.npcs) {
      npcIds.add(n.id);
      walk(n.x, n.y, `NPC ${n.id}`);
      for (const pt of n.route ?? []) walk(pt.x, pt.y, `rota de ${n.id}`);
      const asset = entityCatalog.get(n.sprite);
      assert.ok(asset, `${id}: sprite de NPC fora do catálogo: ${n.sprite}`);
      assert.ok(
        asset.category === "npc" || asset.category === "character",
        `${id}: sprite de NPC ${n.sprite} é da categoria ${asset.category}`,
      );
    }
    for (const s of m.monsterSpawns) {
      walk(s.x, s.y, `spawn de ${s.monsterId}`);
      assert.ok(monsterIds.has(s.monsterId), `${id}: monstro sem config: ${s.monsterId}`);
    }
  }
  // Missões e loja referenciam NPCs e monstros existentes.
  for (const q of questsCfg.quests) {
    assert.ok(monsterIds.has(q.monsterId), `missão ${q.id}: monstro inexistente ${q.monsterId}`);
    assert.ok(npcIds.has(q.npcId), `missão ${q.id}: NPC inexistente ${q.npcId}`);
  }
  for (const [npcId, shop] of Object.entries<any>(shopsCfg.shops)) {
    assert.ok(npcIds.has(npcId), `loja de NPC inexistente: ${npcId}`);
    for (const itemId of shop.buy) assert.ok(itemIds.has(itemId), `loja ${npcId}: item inexistente ${itemId}`);
  }
});

test("pacote 05 expansão: catálogos completos (44 construções, 172 itens, slots novos)", () => {
  const buildingsManifest = readJson(path.join(root, "assets/buildings/manifest.json"));
  const itemsManifest = readJson(path.join(root, "assets/items/manifest.json"));
  assert.equal(buildingsManifest.assets.length, 44);
  assert.equal(itemsManifest.assets.length, 172);

  // TODAS as construções do manifest (base + expansão) estão no
  // catálogo do mundo do cliente — inclusive as que ainda não estão
  // posicionadas em nenhum mapa (casas de habitat, kit de castelo).
  for (const a of buildingsManifest.assets) {
    assert.ok(worldCatalog.has(a.id), `construção fora do catálogo do mundo: ${a.id}`);
  }
  for (const id of ["banco", "biblioteca", "padaria", "alfaiataria", "casa_cura",
    "quartel", "torre_mago", "mansao", "estatua_heroi", "arco_cidade",
    "casa_neve", "casa_deserto", "palafita"]) {
    assert.ok(worldCatalog.has(id), `construção da expansão ausente: ${id}`);
  }
  // TODOS os itens do manifest estão no catálogo de itens do cliente
  // e na config do servidor (com `icon` apontando para o catálogo).
  for (const a of itemsManifest.assets) {
    assert.ok(itemCatalog.has(a.id), `item fora do catálogo do cliente: ${a.id}`);
    const def = itemsCfg.items.find((i: any) => i.id === a.id);
    assert.ok(def, `item fora da config do servidor: ${a.id}`);
    assert.equal(def.icon, a.id, `item ${a.id}: icon divergente`);
  }
  // Servidor = 17 legados preservados + 172 do Pacote 05.
  assert.equal(itemsCfg.items.length, 17 + 172);
  for (const legacyId of ["gosma-de-slime", "pocao-pequena", "espada-enferrujada", "ovo-misterioso"]) {
    assert.ok(itemIds.has(legacyId), `item legado sumiu: ${legacyId}`);
  }
  // Slot shield (criado na integração base) continua presente.
  assert.ok(itemsCfg.items.some((i: any) => i.slot === "shield"), "slot shield sumiu");
  // Slots NOVOS da expansão: brinco e pulseira equipáveis de verdade.
  for (const [id, slot] of [["brinco_ouro", "brinco"], ["pulseira_prata", "pulseira"]] as const) {
    const def = itemsCfg.items.find((i: any) => i.id === id);
    assert.ok(def, `item ${id} ausente`);
    assert.equal(def.slot, slot, `item ${id}: slot esperado ${slot}`);
    assert.equal(def.category, slot, `item ${id}: categoria esperada ${slot}`);
  }
  const espadaFogo = itemsCfg.items.find((i: any) => i.id === "espada_fogo");
  assert.ok(espadaFogo && espadaFogo.slot === "weapon", "espada_fogo deveria ser arma equipável");
  // Moinho: o catálogo do mundo carrega a peça rotativa com a
  // montagem/centro do manifest (é o que o cliente usa para girar).
  const moinho = worldCatalog.get("moinho");
  assert.ok(moinho.rotatingPart, "moinho sem rotatingPart no catálogo");
  assert.equal(moinho.rotatingPart.asset, "moinho_pas");
  assert.deepEqual(moinho.rotatingPart.mount, { x: 48, y: 52 });
  assert.deepEqual(moinho.rotatingPart.center, { x: 64, y: 64 });
  const pas = worldCatalog.get("moinho_pas");
  assert.equal(pas.partOf, "moinho");
});

test("configs: sprites, drops, evoluções, ícones e aparências consistentes", () => {
  for (const m of monstersCfg.monsters) {
    const asset = entityCatalog.get(m.sprite);
    assert.ok(asset, `monstro ${m.id}: sprite fora do catálogo: ${m.sprite}`);
    assert.equal(asset.category, "monster", `monstro ${m.id}: sprite não é da categoria monster`);
    for (const d of m.drops) assert.ok(itemIds.has(d.itemId), `monstro ${m.id}: drop inexistente ${d.itemId}`);
  }
  const petIds = new Set(petsCfg.pets.map((p: any) => p.id));
  let hatchables = 0;
  for (const p of petsCfg.pets) {
    const asset = entityCatalog.get(p.sprite);
    assert.ok(asset, `pet ${p.id}: sprite fora do catálogo: ${p.sprite}`);
    assert.equal(asset.category, "pet", `pet ${p.id}: sprite não é da categoria pet`);
    if (p.evolution) assert.ok(petIds.has(p.evolution.toSpecies), `pet ${p.id}: evolução inexistente`);
    if (p.hatchable) hatchables++;
  }
  assert.ok(hatchables >= 1, "precisa haver ao menos uma espécie chocável");
  for (const i of itemsCfg.items) {
    if (i.icon) assert.ok(itemCatalog.has(i.icon), `item ${i.id}: ícone fora do catálogo: ${i.icon}`);
  }
  for (const a of APPEARANCE_CATALOG) {
    const asset = entityCatalog.get(a.id);
    assert.ok(asset, `aparência fora do catálogo: ${a.id}`);
    assert.equal(asset.category, "character", `aparência ${a.id} não é personagem jogável`);
  }
});
