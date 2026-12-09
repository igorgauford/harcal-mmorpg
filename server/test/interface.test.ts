/**
 * Testes puros da Etapa 11 no servidor: a fração de progresso de XP
 * que alimenta a barra do HUD (calculada no servidor, a partir da
 * curva configurável — o cliente nunca recalcula a curva).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  levelForTotalXp,
  totalXpForLevel,
  xpProgressFraction,
} from "../src/economy/progression";

test("xpProgressFraction: limites do nível 1 (base 100)", () => {
  // Nível 1 vai de 0 a 100 de XP total.
  assert.equal(totalXpForLevel(1, 100), 0);
  assert.equal(totalXpForLevel(2, 100), 100);
  assert.equal(xpProgressFraction(0, 100, 100), 0);
  assert.equal(xpProgressFraction(50, 100, 100), 0.5);
  assert.equal(xpProgressFraction(99, 100, 100), 0.99);
});

test("xpProgressFraction: nível 2 e teto de nível", () => {
  // Nível 2 vai de 100 a 300.
  assert.equal(levelForTotalXp(100, 100, 100), 2);
  assert.equal(xpProgressFraction(100, 100, 100), 0);
  assert.equal(xpProgressFraction(200, 100, 100), 0.5);
  // No nível máximo, a barra fica cheia.
  const xpMax = totalXpForLevel(100, 100);
  assert.equal(xpProgressFraction(xpMax, 100, 100), 1);
  assert.equal(xpProgressFraction(xpMax + 5000, 100, 100), 1);
});

test("xpProgressFraction: nunca sai de 0..1", () => {
  assert.equal(xpProgressFraction(-10, 100, 100), 0);
  const frac = xpProgressFraction(12345, 100, 100);
  assert.ok(frac >= 0 && frac <= 1);
});
