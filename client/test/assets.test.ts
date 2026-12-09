/**
 * Testes do ASSET MANAGER e do RENDERER (regra do catálogo):
 * - loadTileset no formato do Pacote 01 (manifest + coords), usando os
 *   arquivos REAIS do pacote de teste gerado em public/assets;
 * - resolução de coordenadas por tileId;
 * - cache (segunda carga não refaz downloads);
 * - erro tratado quando o arquivo falta;
 * - drawTile desenhando com o retângulo certo (ctx falso);
 * - catálogo genérico: asset resolvido por id (ex.: "pet.100" futuro
 *   entra só por configuração) e frameRect de spritesheet.
 *
 * As dependências de ambiente (fetch/Image) são injetadas: fetch lê os
 * JSONs reais do disco; a "imagem" é um objeto com dimensões.
 * Executar: npm test -w @harcal/client
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AssetManager } from "../src/engine/AssetManager";
import { Renderer, rotationAngleAt } from "../src/engine/Renderer";

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(here, "../public");

function makeManager(counters: { fetches: number; images: number }) {
  return new AssetManager({
    fetchJson: async (url: string) => {
      counters.fetches++;
      const file = path.join(publicDir, url);
      return JSON.parse(await readFile(file, "utf8")) as unknown;
    },
    loadImage: async (url: string) => {
      counters.images++;
      // Dimensões das folhas: tileset de teste 256×32; folhas reais
      // 4×4 dos Pacotes 03/04 = 128×128; demais assets 32×32.
      if (url.includes("tilesets/")) return { width: 256, height: 32 } as HTMLImageElement;
      if (url.includes("characters/") || url.includes("monsters/"))
        return { width: 128, height: 128 } as HTMLImageElement;
      return { width: 32, height: 32 } as HTMLImageElement;
    },
  });
}

test("loadTileset: carrega o pacote de teste e resolve coordenadas por tileId", async () => {
  const counters = { fetches: 0, images: 0 };
  const assets = makeManager(counters);
  const tileset = await assets.loadTileset(
    "teste",
    "assets/tilesets/teste/manifest.json",
  );
  assert.equal(tileset.name, "teste");
  assert.equal(tileset.tileSize, 32);
  // tile 2 = "agua": terceira posição da folha -> x=64
  assert.deepEqual(tileset.getTileRect(2), { x: 64, y: 0, w: 32, h: 32 });
  assert.deepEqual(tileset.getTileRect(0), { x: 0, y: 0, w: 32, h: 32 });
  assert.equal(tileset.getTileDef(2)?.name, "agua");
  assert.equal(tileset.getTileDef(2)?.solid, true);
  assert.equal(tileset.getTileDef(0)?.solid, false);
  assert.equal(tileset.getTileRect(99), undefined);
});

test("loadTileset: cache por nome — segunda carga não baixa de novo", async () => {
  const counters = { fetches: 0, images: 0 };
  const assets = makeManager(counters);
  const first = await assets.loadTileset("teste", "assets/tilesets/teste/manifest.json");
  const fetchesAfterFirst = counters.fetches;
  const imagesAfterFirst = counters.images;
  assert.ok(fetchesAfterFirst >= 2 && imagesAfterFirst === 1);
  const second = await assets.loadTileset("teste", "assets/tilesets/teste/manifest.json");
  assert.equal(second, first, "deve devolver o MESMO objeto do cache");
  assert.equal(counters.fetches, fetchesAfterFirst, "nenhum fetch novo");
  assert.equal(counters.images, imagesAfterFirst, "nenhuma imagem nova");
});

test("loadTileset: arquivo faltando gera erro (logado e propagado)", async () => {
  const assets = new AssetManager({
    fetchJson: async () => {
      throw new Error("HTTP 404");
    },
    loadImage: async () => ({ width: 1, height: 1 }) as HTMLImageElement,
  });
  await assert.rejects(
    () => assets.loadTileset("fantasma", "assets/tilesets/fantasma/manifest.json"),
    /404/,
  );
  assert.equal(assets.getTileset("fantasma"), undefined);
});

test("Renderer.drawTile: desenha com o retângulo do JSON de coordenadas", async () => {
  const counters = { fetches: 0, images: 0 };
  const assets = makeManager(counters);
  await assets.loadTileset("teste", "assets/tilesets/teste/manifest.json");
  const calls: unknown[][] = [];
  const fakeCtx = {
    drawImage: (...args: unknown[]) => {
      calls.push(args);
    },
  } as unknown as CanvasRenderingContext2D;
  const renderer = new Renderer(fakeCtx, assets);
  const ok = renderer.drawTile({ tileset: "teste", tileId: 2, x: 100, y: 200 });
  assert.equal(ok, true);
  assert.equal(calls.length, 1);
  const [, sx, sy, sw, sh, dx, dy, dw, dh] = calls[0] as number[];
  assert.deepEqual([sx, sy, sw, sh], [64, 0, 32, 32]);
  assert.deepEqual([dx, dy, dw, dh], [100, 200, 32, 32]);
  // tileset inexistente: retorna false sem desenhar
  assert.equal(renderer.drawTile({ tileset: "nada", tileId: 0, x: 0, y: 0 }), false);
  assert.equal(calls.length, 1);
});

test("catálogo genérico: assets por id, categorias e frameRect", async () => {
  const counters = { fetches: 0, images: 0 };
  const assets = makeManager(counters);
  const catalog = await assets.loadCatalog("assets/catalogo.json");
  // Catálogo REAL (Pacotes 03/04): 24 personagens + 86 monstros/pets.
  assert.equal(catalog.entries.length, 110);

  const hero = assets.getAsset("hero_male");
  assert.ok(hero);
  assert.equal(hero.entry.category, "character");
  // Folha real 4×4: frame 10 = linha 2 (leste), coluna 2 -> (64, 64)
  assert.deepEqual(hero.frameRect(10), { x: 64, y: 64, w: 32, h: 32 });

  const pet = assets.getAsset("pet_gato");
  assert.ok(pet);
  assert.equal(pet.entry.category, "pet");
  assert.ok(assets.assetIdsByCategory("monster").includes("slime_verde"));
  assert.ok(assets.assetIdsByCategory("npc").includes("npc_merchant"));
  assert.equal(assets.getAsset("boss.050"), undefined, "ainda não está no catálogo");

  // cache de catálogo: segunda carga não baixa de novo
  const fetches = counters.fetches;
  await assets.loadCatalog("assets/catalogo.json");
  assert.equal(counters.fetches, fetches);
});

test("Renderer.drawSprite: desenha asset do catálogo pelo id", async () => {
  const counters = { fetches: 0, images: 0 };
  const assets = makeManager(counters);
  await assets.loadCatalog("assets/catalogo.json");
  const calls: unknown[][] = [];
  const fakeCtx = {
    drawImage: (...args: unknown[]) => {
      calls.push(args);
    },
  } as unknown as CanvasRenderingContext2D;
  const renderer = new Renderer(fakeCtx, assets);
  assert.equal(renderer.drawSprite({ asset: "pet_cachorro", frame: 4, x: 10, y: 20 }), true);
  const [, sx, sy, sw, sh, dx, dy] = calls[0] as number[];
  // Folha real 4×4: frame 4 = linha 1 (norte), coluna 0 -> (0, 32)
  assert.deepEqual([sx, sy, sw, sh, dx, dy], [0, 32, 32, 32, 10, 20]);
  assert.equal(renderer.drawSprite({ asset: "boss.050", x: 0, y: 0 }), false);
});

test("rotationAngleAt: volta completa por período, com wrap e guarda", () => {
  assert.equal(rotationAngleAt(0, 9000), 0);
  assert.ok(Math.abs(rotationAngleAt(2250, 9000) - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(rotationAngleAt(4500, 9000) - Math.PI) < 1e-9);
  assert.equal(rotationAngleAt(9000, 9000), 0, "fecha a volta e recomeça");
  assert.ok(Math.abs(rotationAngleAt(11250, 9000) - Math.PI / 2) < 1e-9);
  assert.equal(rotationAngleAt(100, 0), 0, "período inválido não gira");
  assert.equal(rotationAngleAt(Number.NaN, 9000), 0);
});

test("catálogo do mundo: moinho traz a peça rotativa (pás) do manifest", async () => {
  const counters = { fetches: 0, images: 0 };
  const assets = makeManager(counters);
  await assets.loadCatalog("assets/catalogo-mundo.json");
  const moinho = assets.getAsset("moinho");
  assert.ok(moinho, "moinho fora do catálogo do mundo");
  assert.deepEqual(moinho.entry.rotatingPart, {
    asset: "moinho_pas",
    mount: { x: 48, y: 52 },
    center: { x: 64, y: 64 },
    periodMs: 9000,
  });
  const pas = assets.getAsset("moinho_pas");
  assert.ok(pas, "moinho_pas fora do catálogo do mundo");
  assert.equal(pas.entry.partOf, "moinho");
  assert.deepEqual(pas.entry.rotationCenter, { x: 64, y: 64 });
});

test("Renderer.drawSpriteRotated: gira em torno do centro da peça", async () => {
  const counters = { fetches: 0, images: 0 };
  const assets = makeManager(counters);
  await assets.loadCatalog("assets/catalogo-mundo.json");
  const ops: unknown[][] = [];
  const fakeCtx = {
    save: () => ops.push(["save"]),
    restore: () => ops.push(["restore"]),
    translate: (x: number, y: number) => ops.push(["translate", x, y]),
    rotate: (a: number) => ops.push(["rotate", a]),
    drawImage: (...args: unknown[]) => ops.push(["drawImage", ...args]),
  } as unknown as CanvasRenderingContext2D;
  const renderer = new Renderer(fakeCtx, assets);
  const ok = renderer.drawSpriteRotated({
    asset: "moinho_pas",
    cx: 200,
    cy: 120,
    center: { x: 64, y: 64 },
    angleRad: Math.PI / 2,
  });
  assert.equal(ok, true);
  assert.deepEqual(ops[0], ["save"]);
  assert.deepEqual(ops[1], ["translate", 200, 120], "o centro da peça vai para o ponto de montagem");
  assert.deepEqual(ops[2], ["rotate", Math.PI / 2]);
  const draw = ops[3] as unknown[];
  assert.equal(draw[0], "drawImage");
  // destino: imagem desenhada a partir de (-centro) com o tamanho do retângulo
  assert.deepEqual(draw.slice(6), [-64, -64, 128, 128]);
  assert.deepEqual(ops[4], ["restore"]);
  assert.equal(
    renderer.drawSpriteRotated({ asset: "nada", cx: 0, cy: 0, center: { x: 0, y: 0 }, angleRad: 0 }),
    false,
  );
});
