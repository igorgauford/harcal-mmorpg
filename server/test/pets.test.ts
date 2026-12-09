/**
 * Testes da Etapa 8 (pets):
 * - regras puras: curva de XP do pet, evolução, sorteio do ovo;
 * - evolução via serviço (banco): XP alto evolui a espécie;
 * - fluxo completo: ovo no inventário -> chocar -> invocar ->
 *   pet segue o dono -> pet ganha XP em combate -> guardar ->
 *   reentrar e o pet continua lá (persistido e ativo).
 *
 * Executar: npm test -w @harcal/server
 */
import "./test-env-pets";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client as PgClient } from "pg";
import { Client as ColyseusClient, type Room } from "colyseus.js";
import {
  totalXpForPetLevel,
  petLevelForXp,
  resolveSpecies,
  pickHatchSpecies,
} from "../src/pets/pets";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, "..");
const PORT = 2597;
const BASE = `http://localhost:${PORT}`;
const DATABASE_URL =
  "postgres://harcal:harcal_dev_local@localhost:5432/harcal_test_pets";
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
    "SELECT 1 FROM pg_database WHERE datname = 'harcal_test_pets'",
  );
  if (rows.length === 0) await admin.query("CREATE DATABASE harcal_test_pets OWNER harcal");
  await admin.end();
  const db = new PgClient({ connectionString: DATABASE_URL });
  await db.connect();
  await db.query(
    "DROP TABLE IF EXISTS character_pets, item_history, character_inventory, characters, refresh_tokens, accounts, schema_migrations CASCADE",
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

test("regras puras: curva de XP, evolução e sorteio do ovo", () => {
  assert.equal(totalXpForPetLevel(1), 0);
  assert.equal(totalXpForPetLevel(2), 50);
  assert.equal(totalXpForPetLevel(3), 150);
  assert.equal(petLevelForXp(0), 1);
  assert.equal(petLevelForXp(49), 1);
  assert.equal(petLevelForXp(50), 2);
  assert.equal(petLevelForXp(150), 3);
  assert.equal(resolveSpecies("pet_cachorro", 4), "pet_cachorro");
  assert.equal(resolveSpecies("pet_cachorro", 5), "pet_lobinho");
  assert.equal(resolveSpecies("pet_gato", 5), "pet_tigrinho");
  assert.equal(resolveSpecies("pet_papagaio", 5), "pet_papagaio");
  assert.equal(resolveSpecies("pet_papagaio", 6), "pet_coruja");
  // Pesos: comuns (pet_cachorro, pet_gato) peso 3; raro (pet_papagaio) peso 1 -> 7 entradas.
  assert.equal(pickHatchSpecies(() => 0).id, "pet_cachorro");
  assert.equal(pickHatchSpecies(() => 0.99).id, "pet_papagaio");
});

test("serviço: XP alto evolui a espécie no banco", async () => {
  const email = `pets${Date.now()}@teste.local`;
  const reg = await api("POST", "/auth/register", { email, password: "senha12345" });
  const token = reg.data.accessToken as string;
  const created = await api("POST", "/characters", { name: "Treinador" }, token);
  const character = created.data;
  const svc = await import("../src/pets/service");
  const pet = await svc.createPet(character.id, "pet_cachorro");
  assert.equal(pet.level, 1);
  const evolved = await svc.addPetXp(pet.id, 500); // nível 5 -> evolui
  assert.ok(evolved);
  assert.equal(evolved.level, 5);
  assert.equal(evolved.speciesId, "pet_lobinho");
  const listed = await svc.listPets(character.id);
  assert.equal(listed.length, 1);
  // Um único ativo por personagem.
  const pet2 = await svc.createPet(character.id, "pet_gato");
  await svc.setActivePet(character.id, pet.id);
  await svc.setActivePet(character.id, pet2.id);
  const after2 = await svc.listPets(character.id);
  assert.equal(after2.filter((p) => p.active).length, 1);
  assert.equal(after2.find((p) => p.active)?.id, pet2.id);
});

test("fluxo completo: chocar, invocar, seguir, XP, guardar e persistir", async () => {
  const email = `fluxo${Date.now()}@teste.local`;
  const reg = await api("POST", "/auth/register", { email, password: "senha12345" });
  const token = reg.data.accessToken as string;
  const created = await api("POST", "/characters", { name: "Domador" }, token);
  const character = created.data;

  // Dá um ovo misterioso direto no inventário persistido.
  const db = new PgClient({ connectionString: DATABASE_URL });
  await db.connect();
  await db.query(
    "INSERT INTO character_inventory (character_id, item_id, qty) VALUES ($1, 'ovo-misterioso', 1)",
    [character.id],
  );
  await db.end();

  const room: Room = await client.joinOrCreate("world_floresta", {
    token,
    characterId: character.id,
  });
  const invUpdates: any[] = [];
  const petUpdates: any[] = [];
  room.onMessage("inventory_update", (m) => invUpdates.push(m));
  room.onMessage("pets_update", (m) => petUpdates.push(m));
  const gotInv = await waitFor(
    () =>
      invUpdates.some((u) => u.items.some((i: any) => i.itemId === "ovo-misterioso")),
    5000,
  );
  assert.ok(gotInv, "ovo deve aparecer no inventário carregado");
  const egg = invUpdates
    .flatMap((u) => u.items)
    .find((i: any) => i.itemId === "ovo-misterioso");

  // Choca o ovo.
  room.send("use_item", { rowId: egg.rowId });
  const hatched = await waitFor(
    () => petUpdates.some((u) => u.pets.length === 1),
    5000,
  );
  assert.ok(hatched, "PETS_UPDATE deve listar o pet chocado");
  const pet = petUpdates[petUpdates.length - 1].pets[0];
  assert.ok(["pet_cachorro", "pet_gato", "pet_papagaio"].includes(pet.speciesId));
  assert.equal(pet.active, false);

  // Invoca: a entidade aparece no estado e SEGUE o dono.
  room.send("pet_summon", { petId: pet.id });
  const summoned = await waitFor(
    () => (room.state as any).pets.get(pet.id) !== undefined,
    5000,
  );
  assert.ok(summoned, "entidade do pet deve existir no estado");
  const petEntity = () => (room.state as any).pets.get(pet.id);
  const x0 = petEntity().x as number;
  const walk = setInterval(() => room.send("input", { dx: 1, dy: 0, seq: 1 }), 60);
  await new Promise((r) => setTimeout(r, 2000));
  clearInterval(walk);
  room.send("input", { dx: 0, dy: 0, seq: 2 });
  const me = (room.state as any).players.get(room.sessionId);
  const distAfter = Math.hypot(petEntity().x - me.x, petEntity().y - me.y);
  assert.ok(petEntity().x > x0 + 60, `pet deve acompanhar o dono (x ${x0} -> ${petEntity().x})`);
  assert.ok(distAfter < 140, `pet deve ficar perto do dono (dist ${distAfter.toFixed(0)})`);

  // Pet ganha XP quando o dono mata um monstro.
  const slime = () => (room.state as any).monsters.get("slime_verde@12,20#0");
  await waitFor(() => slime()?.alive === true, 12000);
  const fight = setInterval(() => {
    const s = slime();
    const mine = (room.state as any).players.get(room.sessionId);
    if (!s || !mine) return;
    const dx = s.x - mine.x;
    const dy = s.y - mine.y;
    const len = Math.hypot(dx, dy) || 1;
    if (s.alive && len > 40) room.send("input", { dx: dx / len, dy: dy / len, seq: 3 });
    else room.send("input", { dx: 0, dy: 0, seq: 3 });
    if (s.alive) room.send("attack", {});
  }, 160);
  const petXp = await waitFor(
    () =>
      petUpdates.some((u) => u.pets.some((p: any) => p.id === pet.id && p.xp >= 12)),
    20000,
  );
  clearInterval(fight);
  room.send("input", { dx: 0, dy: 0, seq: 4 });
  assert.ok(petXp, "pet ativo deve ganhar XP da morte do monstro");

  // Guardar: a entidade some.
  room.send("pet_dismiss", {});
  const dismissed = await waitFor(
    () => (room.state as any).pets.get(pet.id) === undefined,
    5000,
  );
  assert.ok(dismissed, "pet guardado some do mundo");

  // Reinvoca e sai: ao reentrar, o pet ativo reaparece (persistido).
  room.send("pet_summon", { petId: pet.id });
  await waitFor(() => (room.state as any).pets.get(pet.id) !== undefined, 5000);
  await room.leave(true);
  await new Promise((r) => setTimeout(r, 300));
  const room2: Room = await client.joinOrCreate("world_floresta", {
    token,
    characterId: character.id,
  });
  const petUpdates2: any[] = [];
  room2.onMessage("pets_update", (m) => petUpdates2.push(m));
  const persisted = await waitFor(
    () =>
      petUpdates2.some((u) =>
        u.pets.some((p: any) => p.id === pet.id && p.active === true),
      ) && (room2.state as any).pets.get(pet.id) !== undefined,
    6000,
  );
  assert.ok(persisted, "pet ativo deve ser recarregado e reaparecer ao entrar");
  await room2.leave(true);
});
