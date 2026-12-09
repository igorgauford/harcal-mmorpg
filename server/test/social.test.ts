import "./test-env-social";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client, type Room } from "colyseus.js";
import { Client as PgClient } from "pg";

/**
 * Testes de integração da Etapa 10 (social): chat local/global/
 * privado com rate limit e bloqueio, comandos de moderação por ROLE,
 * amigos/clãs/perfil/denúncia via HTTP e party entre mapas.
 */
const PORT = 2599;
const BASE = `http://localhost:${PORT}`;
const WS = `ws://localhost:${PORT}`;
const DATABASE_URL =
  "postgres://harcal:harcal_dev_local@localhost:5432/harcal_test_social";

const here = path.dirname(fileURLToPath(import.meta.url));
let server: ChildProcess | undefined;

async function waitForHealth(timeoutMs = 30000): Promise<void> {
  const start = Date.now();
  for (;;) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return;
    } catch {
      /* ainda subindo */
    }
    if (Date.now() - start > timeoutMs) throw new Error("servidor não subiu");
    await new Promise((r) => setTimeout(r, 300));
  }
}

const sleep = (ms: number): Promise<void> =>
  new Promise((r) => setTimeout(r, ms));

before(async () => {
  const admin = new PgClient({
    connectionString: "postgres://harcal:harcal_dev_local@localhost:5432/postgres",
  });
  await admin.connect();
  const { rows } = await admin.query(
    "SELECT 1 FROM pg_database WHERE datname = 'harcal_test_social'",
  );
  if (rows.length === 0) await admin.query("CREATE DATABASE harcal_test_social OWNER harcal");
  await admin.end();
  const db = new PgClient({ connectionString: DATABASE_URL });
  await db.connect();
  await db.query(
    `DROP TABLE IF EXISTS reports, blocks, clan_members, clans, friendships,
       character_quests, shop_purchases, character_storage, coin_transactions,
       character_pets, character_inventory, item_history, characters,
       refresh_tokens, accounts, schema_migrations CASCADE`,
  );
  await db.end();

  const tsx = path.resolve(here, "../../node_modules/tsx/dist/cli.mjs");
  server = spawn(process.execPath, [tsx, "src/index.ts"], {
    cwd: path.resolve(here, ".."),
    env: {
      ...process.env,
      PORT: String(PORT),
      DATABASE_URL,
      JWT_SECRET: "segredo-de-teste",
      NODE_ENV: "test",
      LOG_LEVEL: "error",
    },
    stdio: "ignore",
  });
  await waitForHealth();
});

after(async () => {
  server?.kill("SIGTERM");
  await sleep(300);
});

async function api(
  method: string,
  route: string,
  token?: string,
  body?: unknown,
): Promise<{ status: number; data: any }> {
  const res = await fetch(`${BASE}${route}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  return { status: res.status, data };
}

let seq = 0;
async function makeAccount(
  charName: string,
): Promise<{ token: string; characterId: string; accountId: string }> {
  seq += 1;
  const email = `social${seq}-${Date.now()}@teste.local`;
  const reg = await api("POST", "/auth/register", undefined, {
    email,
    password: "senha-teste-123",
  });
  assert.equal(reg.status, 201, JSON.stringify(reg.data));
  const token = reg.data.accessToken as string;
  const created = await api("POST", "/characters", token, {
    name: charName,
    appearance: "hero_male",
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const me = await api("GET", "/auth/me", token);
  return { token, characterId: created.data.id, accountId: me.data.id };
}

interface ChatCollector {
  room: Room;
  chats: Array<{ channel: string; from: string; text: string }>;
  systems: string[];
  partyUpdates: any[];
  partyInvites: any[];
  left: boolean;
}

function collect(room: Room): ChatCollector {
  const c: ChatCollector = {
    room,
    chats: [],
    systems: [],
    partyUpdates: [],
    partyInvites: [],
    left: false,
  };
  room.onMessage("chat", (m: any) => c.chats.push(m));
  room.onMessage("system", (m: any) => c.systems.push(m.text));
  room.onMessage("party_update", (m: any) => c.partyUpdates.push(m));
  room.onMessage("party_invited", (m: any) => c.partyInvites.push(m));
  room.onLeave(() => {
    c.left = true;
  });
  return c;
}

async function joinGuest(name: string, roomName = "world"): Promise<ChatCollector> {
  const client = new Client(WS);
  const room = await client.joinOrCreate(roomName, { name });
  return collect(room);
}

async function joinAuthed(
  acc: { token: string; characterId: string },
  roomName = "world",
): Promise<ChatCollector> {
  const client = new Client(WS);
  const room = await client.joinOrCreate(roomName, {
    token: acc.token,
    characterId: acc.characterId,
  });
  return collect(room);
}

test("chat: local fica no mapa, global atravessa, privado é direto", async () => {
  const a = await joinGuest("LocalA");
  const b = await joinGuest("LocalB");
  const c = await joinGuest("LongeC", "world_floresta");
  try {
    a.room.send("chat_send", { channel: "local", text: "oi pessoal" });
    await sleep(500);
    assert.ok(
      b.chats.some((m) => m.channel === "local" && m.from === "LocalA"),
      "B recebe o local",
    );
    assert.ok(
      !c.chats.some((m) => m.text === "oi pessoal"),
      "C (outro mapa) não recebe o local",
    );

    await sleep(600);
    a.room.send("chat_send", { channel: "global", text: "oi mundo" });
    await sleep(500);
    assert.ok(c.chats.some((m) => m.channel === "global" && m.text === "oi mundo"));

    await sleep(600);
    a.room.send("chat_send", { channel: "private", text: "segredo", to: "LocalB" });
    await sleep(500);
    assert.ok(
      b.chats.some((m) => m.channel === "private" && m.text === "segredo"),
      "B recebe o privado",
    );
    assert.ok(!c.chats.some((m) => m.text === "segredo"), "C não vê o privado");
  } finally {
    a.room.leave();
    b.room.leave();
    c.room.leave();
  }
});

test("chat: rate limit anti-spam derruba a rajada", async () => {
  const a = await joinGuest("SpamA");
  const b = await joinGuest("SpamB");
  try {
    for (let i = 0; i < 6; i += 1) {
      a.room.send("chat_send", { channel: "local", text: `spam ${i}` });
    }
    await sleep(700);
    const delivered = b.chats.filter((m) => m.text.startsWith("spam"));
    assert.ok(delivered.length <= 1, `rajada entregue: ${delivered.length}`);
    assert.ok(
      a.systems.some((t) => /rápido demais/.test(t)),
      "remetente avisado do limite",
    );
  } finally {
    a.room.leave();
    b.room.leave();
  }
});

test("amigos, perfil público, denúncia e clãs via HTTP", async () => {
  const um = await makeAccount("AmigoUm");
  const dois = await makeAccount("AmigoDois");

  const req = await api("POST", "/social/friends/request", um.token, {
    name: "AmigoDois",
  });
  assert.equal(req.status, 201);
  const listDois = await api("GET", "/social/friends", dois.token);
  const pending = (listDois.data as any[]).find((f) => f.name === "AmigoUm");
  assert.equal(pending?.status, "pending");
  assert.equal(pending?.direction, "received");
  const resp = await api("POST", "/social/friends/respond", dois.token, {
    name: "AmigoUm",
    accept: true,
  });
  assert.equal(resp.status, 200);
  const listUm = await api("GET", "/social/friends", um.token);
  assert.equal(
    (listUm.data as any[]).find((f) => f.name === "AmigoDois")?.status,
    "accepted",
  );

  // Perfil público: sem login, sem e-mail.
  const profile = await api("GET", "/social/profile/AmigoUm");
  assert.equal(profile.status, 200);
  assert.equal(profile.data.name, "AmigoUm");
  assert.ok(!("email" in profile.data), "perfil não expõe e-mail");
  assert.equal(profile.data.online, false);

  // Denúncia registrada.
  const report = await api("POST", "/social/report", um.token, {
    name: "AmigoDois",
    reason: "spam no chat",
  });
  assert.equal(report.status, 201);
  const db = new PgClient({ connectionString: DATABASE_URL });
  await db.connect();
  const { rows } = await db.query("SELECT COUNT(*)::int AS n FROM reports");
  assert.equal(rows[0].n, 1);
  await db.end();

  // Clã: criar, duplicar falha, entrar, listar, sair.
  const clan = await api("POST", "/social/clans", um.token, { name: "Lobos" });
  assert.equal(clan.status, 201);
  const dup = await api("POST", "/social/clans", dois.token, { name: "Lobos" });
  assert.notEqual(dup.status, 201, "nome de clã é único");
  const join = await api("POST", "/social/clans/join", dois.token, { name: "Lobos" });
  assert.equal(join.status, 200);
  const clans = await api("GET", "/social/clans", um.token);
  assert.equal(
    (clans.data as any[]).find((c) => c.name === "Lobos")?.members,
    2,
  );
  const leave = await api("POST", "/social/clans/leave", undefined, undefined);
  assert.equal(leave.status, 401, "sem token não usa rota social");
  const leave2 = await api("POST", "/social/clans/leave", dois.token);
  assert.equal(leave2.status, 200);
});

test("bloqueio impede chat privado", async () => {
  const um = await makeAccount("BloqueUm");
  const dois = await makeAccount("BloqueDois");
  const block = await api("POST", "/social/block", dois.token, { name: "BloqueUm" });
  assert.equal(block.status, 201);

  const a = await joinAuthed(um);
  const b = await joinAuthed(dois);
  try {
    await sleep(300);
    a.room.send("chat_send", {
      channel: "private",
      text: "não deveria chegar",
      to: "BloqueDois",
    });
    await sleep(600);
    assert.ok(
      !b.chats.some((m) => m.text === "não deveria chegar"),
      "bloqueado não entrega",
    );
    assert.ok(
      a.systems.some((t) => /Não foi possível entregar/.test(t)),
      "remetente informado",
    );
  } finally {
    a.room.leave();
    b.room.leave();
  }
});

test("party entre mapas: convite, aceite e saída", async () => {
  const lider = await makeAccount("LiderParty");
  const membro = await makeAccount("MembroParty");
  const a = await joinAuthed(lider, "world");
  const b = await joinAuthed(membro, "world_floresta");
  try {
    await sleep(300);
    a.room.send("party_invite", { targetName: "MembroParty" });
    await sleep(600);
    assert.equal(b.partyInvites.length, 1, "convidado avisado");
    assert.equal(b.partyInvites[0].fromName, "LiderParty");
    b.room.send("party_accept", {});
    await sleep(600);
    const updateA = a.partyUpdates.at(-1);
    assert.equal(updateA?.members?.length, 2, "líder vê 2 membros");
    const updateB = b.partyUpdates.at(-1);
    assert.equal(updateB?.members?.length, 2, "membro vê 2 membros");
    b.room.send("party_leave", {});
    await sleep(600);
    assert.equal(a.partyUpdates.at(-1)?.members?.length, 1, "saiu: resta 1");
  } finally {
    a.room.leave();
    b.room.leave();
  }
});

test("moderação por ROLE: /kick só funciona para admin", async () => {
  const admin = await makeAccount("Chefe");
  const db = new PgClient({ connectionString: DATABASE_URL });
  await db.connect();
  const { rows: credRows } = await db.query<{ email: string }>(
    "SELECT email FROM accounts WHERE id = $1",
    [admin.accountId],
  );
  await db.query("UPDATE accounts SET role = 'admin' WHERE id = $1", [
    admin.accountId,
  ]);
  await db.end();
  // A ROLE viaja no access token: promoveu, precisa logar de novo.
  const login = await api("POST", "/auth/login", undefined, {
    email: credRows[0]!.email,
    password: "senha-teste-123",
  });
  assert.equal(login.status, 200);
  admin.token = login.data.accessToken as string;

  const vitima = await joinGuest("Expulso");
  const comum = await joinGuest("Comum");
  const chefe = await joinAuthed(admin);
  try {
    comum.room.send("chat_send", { channel: "local", text: "/kick Expulso" });
    await sleep(600);
    assert.ok(
      comum.systems.some((t) => /restrito/.test(t)),
      "não-admin é recusado",
    );
    assert.equal(vitima.left, false, "vítima continua no jogo");

    chefe.room.send("chat_send", { channel: "local", text: "/kick Expulso" });
    await sleep(800);
    assert.equal(vitima.left, true, "admin expulsa a vítima");
  } finally {
    vitima.room.leave();
    comum.room.leave();
    chefe.room.leave();
  }
});
