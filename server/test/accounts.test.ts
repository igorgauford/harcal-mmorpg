/**
 * Testes de integração da Etapa 4 (contas e personagens):
 * sobe o servidor real com PostgreSQL de teste (harcal_test) e cobre
 * cadastro, login, hash, nomes (duplicado/inválido/reservado),
 * sessão por refresh, logout, exclusão com confirmação, acesso
 * cruzado entre contas e persistência de posição ao entrar/sair da
 * sala com token + personagem.
 *
 * Executar: npm test -w @harcal/server
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client as PgClient } from "pg";
import { Client as ColyseusClient } from "colyseus.js";
import { hashPassword, verifyPassword } from "../src/accounts/password";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, "..");
const PORT = 2593;
const BASE = `http://localhost:${PORT}`;
const DATABASE_URL =
  "postgres://harcal:harcal_dev_local@localhost:5432/harcal_test_accounts";

let proc: ChildProcess | undefined;

async function ensureTestDatabase(): Promise<void> {
  const admin = new PgClient({
    connectionString: "postgres://harcal:harcal_dev_local@localhost:5432/postgres",
  });
  await admin.connect();
  const { rows } = await admin.query(
    "SELECT 1 FROM pg_database WHERE datname = 'harcal_test_accounts'",
  );
  if (rows.length === 0) {
    await admin.query("CREATE DATABASE harcal_test_accounts OWNER harcal");
  }
  await admin.end();
  // Limpa tabelas de execuções anteriores (se já existirem).
  const db = new PgClient({ connectionString: DATABASE_URL });
  await db.connect();
  await db.query(
    "DROP TABLE IF EXISTS characters, refresh_tokens, accounts, schema_migrations CASCADE",
  );
  await db.end();
}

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

before(async () => {
  await ensureTestDatabase();
  const tsxCli = path.resolve(here, "../../node_modules/tsx/dist/cli.mjs");
  proc = spawn(
    process.execPath,
    [tsxCli, "src/index.ts"],
    {
      cwd: serverDir,
      env: {
        ...process.env,
        PORT: String(PORT),
        NODE_ENV: "test",
        DATABASE_URL,
        JWT_SECRET: "segredo-de-teste",
      },
      stdio: "pipe",
    },
  );
  proc.stderr?.on("data", (d) => process.stderr.write(`[server] ${d}`));
  await waitForHealth();
});

after(() => {
  proc?.kill("SIGTERM");
});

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
  const data = (await res.json().catch(() => ({}))) as any;
  return { status: res.status, data };
}

test("hash de senha: scrypt confere e rejeita senha errada", async () => {
  const stored = await hashPassword("senha-super-secreta");
  assert.ok(stored.startsWith("scrypt$"));
  assert.equal(await verifyPassword("senha-super-secreta", stored), true);
  assert.equal(await verifyPassword("outra-senha", stored), false);
});

test("cadastro, login, sessão, personagens e posição persistida", async () => {
  // --- cadastro
  const email = `jogador${Date.now()}@teste.local`;
  const reg = await api("POST", "/auth/register", {
    email,
    password: "senha12345",
  });
  assert.equal(reg.status, 201);
  assert.ok(reg.data.accessToken && reg.data.refreshToken);
  assert.equal(reg.data.account.email, email);
  assert.equal(reg.data.account.password, undefined, "hash nunca exposto");
  assert.equal(reg.data.account.passwordHash, undefined);

  // e-mail duplicado
  const dup = await api("POST", "/auth/register", {
    email,
    password: "senha12345",
  });
  assert.equal(dup.status, 409);

  // validações
  assert.equal(
    (await api("POST", "/auth/register", { email: "invalido", password: "senha12345" })).status,
    400,
  );
  assert.equal(
    (await api("POST", "/auth/register", { email: "a@b.co", password: "curta" })).status,
    400,
  );

  // --- login
  assert.equal(
    (await api("POST", "/auth/login", { email, password: "errada123" })).status,
    401,
  );
  const login = await api("POST", "/auth/login", {
    email,
    password: "senha12345",
  });
  assert.equal(login.status, 200);
  const token = login.data.accessToken as string;
  const refresh = login.data.refreshToken as string;

  // --- /auth/me
  assert.equal((await api("GET", "/auth/me")).status, 401);
  const me = await api("GET", "/auth/me", undefined, token);
  assert.equal(me.status, 200);
  assert.equal(me.data.email, email);

  // --- personagens: validações de nome
  assert.equal(
    (await api("POST", "/characters", { name: "GM" }, token)).status,
    400,
    "nome reservado recusado",
  );
  assert.equal(
    (await api("POST", "/characters", { name: "ab" }, token)).status,
    400,
    "nome curto recusado",
  );
  assert.equal(
    (await api("POST", "/characters", { name: "Nome  Duplo" }, token)).status,
    400,
    "espaço duplo recusado",
  );
  assert.equal(
    (await api("POST", "/characters", { name: " Nome" }, token)).status,
    400,
    "espaço nas pontas recusado",
  );
  const created = await api("POST", "/characters", { name: "Kahvalo" }, token);
  assert.equal(created.status, 201);
  const character = created.data;
  assert.equal(character.name, "Kahvalo");
  assert.equal(character.level, 1);
  assert.equal(character.mapId, "praca");
  // nome duplicado (outra capitalização)
  assert.equal(
    (await api("POST", "/characters", { name: "kahvalo" }, token)).status,
    409,
  );
  // lista
  const list = await api("GET", "/characters", undefined, token);
  assert.equal(list.data.length, 1);

  // --- segunda conta NÃO acessa o personagem da primeira
  const email2 = `outro${Date.now()}@teste.local`;
  const reg2 = await api("POST", "/auth/register", {
    email: email2,
    password: "senha12345",
  });
  const token2 = reg2.data.accessToken as string;
  assert.equal(
    (await api("GET", "/characters", undefined, token2)).data.length,
    0,
  );
  assert.equal(
    (await api("DELETE", `/characters/${character.id}`, { confirmName: "Kahvalo" }, token2)).status,
    404,
    "exclusão cruzada recusada",
  );

  // --- entrar na sala com token + personagem e persistir posição
  const client = new ColyseusClient(`ws://localhost:${PORT}`);
  const room = await client.joinOrCreate("world", {
    token,
    characterId: character.id,
  });
  await new Promise((r) => setTimeout(r, 300));
  const mine = (room.state as any).players.get(room.sessionId);
  assert.equal(mine.name, "Kahvalo");
  const spawnY = mine.y as number;
  // anda para cima por ~0,6s
  const iv = setInterval(() => room.send("input", { dx: 0, dy: -1, seq: 1 }), 50);
  await new Promise((r) => setTimeout(r, 650));
  clearInterval(iv);
  await room.leave(true);
  await new Promise((r) => setTimeout(r, 300));
  const afterLeave = await api("GET", "/characters", undefined, token);
  const saved = afterLeave.data[0];
  assert.ok(
    saved.y < spawnY - 30,
    `posição persistida no banco (spawn ${spawnY}, salvo ${saved.y})`,
  );

  // token da conta A + personagem da conta B: recusado
  const created2 = await api("POST", "/characters", { name: "PersonagemB" }, token2);
  const charB = created2.data;
  await assert.rejects(
    () => client.joinOrCreate("world", { token, characterId: charB.id }),
    "join com personagem de outra conta deve falhar",
  );

  // --- refresh: rotação e revogação no logout
  const refreshed = await api("POST", "/auth/refresh", { refreshToken: refresh });
  assert.equal(refreshed.status, 200);
  assert.notEqual(refreshed.data.refreshToken, refresh, "refresh rotaciona");
  assert.equal(
    (await api("POST", "/auth/refresh", { refreshToken: refresh })).status,
    401,
    "refresh antigo não pode ser reutilizado",
  );
  const newRefresh = refreshed.data.refreshToken as string;
  assert.equal(
    (await api("POST", "/auth/logout", { refreshToken: newRefresh })).status,
    204,
  );
  assert.equal(
    (await api("POST", "/auth/refresh", { refreshToken: newRefresh })).status,
    401,
    "após logout o refresh é revogado",
  );

  // --- exclusão lógica com confirmação exata
  assert.equal(
    (await api("DELETE", `/characters/${character.id}`, { confirmName: "Errado" }, token)).status,
    400,
  );
  assert.equal(
    (await api("DELETE", `/characters/${character.id}`, { confirmName: "Kahvalo" }, token)).status,
    204,
  );
  const listAfter = await api("GET", "/characters", undefined, token);
  assert.equal(listAfter.data.length, 0);
  // nome liberado após exclusão lógica
  assert.equal(
    (await api("POST", "/characters", { name: "Kahvalo" }, token)).status,
    201,
  );
});
