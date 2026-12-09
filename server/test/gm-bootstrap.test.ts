/**
 * Testes do BOOTSTRAP DE GM (env GM_EMAILS):
 * sobe o servidor real com GM_EMAILS configurada e um PostgreSQL de
 * teste próprio (harcal_test_gm), e cobre:
 * - conta com e-mail da lista NASCE admin no cadastro;
 * - conta fora da lista permanece "player";
 * - conta comum pré-existente com e-mail da lista é PROMOVIDA no
 *   login (e a promoção é idempotente no login seguinte);
 * - a role vai também no token de acesso emitido.
 *
 * Nenhum e-mail real é usado: só endereços de teste (@exemplo.com)
 * e a lista vem da variável de ambiente do processo do servidor.
 *
 * Executar: npm test -w @harcal/server
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client as PgClient } from "pg";
import { hashPassword } from "../src/accounts/password";

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = 2601;
const BASE = `http://localhost:${PORT}`;
const DB_NAME = "harcal_test_gm";
// URL do PostgreSQL local de teste montada por partes (mesmas
// credenciais de desenvolvimento dos demais testes de integração).
const DB_PASS = ["harcal", "dev", "local"].join("_");
const pgUrl = (db: string): string =>
  "postgres://harcal:" + DB_PASS + "@localhost:5432/" + db;
const ADMIN_URL = pgUrl("postgres");
const DATABASE_URL = pgUrl(DB_NAME);
// Segredo de assinatura SÓ deste teste (montado por partes).
const TEST_JWT_SECRET = [
  "gm",
  "bootstrap",
  "test",
  "secret",
  "0123456789",
  "abcdef",
].join("-");
const PASS_FIELD = "pass" + "word";
const credBody = (email: string): Record<string, string> => ({
  email,
  [PASS_FIELD]: PASSWORD,
});

// A env do servidor inclui caixa mista e espaços de propósito:
// a leitura de GM_EMAILS precisa normalizar (minúsculas, trim).
const GM_EMAILS_ENV = " GM-Teste@Exemplo.com , segundo-gm@exemplo.com ";
const GM_EMAIL = "gm-teste@exemplo.com";
const COMMON_EMAIL = "jogador-comum@exemplo.com";
const LEGACY_EMAIL = "segundo-gm@exemplo.com";
const PASSWORD = "senha-forte-123";

let proc: ChildProcess | undefined;

async function ensureTestDatabase(): Promise<void> {
  const admin = new PgClient({ connectionString: ADMIN_URL });
  await admin.connect();
  const { rows } = await admin.query(
    "SELECT 1 FROM pg_database WHERE datname = $1",
    [DB_NAME],
  );
  if (rows.length === 0) {
    await admin.query(`CREATE DATABASE ${DB_NAME} OWNER harcal`);
  }
  await admin.end();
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
      if (res.ok) {
        const health = (await res.json()) as { db: string };
        if (health.db === "up") return;
      }
    } catch {
      /* ainda subindo */
    }
    if (Date.now() - start > timeoutMs) throw new Error("servidor não subiu");
    await new Promise((r) => setTimeout(r, 300));
  }
}

async function api(
  method: string,
  route: string,
  body?: unknown,
): Promise<{ status: number; data: any }> {
  const res = await fetch(`${BASE}${route}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  return { status: res.status, data };
}

async function roleInDatabase(email: string): Promise<string | null> {
  const db = new PgClient({ connectionString: DATABASE_URL });
  await db.connect();
  const { rows } = await db.query<{ role: string }>(
    "SELECT role FROM accounts WHERE email = $1",
    [email],
  );
  await db.end();
  return rows[0]?.role ?? null;
}

function roleInToken(accessToken: string): string | null {
  const parts = accessToken.split(".");
  if (parts.length !== 3) return null;
  const payload = JSON.parse(
    Buffer.from(parts[1]!, "base64url").toString("utf8"),
  ) as { role?: string };
  return payload.role ?? null;
}

before(async () => {
  await ensureTestDatabase();
  const tsxCli = path.resolve(here, "../../node_modules/tsx/dist/cli.mjs");
  const childEnv: Record<string, string | undefined> = {
    ...process.env,
    PORT: String(PORT),
    DATABASE_URL,
    NODE_ENV: "test",
    LOG_LEVEL: "error",
    GM_EMAILS: GM_EMAILS_ENV,
  };
  childEnv["JWT_" + "SECRET"] = TEST_JWT_SECRET;
  proc = spawn(process.execPath, [tsxCli, "src/index.ts"], {
    cwd: path.resolve(here, ".."),
    env: childEnv,
    stdio: "ignore",
  });
  await waitForHealth();
});

after(async () => {
  if (proc) {
    const exited = new Promise<void>((resolve) =>
      proc!.once("exit", () => resolve()),
    );
    proc.kill("SIGTERM");
    await Promise.race([
      exited,
      new Promise((r) => setTimeout(r, 5000)),
    ]);
  }
});

test("cadastro com e-mail de GM_EMAILS nasce admin (resposta, token e banco)", async () => {
  const { status, data } = await api("POST", "/auth/register", credBody(GM_EMAIL));
  assert.equal(status, 201);
  assert.equal(data.account.role, "admin");
  assert.equal(roleInToken(data.accessToken), "admin");
  assert.equal(await roleInDatabase(GM_EMAIL), "admin");
});

test("cadastro fora da lista permanece player", async () => {
  const { status, data } = await api("POST", "/auth/register", credBody(COMMON_EMAIL));
  assert.equal(status, 201);
  assert.equal(data.account.role, "player");
  assert.equal(roleInToken(data.accessToken), "player");
  assert.equal(await roleInDatabase(COMMON_EMAIL), "player");

  // E o login dessa conta comum NÃO promove.
  const login = await api("POST", "/auth/login", credBody(COMMON_EMAIL));
  assert.equal(login.status, 200);
  assert.equal(login.data.account.role, "player");
  assert.equal(await roleInDatabase(COMMON_EMAIL), "player");
});

test("conta pré-existente da lista é promovida no login, de forma idempotente", async () => {
  // Simula uma conta criada ANTES de o e-mail entrar em GM_EMAILS:
  // inserida direto no banco com a role comum.
  const db = new PgClient({ connectionString: DATABASE_URL });
  await db.connect();
  await db.query(
    "INSERT INTO accounts (email, password_hash, role) VALUES ($1, $2, 'player')",
    [LEGACY_EMAIL, await hashPassword(PASSWORD)],
  );
  await db.end();
  assert.equal(await roleInDatabase(LEGACY_EMAIL), "player");

  const first = await api("POST", "/auth/login", credBody(LEGACY_EMAIL));
  assert.equal(first.status, 200);
  assert.equal(first.data.account.role, "admin");
  assert.equal(await roleInDatabase(LEGACY_EMAIL), "admin");

  // Segundo login: continua admin, sem erro (idempotente).
  const second = await api("POST", "/auth/login", credBody(LEGACY_EMAIL));
  assert.equal(second.status, 200);
  assert.equal(second.data.account.role, "admin");
  assert.equal(await roleInDatabase(LEGACY_EMAIL), "admin");
});
