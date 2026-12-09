import "./test-env-persistence";
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client as PgClient } from "pg";

/**
 * Teste de PERSISTÊNCIA APÓS RESTART (Etapa 12): sobe o servidor,
 * cria conta e personagem, DERRUBA o processo, sobe de novo e
 * confere que a conta autentica e o personagem continua lá, com o
 * mesmo id — a verdade está no PostgreSQL, não na memória.
 */
const PORT = 2600;
const BASE = `http://localhost:${PORT}`;
const DATABASE_URL =
  "postgres://harcal:harcal_dev_local@localhost:5432/harcal_test_persistence";

const here = path.dirname(fileURLToPath(import.meta.url));
const sleep = (ms: number): Promise<void> =>
  new Promise((r) => setTimeout(r, ms));

async function startServer(): Promise<ChildProcess> {
  const tsx = path.resolve(here, "../../node_modules/tsx/dist/cli.mjs");
  const child = spawn(process.execPath, [tsx, "src/index.ts"], {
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
  const start = Date.now();
  for (;;) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) {
        const health = (await res.json()) as { db: string };
        assert.equal(health.db, "up", "health deve reportar o banco no ar");
        return child;
      }
    } catch {
      /* ainda subindo */
    }
    if (Date.now() - start > 30000) throw new Error("servidor não subiu");
    await sleep(300);
  }
}

async function stopServer(child: ChildProcess): Promise<void> {
  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  child.kill("SIGTERM");
  await Promise.race([exited, sleep(5000)]);
}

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

test("conta e personagem sobrevivem a um restart do servidor", async () => {
  const admin = new PgClient({
    connectionString: "postgres://harcal:harcal_dev_local@localhost:5432/postgres",
  });
  await admin.connect();
  const { rows } = await admin.query(
    "SELECT 1 FROM pg_database WHERE datname = 'harcal_test_persistence'",
  );
  if (rows.length === 0) {
    await admin.query("CREATE DATABASE harcal_test_persistence OWNER harcal");
  }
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

  const email = `persist-${Date.now()}@teste.local`;
  let characterId = "";
  let first = await startServer();
  try {
    const reg = await api("POST", "/auth/register", undefined, {
      email,
      password: "senha-teste-123",
    });
    assert.equal(reg.status, 201, JSON.stringify(reg.data));
    const created = await api("POST", "/characters", reg.data.accessToken, {
      name: "Persistente",
      appearance: "hero_male",
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    characterId = created.data.id as string;
  } finally {
    await stopServer(first);
  }

  // Processo NOVO: nada da sessão anterior existe em memória.
  let second = await startServer();
  try {
    const login = await api("POST", "/auth/login", undefined, {
      email,
      password: "senha-teste-123",
    });
    assert.equal(login.status, 200, "login funciona após o restart");
    const list = await api("GET", "/characters", login.data.accessToken);
    assert.equal(list.status, 200);
    const found = (list.data as Array<{ id: string; name: string }>).find(
      (c) => c.id === characterId,
    );
    assert.ok(found, "o personagem criado antes do restart continua existindo");
    assert.equal(found.name, "Persistente");
  } finally {
    await stopServer(second);
  }
});
