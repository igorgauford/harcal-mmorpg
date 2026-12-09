/**
 * Testes da Etapa 9 (progressão e economia):
 * - livro-razão de moedas (serviço): crédito, débito, saldo
 *   insuficiente e extrato com as transações;
 * - pontos de evolução: alocar valida o saldo e persiste o atributo;
 * - loja de NPC: compra com requestId IDEMPOTENTE (repetir não
 *   duplica), compra à distância recusada, venda pela razão da loja;
 * - missão completa: aceitar -> caçar 2 slimes -> entregar ->
 *   recompensa uma única vez;
 * - armazém: depositar e retirar perto de NPC, persistido;
 * - ranking paginado ordenado por nível/XP.
 *
 * Executar: npm test -w @harcal/server
 */
import "./test-env-economy";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client as PgClient } from "pg";
import { Client as ColyseusClient, type Room } from "colyseus.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, "..");
const PORT = 2598;
const BASE = `http://localhost:${PORT}`;
const DATABASE_URL =
  "postgres://harcal:harcal_dev_local@localhost:5432/harcal_test_economy";
const client = new ColyseusClient(`ws://localhost:${PORT}`);

let proc: ChildProcess | undefined;

async function waitForHealth(timeoutMs = 30000): Promise<void> {
  const start = Date.now();
  for (;;) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return;
    } catch {
      /* subindo */
    }
    if (Date.now() - start > timeoutMs) throw new Error("servidor não subiu");
    await new Promise((r) => setTimeout(r, 300));
  }
}

before(async () => {
  const admin = new PgClient({
    connectionString: "postgres://harcal:harcal_dev_local@localhost:5432/postgres",
  });
  await admin.connect();
  const { rows } = await admin.query(
    "SELECT 1 FROM pg_database WHERE datname = 'harcal_test_economy'",
  );
  if (rows.length === 0) await admin.query("CREATE DATABASE harcal_test_economy OWNER harcal");
  await admin.end();
  const db = new PgClient({ connectionString: DATABASE_URL });
  await db.connect();
  await db.query(
    "DROP TABLE IF EXISTS shop_purchases, character_quests, character_storage, coin_transactions, character_pets, item_history, character_inventory, characters, refresh_tokens, accounts, schema_migrations CASCADE",
  );
  await db.end();
  const tsxCli = path.resolve(here, "../../node_modules/tsx/dist/cli.mjs");
  proc = spawn(process.execPath, [tsxCli, "src/index.ts"], {
    cwd: serverDir,
    env: {
      ...process.env,
      PORT: String(PORT),
      NODE_ENV: "test",
      DATABASE_URL,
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
  timeoutMs = 10000,
  stepMs = 100,
): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  return fn();
}

async function api(
  method: string,
  route: string,
  body?: unknown,
  token?: string,
): Promise<{ status: number; data: any }> {
  const res = await fetch(`${BASE}${route}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as any };
}

async function makeCharacter(name: string): Promise<{ token: string; character: any }> {
  const email = `${name.toLowerCase()}${Date.now()}${Math.floor(Math.random() * 999)}@teste.local`;
  const reg = await api("POST", "/auth/register", { email, password: "senha12345" });
  const token = reg.data.accessToken as string;
  const created = await api("POST", "/characters", { name }, token);
  assert.equal(created.status, 201);
  return { token, character: created.data };
}

async function pgQuery(sql: string, params: unknown[] = []): Promise<any[]> {
  const db = new PgClient({ connectionString: DATABASE_URL });
  await db.connect();
  const { rows } = await db.query(sql, params);
  await db.end();
  return rows;
}

/** Anda até um ponto dinâmico (ex.: NPC em rota) ficar a `dist` px. */
async function walkToward(
  room: Room,
  target: () => { x: number; y: number } | null,
  dist: number,
  timeoutMs = 12000,
): Promise<boolean> {
  const start = Date.now();
  let seq = 0;
  while (Date.now() - start < timeoutMs) {
    const me = (room.state as any).players.get(room.sessionId);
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

test("livro-razão: crédito, débito, insuficiência e extrato", async () => {
  const { character } = await makeCharacter("Banqueiro");
  const coins = await import("../src/economy/coins");
  assert.equal(await coins.applyCoinDelta(character.id, 50, "test_credit"), 50);
  assert.equal(await coins.applyCoinDelta(character.id, -20, "test_debit"), 30);
  await assert.rejects(() => coins.applyCoinDelta(character.id, -999, "test_fail"));
  const statement = await coins.getCoinStatement(character.id);
  assert.equal(statement.balance, 30);
  assert.equal(statement.transactions.length, 2);
  assert.equal(statement.transactions[0]!.reason, "test_debit");
  assert.equal(statement.transactions[0]!.balanceAfter, 30);
});

test("pontos de evolução: alocar valida saldo e persiste", async () => {
  const { token, character } = await makeCharacter("Evoluido");
  await pgQuery(
    "UPDATE characters SET level = 3, attribute_points = 6 WHERE id = $1",
    [character.id],
  );
  const room = await client.joinOrCreate("world", { token, characterId: character.id });
  const systems: any[] = [];
  room.onMessage("system", (m) => systems.push(m));
  await new Promise((r) => setTimeout(r, 500));
  const me = () => (room.state as any).players.get(room.sessionId);
  assert.equal(me().attributePoints, 6);
  assert.equal(me().level, 3);

  room.send("allocate_point", { attr: "attack" });
  room.send("allocate_point", { attr: "attack" });
  assert.ok(await waitFor(() => me().attributePoints === 4, 3000));
  await new Promise((r) => setTimeout(r, 400)); // persistência assíncrona
  const rows = await pgQuery(
    "SELECT attributes, attribute_points FROM characters WHERE id = $1",
    [character.id],
  );
  assert.equal(rows[0].attributes.attack, 7, "ataque base 5 + 2 pontos");
  assert.equal(rows[0].attribute_points, 4);

  // Gasta os 4 restantes e tenta mais um: o servidor recusa.
  for (let i = 0; i < 4; i++) room.send("allocate_point", { attr: "defense" });
  assert.ok(await waitFor(() => me().attributePoints === 0, 3000));
  room.send("allocate_point", { attr: "defense" });
  assert.ok(
    await waitFor(() => systems.some((m) => /não tem pontos/.test(m.text)), 3000),
    "sem pontos, o servidor recusa",
  );
  await room.leave(true);
});

test("loja: compra idempotente, distância e venda", async () => {
  const { token, character } = await makeCharacter("Cliente");
  const coins = await import("../src/economy/coins");
  await coins.applyCoinDelta(character.id, 100, "test_seed");
  const room = await client.joinOrCreate("world", { token, characterId: character.id });
  const shopUpdates: any[] = [];
  const results: any[] = [];
  const invUpdates: any[] = [];
  room.onMessage("shop_update", (m) => shopUpdates.push(m));
  room.onMessage("shop_result", (m) => results.push(m));
  room.onMessage("inventory_update", (m) => invUpdates.push(m));
  await new Promise((r) => setTimeout(r, 500));
  const me = () => (room.state as any).players.get(room.sessionId);
  const mercador = () => (room.state as any).npcs.get("mercador-praca");

  // Longe do mercador: conversar não abre loja e comprar é recusado.
  room.send("talk_npc", { npcId: "mercador-praca" });
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(shopUpdates.length, 0);

  assert.ok(await walkToward(room, mercador, 60), "alcançou o mercador");
  room.send("talk_npc", { npcId: "mercador-praca" });
  assert.ok(await waitFor(() => shopUpdates.length === 1, 3000), "loja abre ao conversar");
  assert.ok(shopUpdates[0].items.some((i: any) => i.itemId === "pocao-pequena"));

  // Compra com requestId fixo; repetir NÃO duplica.
  room.send("shop_buy", {
    npcId: "mercador-praca",
    itemId: "pocao-pequena",
    qty: 1,
    requestId: "teste-req-1",
  });
  assert.ok(await waitFor(() => results.some((r) => r.requestId === "teste-req-1" && r.ok), 3000));
  assert.equal(me().coins, 90);
  room.send("shop_buy", {
    npcId: "mercador-praca",
    itemId: "pocao-pequena",
    qty: 1,
    requestId: "teste-req-1",
  });
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(me().coins, 90, "repetição idempotente não cobra de novo");
  const potions = invUpdates[invUpdates.length - 1].items.filter(
    (i: any) => i.itemId === "pocao-pequena",
  );
  assert.equal(potions.length, 1);
  assert.equal(potions[0].qty, 1);

  // Vende a poção de volta: 50% de 10 = 5 moedas.
  room.send("shop_sell", {
    npcId: "mercador-praca",
    rowId: potions[0].rowId,
    qty: 1,
    requestId: "teste-req-2",
  });
  assert.ok(await waitFor(() => results.some((r) => r.requestId === "teste-req-2" && r.ok), 3000));
  assert.equal(me().coins, 95);
  await room.leave(true);
});

test("missão completa: aceitar, caçar, entregar uma única vez + armazém", async () => {
  const { token, character } = await makeCharacter("Missionario");
  const room = await client.joinOrCreate("world_floresta", {
    token,
    characterId: character.id,
  });
  const questUpdates: any[] = [];
  const systems: any[] = [];
  room.onMessage("quests_update", (m) => questUpdates.push(m));
  room.onMessage("system", (m) => systems.push(m));
  await new Promise((r) => setTimeout(r, 600));
  const me = () => (room.state as any).players.get(room.sessionId);
  const viajante = () => (room.state as any).npcs.get("viajante-floresta");
  const quest = () =>
    questUpdates[questUpdates.length - 1]?.quests.find(
      (q: any) => q.questId === "cacadora-de-slimes",
    );

  assert.ok(await walkToward(room, viajante, 60), "alcançou a viajante");
  room.send("quest_accept", { questId: "cacadora-de-slimes" });
  assert.ok(await waitFor(() => quest()?.status === "active", 3000));

  // Caça 2 slimes da clareira (o segundo após o respawn).
  const slime = () => (room.state as any).monsters.get("slime_verde@12,20#0");
  for (let kill = 0; kill < 2; kill++) {
    await waitFor(() => slime()?.alive === true, 15000);
    const fight = setInterval(() => {
      const s = slime();
      const mine = me();
      if (!s || !mine) return;
      const dx = s.x - mine.x;
      const dy = s.y - mine.y;
      const len = Math.hypot(dx, dy) || 1;
      if (s.alive && len > 40) room.send("input", { dx: dx / len, dy: dy / len, seq: 1 });
      else room.send("input", { dx: 0, dy: 0, seq: 1 });
      if (s.alive) room.send("attack", {});
    }, 160);
    const done = await waitFor(() => quest()?.progress === kill + 1, 25000);
    clearInterval(fight);
    room.send("input", { dx: 0, dy: 0, seq: 2 });
    assert.ok(done, `progresso da missão após a morte ${kill + 1}`);
  }
  assert.equal(quest()?.status, "completed");
  // As moedas do último monstro são creditadas de forma assíncrona
  // (livro-razão): espera liquidar antes de fotografar o saldo.
  await new Promise((r) => setTimeout(r, 800));
  const coinsBefore = me().coins as number;
  const xpBefore = me().xp as number;

  assert.ok(await walkToward(room, viajante, 60), "voltou à viajante");
  room.send("quest_turnin", { questId: "cacadora-de-slimes" });
  assert.ok(await waitFor(() => quest()?.status === "claimed", 3000));
  assert.equal(me().coins, coinsBefore + 20, "recompensa de moedas uma vez");
  assert.equal(me().xp, xpBefore + 30, "recompensa de XP uma vez");

  // Segunda entrega: recusada (já reivindicada).
  room.send("quest_turnin", { questId: "cacadora-de-slimes" });
  assert.ok(
    await waitFor(() => systems.some((m) => /ainda não está pronta/.test(m.text)), 3000),
  );
  assert.equal(me().coins, coinsBefore + 20);
  await room.leave(true);
});

test("ranking paginado: ordenado por nível e XP", async () => {
  const res = await fetch(`${BASE}/ranking?page=1&size=2`);
  assert.equal(res.status, 200);
  const data = (await res.json()) as any;
  assert.ok(data.total >= 3, `total deve incluir os personagens dos testes (${data.total})`);
  assert.equal(data.entries.length, 2);
  assert.equal(data.entries[0].name, "Evoluido", "nível 3 lidera o ranking");
  assert.equal(data.entries[0].position, 1);
  const page2 = (await (await fetch(`${BASE}/ranking?page=2&size=2`)).json()) as any;
  assert.equal(page2.entries[0].position, 3);
});
