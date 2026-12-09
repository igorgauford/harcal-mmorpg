/**
 * Testes da Etapa 7 (itens e inventário):
 * - lógica pura: empilhamento, capacidade, equipar/desequipar, bônus;
 * - fluxo completo autenticado: matar monstro -> drop -> coleta
 *   negada à distância para outro jogador -> coleta válida ->
 *   inventário PERSISTIDO (reentrar mostra o item) + auditoria
 *   em item_history.
 *
 * Executar: npm test -w @harcal/server
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client as PgClient } from "pg";
import { Client as ColyseusClient, type Room } from "colyseus.js";
import { getItemDef } from "../src/items/catalog";
import {
  BACKPACK_CAPACITY,
  addToInventory,
  removeFromStack,
  equipStack,
  unequipSlot,
  equipmentBonuses,
  countItem,
  type InvStack,
} from "../src/items/inventory";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, "..");
const PORT = 2596;
const BASE = `http://localhost:${PORT}`;
const DATABASE_URL =
  "postgres://harcal:harcal_dev_local@localhost:5432/harcal_test_items";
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
    "SELECT 1 FROM pg_database WHERE datname = 'harcal_test_items'",
  );
  if (rows.length === 0) await admin.query("CREATE DATABASE harcal_test_items OWNER harcal");
  await admin.end();
  const db = new PgClient({ connectionString: DATABASE_URL });
  await db.connect();
  await db.query(
    "DROP TABLE IF EXISTS item_history, character_inventory, characters, refresh_tokens, accounts, schema_migrations CASCADE",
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

// ---------------------------------------------------------------------------
// Lógica pura
// ---------------------------------------------------------------------------

test("inventário puro: empilha, respeita maxStack e a capacidade", () => {
  const pocao = getItemDef("pocao-pequena")!;
  let stacks: InvStack[] = [];
  let r = addToInventory(stacks, pocao, 7);
  stacks = r.stacks;
  assert.equal(r.added, 7);
  assert.equal(stacks.length, 1);
  assert.equal(stacks[0]!.qty, 7);
  r = addToInventory(stacks, pocao, 5); // 7 + 5 = 12 -> pilhas de 10 e 2
  stacks = r.stacks;
  assert.equal(r.added, 5);
  assert.equal(stacks.length, 2);
  assert.equal(countItem(stacks, "pocao-pequena"), 12);

  // Capacidade: enche a mochila com itens não empilháveis.
  const espada = getItemDef("espada-curta")!;
  let full: InvStack[] = [];
  for (let i = 0; i < BACKPACK_CAPACITY; i++) {
    full = addToInventory(full, espada, 1).stacks;
  }
  assert.equal(full.length, BACKPACK_CAPACITY);
  const denied = addToInventory(full, getItemDef("gosma-de-slime")!, 3);
  assert.equal(denied.added, 0, "mochila cheia não aceita nem material empilhável novo");
});

test("inventário puro: equipar troca no slot e soma bônus; desequipar respeita a mochila", () => {
  let stacks: InvStack[] = [];
  stacks = addToInventory(stacks, getItemDef("espada-curta")!, 1).stacks;
  stacks = addToInventory(stacks, getItemDef("espada-de-ferro")!, 1).stacks;
  stacks = addToInventory(stacks, getItemDef("armadura-de-ferro")!, 1).stacks;
  const curta = stacks.find((s) => s.itemId === "espada-curta")!;
  const ferro = stacks.find((s) => s.itemId === "espada-de-ferro")!;

  stacks = equipStack(stacks, curta.rowId)!;
  assert.equal(equipmentBonuses(stacks).attack, 3);
  // Equipar a outra espada: a curta volta para a mochila.
  stacks = equipStack(stacks, ferro.rowId)!;
  assert.equal(equipmentBonuses(stacks).attack, 6);
  assert.equal(stacks.find((s) => s.itemId === "espada-curta")!.equippedSlot, null);

  const armadura = stacks.find((s) => s.itemId === "armadura-de-ferro")!;
  stacks = equipStack(stacks, armadura.rowId)!;
  const bonus = equipmentBonuses(stacks);
  assert.deepEqual(bonus, { attack: 6, defense: 5, maxHp: 10 });

  // Material não equipa.
  const comGosma = addToInventory(stacks, getItemDef("gosma-de-slime")!, 1).stacks;
  const gosma = comGosma.find((s) => s.itemId === "gosma-de-slime")!;
  assert.equal(equipStack(comGosma, gosma.rowId), null);

  // Desequipar funciona com espaço; remoção de pilha valida quantidade.
  stacks = unequipSlot(comGosma, "weapon")!;
  assert.equal(equipmentBonuses(stacks).attack, 0);
  const pocao = addToInventory(stacks, getItemDef("pocao-pequena")!, 3).stacks;
  const pilha = pocao.find((s) => s.itemId === "pocao-pequena")!;
  assert.equal(removeFromStack(pocao, pilha.rowId, 4), null);
  assert.equal(countItem(removeFromStack(pocao, pilha.rowId, 2)!, "pocao-pequena"), 1);
});

// ---------------------------------------------------------------------------
// Fluxo completo com persistência
// ---------------------------------------------------------------------------

test("coleta validada, inventário persistido e auditoria", async () => {
  const email = `itens${Date.now()}@teste.local`;
  const reg = await api("POST", "/auth/register", { email, password: "senha12345" });
  assert.equal(reg.status, 201);
  const token = reg.data.accessToken as string;
  const created = await api("POST", "/characters", { name: "Coletor" }, token);
  assert.equal(created.status, 201);
  const character = created.data;

  const room: Room = await client.joinOrCreate("world_floresta", {
    token,
    characterId: character.id,
  });
  const updates: any[] = [];
  room.onMessage("inventory_update", (m) => updates.push(m));
  await new Promise((r) => setTimeout(r, 600));

  // Mata o slime da clareira (como no teste de combate).
  const slime = () => (room.state as any).monsters.get("slime_verde@12,20#0");
  await waitFor(() => slime()?.alive === true, 12000);
  const fight = setInterval(() => {
    const s = slime();
    const me = (room.state as any).players.get(room.sessionId);
    if (!s || !me) return;
    const dx = s.x - me.x;
    const dy = s.y - me.y;
    const len = Math.hypot(dx, dy) || 1;
    if (s.alive && len > 40) room.send("input", { dx: dx / len, dy: dy / len, seq: 1 });
    else room.send("input", { dx: 0, dy: 0, seq: 1 });
    if (s.alive) room.send("attack", {});
  }, 160);
  const died = await waitFor(() => slime()?.alive === false, 20000);
  clearInterval(fight);
  room.send("input", { dx: 0, dy: 0, seq: 2 });
  assert.ok(died, "slime deve morrer");
  await new Promise((r) => setTimeout(r, 300));

  // Acha o drop de gosma (100%).
  let groundId: string | null = null;
  (room.state as any).groundItems.forEach((item: any, key: string) => {
    if (item.itemId === "gosma-de-slime") groundId = key;
  });
  assert.ok(groundId, "drop de gosma no chão");

  // Outro jogador, LONGE, tenta coletar: servidor recusa.
  // (Ele entra no spawn e anda até a borda oeste para ficar longe
  // de verdade do drop, que cai perto da clareira.)
  const far = await client.joinOrCreate("world_floresta", { name: "Longe" });
  const farSystems: any[] = [];
  far.onMessage("system", (m) => farSystems.push(m));
  await new Promise((r) => setTimeout(r, 300));
  const farWalk = setInterval(() => far.send("input", { dx: -1, dy: 0, seq: 1 }), 60);
  await new Promise((r) => setTimeout(r, 1800));
  clearInterval(farWalk);
  far.send("input", { dx: 0, dy: 0, seq: 2 });
  far.send("pickup", { groundItemId: groundId });
  assert.ok(
    await waitFor(() => farSystems.some((m) => /longe demais/.test(m.text)), 3000),
    "coleta à distância deve ser recusada",
  );
  assert.ok(
    (room.state as any).groundItems.get(groundId),
    "o item continua no chão após a tentativa inválida",
  );
  await far.leave(true);

  // O dono da luta, perto, coleta com sucesso.
  const updatesBefore = updates.length;
  room.send("pickup", { groundItemId: groundId });
  const got = await waitFor(
    () =>
      updates.length > updatesBefore &&
      updates[updates.length - 1].items.some((i: any) => i.itemId === "gosma-de-slime"),
    4000,
  );
  assert.ok(got, "INVENTORY_UPDATE deve trazer a gosma coletada");
  assert.equal((room.state as any).groundItems.get(groundId), undefined);
  await room.leave(true);
  await new Promise((r) => setTimeout(r, 400));

  // Reentrar: o inventário vem do BANCO (persistido).
  const room2: Room = await client.joinOrCreate("world_floresta", {
    token,
    characterId: character.id,
  });
  const updates2: any[] = [];
  room2.onMessage("inventory_update", (m) => updates2.push(m));
  const persisted = await waitFor(
    () =>
      updates2.some((u) => u.items.some((i: any) => i.itemId === "gosma-de-slime")),
    5000,
  );
  assert.ok(persisted, "inventário persistido deve ser recarregado ao entrar");
  await room2.leave(true);

  // Auditoria: item_history tem a coleta com motivo 'pickup'.
  const db = new PgClient({ connectionString: DATABASE_URL });
  await db.connect();
  const { rows } = await db.query(
    "SELECT item_id, qty_delta, reason FROM item_history WHERE character_id = $1",
    [character.id],
  );
  await db.end();
  assert.ok(
    rows.some((r) => r.item_id === "gosma-de-slime" && r.qty_delta > 0 && r.reason === "pickup"),
    `auditoria deve registrar a coleta; veio: ${JSON.stringify(rows)}`,
  );
});
