/**
 * Testes de integração da Etapa 6 (monstros e combate):
 * - monstros do catálogo nascem nos pontos do mapa, vivos;
 * - regras puras de dano/nível (unidades);
 * - cooldown de ataque imposto pelo servidor (rajada não multiplica dano);
 * - luta completa: dano, morte do monstro, XP/moedas e drop no chão;
 * - morte do jogador: respawn na praça (portal do servidor + aviso).
 *
 * Executar: npm test -w @harcal/server
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client as ColyseusClient, type Room } from "colyseus.js";
import {
  rollDamage,
  levelForTotalXp,
  totalXpForLevel,
  derivedStats,
} from "../src/combat/combat";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, "..");
const PORT = 2595;
const client = new ColyseusClient(`ws://localhost:${PORT}`);

let proc: ChildProcess | undefined;

async function waitForHealth(timeoutMs = 30000): Promise<void> {
  const start = Date.now();
  for (;;) {
    try {
      const res = await fetch(`http://localhost:${PORT}/health`);
      if (res.ok) return;
    } catch {
      /* subindo */
    }
    if (Date.now() - start > timeoutMs) throw new Error("servidor não subiu");
    await new Promise((r) => setTimeout(r, 300));
  }
}

before(async () => {
  const tsxCli = path.resolve(here, "../../node_modules/tsx/dist/cli.mjs");
  proc = spawn(process.execPath, [tsxCli, "src/index.ts"], {
    cwd: serverDir,
    env: {
      ...process.env,
      PORT: String(PORT),
      NODE_ENV: "test",
      DATABASE_URL: "postgres://harcal:harcal_dev_local@localhost:5432/harcal_test",
      JWT_SECRET: "segredo-de-teste",
    },
    stdio: "pipe",
  });
  proc.stderr?.on("data", (d) => process.stderr.write(`[server] ${d}`));
  await waitForHealth();
});

after(() => {
  proc?.kill("SIGTERM");
});

async function waitFor(
  fn: () => boolean,
  timeoutMs = 8000,
  stepMs = 100,
): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  return fn();
}

function ownPlayer(room: Room): any {
  return (room.state as any).players.get(room.sessionId);
}

function monsterById(room: Room, id: string): any {
  return (room.state as any).monsters.get(id);
}

/** Anda em direção a um ponto até ficar a `dist` px dele. */
async function walkToward(
  room: Room,
  target: () => { x: number; y: number } | null,
  dist: number,
  timeoutMs = 9000,
): Promise<boolean> {
  const start = Date.now();
  let seq = 0;
  while (Date.now() - start < timeoutMs) {
    const me = ownPlayer(room);
    const t = target();
    if (!me || !t) return false;
    const dx = t.x - me.x;
    const dy = t.y - me.y;
    if (Math.hypot(dx, dy) <= dist) {
      room.send("input", { dx: 0, dy: 0, seq: ++seq });
      return true;
    }
    const len = Math.hypot(dx, dy);
    room.send("input", { dx: dx / len, dy: dy / len, seq: ++seq });
    await new Promise((r) => setTimeout(r, 90));
  }
  room.send("input", { dx: 0, dy: 0, seq: 9999 });
  return false;
}

test("regras puras: dano mínimo, curva de nível e atributos derivados", () => {
  assert.equal(rollDamage(1, 999, () => 0.5), 1, "dano nunca é menor que 1");
  const high = rollDamage(5, 0, () => 0.999);
  const low = rollDamage(5, 0, () => 0);
  assert.ok(high <= 6 && low >= 4, `variação de ±20% (${low}..${high})`);
  assert.equal(totalXpForLevel(1), 0);
  assert.equal(totalXpForLevel(2), 100);
  assert.equal(totalXpForLevel(3), 300);
  assert.equal(levelForTotalXp(0), 1);
  assert.equal(levelForTotalXp(99), 1);
  assert.equal(levelForTotalXp(100), 2);
  assert.equal(levelForTotalXp(300), 3);
  const stats = derivedStats({ attack: 5, defense: 2, maxHp: 30 }, 3);
  assert.deepEqual(stats, { attack: 7, defense: 3, maxHp: 40 });
});

test("monstros nascem nos pontos do mapa, vivos e com vida cheia", async () => {
  const room = await client.joinOrCreate("world_floresta", { name: "Observador" });
  await new Promise((r) => setTimeout(r, 400));
  const monsters: any = (room.state as any).monsters;
  assert.ok(monsters.size >= 4, `esperava >= 4 monstros, veio ${monsters.size}`);
  const slime = monsterById(room, "slime_verde@12,20#0");
  assert.ok(slime, "slime da clareira existe");
  assert.equal(slime.alive, true);
  assert.equal(slime.hp, slime.maxHp);
  assert.equal(slime.maxHp, 20);
  await room.leave(true);
});

test("cooldown do servidor: rajada de ataques causa no máximo UM golpe", async () => {
  const room = await client.joinOrCreate("world_floresta", { name: "Apressado" });
  await new Promise((r) => setTimeout(r, 300));
  const slime = () => monsterById(room, "slime_verde@12,20#0");
  const reached = await walkToward(room, () => slime(), 45);
  assert.ok(reached, "jogador alcançou o slime");
  const hpBefore = slime().hp as number;
  for (let i = 0; i < 20; i++) room.send("attack", {});
  await new Promise((r) => setTimeout(r, 700));
  const drop = hpBefore - (slime().hp as number);
  assert.ok(drop >= 1, `pelo menos um golpe deve acertar (dano ${drop})`);
  assert.ok(drop <= 6, `cooldown deve barrar a rajada: dano ${drop} > 6 (um golpe máx.)`);
  await room.leave(true);
});

test("luta completa: matar o slime dá XP, moedas e drop no chão", async () => {
  const room = await client.joinOrCreate("world_floresta", { name: "Cacador" });
  await new Promise((r) => setTimeout(r, 300));
  const slime = () => monsterById(room, "slime_verde@12,20#0");
  // Se o slime estiver morto do teste anterior, espera o respawn (8s).
  await waitFor(() => slime()?.alive === true, 12000);
  const fight = setInterval(() => {
    const s = slime();
    const me = ownPlayer(room);
    if (!s || !me) return;
    const dx = s.x - me.x;
    const dy = s.y - me.y;
    const len = Math.hypot(dx, dy) || 1;
    if (s.alive && len > 40) {
      room.send("input", { dx: dx / len, dy: dy / len, seq: 1 });
    } else {
      room.send("input", { dx: 0, dy: 0, seq: 1 });
    }
    if (s.alive) room.send("attack", {});
  }, 160);
  const died = await waitFor(() => slime()?.alive === false, 20000);
  clearInterval(fight);
  room.send("input", { dx: 0, dy: 0, seq: 2 });
  assert.ok(died, "o slime deve morrer sob os ataques");
  await new Promise((r) => setTimeout(r, 300));
  const me = ownPlayer(room);
  assert.ok(me.xp >= 12, `XP do slime creditado (xp=${me.xp})`);
  assert.ok(me.coins >= 1, `moedas creditadas (coins=${me.coins})`);
  const items: any = (room.state as any).groundItems;
  let foundGosma = false;
  items.forEach((item: any) => {
    if (item.itemId === "gosma-de-slime") foundGosma = true;
  });
  assert.ok(foundGosma, "drop 'gosma-de-slime' (100%) deve estar no chão");
  await room.leave(true);
});

test("morte do jogador: servidor manda respawn na praça", async () => {
  const room = await client.joinOrCreate("world_caverna", { name: "Vitima" });
  await new Promise((r) => setTimeout(r, 300));
  let portalMsg: any = null;
  let systemMsg: any = null;
  room.onMessage("portal", (m) => {
    portalMsg = m;
  });
  room.onMessage("system", (m) => {
    systemMsg = m;
  });
  // O esqueleto perto do spawn da caverna é forte (atk 12): ficar
  // parado no aggro dele deve matar o jogador de nível 1.
  const died = await waitFor(() => portalMsg !== null, 25000);
  assert.ok(died, "o servidor deve ordenar o respawn (portal) após a morte");
  assert.equal(portalMsg.toMap, "praca");
  assert.ok(systemMsg && /derrotado/.test(systemMsg.text));
  await room.leave(true);
});
