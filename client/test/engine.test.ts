/**
 * Testes do MOTOR PRÓPRIO (Canvas 2D): matemática de animação e câmera.
 * Rodam em Node porque esses módulos são puros (sem DOM/Canvas).
 * Executar: npm test -w @harcal/client
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  frameIndexFor,
  frameIndexForAnimation,
  frameSource,
} from "../src/animations/AnimationManager";
import { Camera } from "../src/systems/Camera";

test("animação: frames das 4 direções (parado e andando)", () => {
  // parado: primeiro frame da linha da direção
  assert.equal(frameIndexFor("down", false, 0), 0);
  assert.equal(frameIndexFor("left", false, 0), 3);
  assert.equal(frameIndexFor("right", false, 0), 6);
  assert.equal(frameIndexFor("up", false, 0), 9);
  // andando: cicla 0,1,2 dentro da linha a cada 125 ms
  assert.equal(frameIndexFor("down", true, 0), 0);
  assert.equal(frameIndexFor("down", true, 130), 1);
  assert.equal(frameIndexFor("down", true, 260), 2);
  assert.equal(frameIndexFor("down", true, 390), 0);
  assert.equal(frameIndexFor("up", true, 130), 10);
  // retângulo de origem no spritesheet 3x4
  assert.deepEqual(frameSource(0), { sx: 0, sy: 0 });
  assert.deepEqual(frameSource(10), { sx: 32, sy: 96 });
});

test("animação por catálogo: folhas reais 4×4 (idle fora do ciclo)", () => {
  // Animação "down" da folha real: idle = frame 0; ciclo [1,2,3,2] a 125 ms.
  const down = { frames: [1, 2, 3, 2], frameMs: 125, idleFrame: 0 };
  assert.equal(frameIndexForAnimation(down, "down", false, 0), 0);
  assert.equal(frameIndexForAnimation(down, "down", false, 9999), 0);
  assert.equal(frameIndexForAnimation(down, "down", true, 0), 1);
  assert.equal(frameIndexForAnimation(down, "down", true, 130), 2);
  assert.equal(frameIndexForAnimation(down, "down", true, 260), 3);
  assert.equal(frameIndexForAnimation(down, "down", true, 390), 2);
  assert.equal(frameIndexForAnimation(down, "down", true, 520), 1);
  // "up" da folha real: linha 1 -> idle 4, ciclo [5,6,7,6]
  const up = { frames: [5, 6, 7, 6], frameMs: 125, idleFrame: 4 };
  assert.equal(frameIndexForAnimation(up, "up", false, 0), 4);
  assert.equal(frameIndexForAnimation(up, "up", true, 130), 6);
  // Sem animação no catálogo: convenção legada 3×4.
  assert.equal(frameIndexForAnimation(undefined, "left", false, 0), 3);
  assert.equal(frameIndexForAnimation(undefined, "up", true, 130), 10);
});

test("câmera: segue o alvo e respeita os limites do mapa", () => {
  const cam = new Camera();
  // mapa 1600x1216, tela 800x600: snap no centro do mapa
  cam.snapTo(800, 600, 800, 600, 1600, 1216);
  assert.equal(cam.x, 400);
  assert.equal(cam.y, 300);
  // alvo no canto superior esquerdo: câmera trava em 0,0
  cam.snapTo(10, 10, 800, 600, 1600, 1216);
  assert.equal(cam.x, 0);
  assert.equal(cam.y, 0);
  // alvo no canto inferior direito: trava no limite do mapa
  cam.snapTo(1590, 1200, 800, 600, 1600, 1216);
  assert.equal(cam.x, 800);
  assert.equal(cam.y, 616);
  // follow suaviza em direção ao alvo (não teleporta)
  cam.snapTo(800, 600, 800, 600, 1600, 1216);
  cam.follow(900, 600, 800, 600, 1600, 1216, 16.7);
  assert.ok(cam.x > 400 && cam.x < 500, `follow deve aproximar sem saltar (x=${cam.x})`);
});
