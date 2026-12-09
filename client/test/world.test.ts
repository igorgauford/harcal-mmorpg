/**
 * Testes automatizados da LÓGICA PURA do motor visual (Etapa 2):
 * direções, colisão e matemática de chunks. Rodam em Node (sem Phaser)
 * porque as funções vivem no @harcal/shared.
 *
 * Executar: npm test -w @harcal/client
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  directionFromVector,
  isPixelWalkable,
  isTileSolid,
  moveWithCollision,
  chunkKeysAround,
  chunkOfTile,
  type MapData,
} from "../../shared/src/index";

const here = path.dirname(fileURLToPath(import.meta.url));
const map = JSON.parse(
  readFileSync(path.resolve(here, "../public/assets/maps/praca.json"), "utf8"),
) as MapData;

test("directionFromVector: quatro direções cardeais", () => {
  assert.equal(directionFromVector(0, 1), "down");
  assert.equal(directionFromVector(0, -1), "up");
  assert.equal(directionFromVector(1, 0), "right");
  assert.equal(directionFromVector(-1, 0), "left");
  assert.equal(directionFromVector(0, 0), null);
  // diagonal: domina o maior eixo
  assert.equal(directionFromVector(0.9, 0.2), "right");
  assert.equal(directionFromVector(0.2, -0.9), "up");
});

test("colisão: tiles sólidos do mapa real da praça", () => {
  // lago (água) ao sul, retângulo x 4..9, y 33..34: sólido pelo tileset
  assert.equal(isTileSolid(map, 6, 33), true);
  // praça de pedra é caminhável (tile do spawn)
  assert.equal(isTileSolid(map, 25, 20), false);
  // a base da fonte bloqueia (solidCells derivadas do manifest)
  assert.equal(isTileSolid(map, 21, 17), true);
  // parede da loja bloqueia; o tile da porta, não
  assert.equal(isTileSolid(map, 20, 9), true);
  assert.equal(isTileSolid(map, 22, 11), false);
  // borda de árvores (decoração) é sólida
  assert.equal(isTileSolid(map, 0, 0), true);
  // fora do mapa é sólido
  assert.equal(isTileSolid(map, -1, 5), true);
  assert.equal(isTileSolid(map, 999, 5), true);
});

test("moveWithCollision: anda em área livre e para na água/parede", () => {
  // posição livre no centro da praça (tile 25,19 -> pés)
  const start = { x: 25 * 32 + 16, y: 20 * 32 - 1 };
  const moved = moveWithCollision(map, start.x, start.y, 32, 0);
  assert.ok(moved.x > start.x, "deve andar para a direita em área livre");

  // andando para oeste em direção ao lago do sul: deve parar antes da água
  let pos = { x: 11 * 32 + 16, y: 33 * 32 + 16 };
  for (let i = 0; i < 40; i++) {
    pos = moveWithCollision(map, pos.x, pos.y, -8, 0);
  }
  assert.ok(isPixelWalkable(map, pos.x, pos.y), "nunca pode terminar dentro de tile sólido");
  const tileX = Math.floor(pos.x / 32);
  assert.ok(tileX >= 10, `parou longe demais do lago (tileX=${tileX})`);
});

test("moveWithCollision: desliza na parede (eixo livre continua)", () => {
  // construções ao norte da praça (loja/ferreiro, y 9..11). Aproximar
  // por cima andando para baixo+direita: trava no Y, desliza no X.
  let pos = { x: 24 * 32 + 16, y: 6 * 32 + 16 };
  const before = { ...pos };
  for (let i = 0; i < 30; i++) {
    pos = moveWithCollision(map, pos.x, pos.y, 4, 4);
  }
  assert.ok(isPixelWalkable(map, pos.x, pos.y));
  assert.ok(pos.x > before.x, "deve deslizar para a direita ao encostar no muro");
});

test("chunks: matemática de chunk ao redor de um tile", () => {
  assert.deepEqual(chunkOfTile(0, 0, 16), { cx: 0, cy: 0 });
  assert.deepEqual(chunkOfTile(17, 33, 16), { cx: 1, cy: 2 });
  const keys = chunkKeysAround(25, 19, 16, 1);
  assert.equal(keys.length, 9);
  assert.ok(keys.includes("1,1"));
  assert.ok(keys.includes("0,0"));
  assert.ok(keys.includes("2,2"));
});
