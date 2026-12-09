import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Server } from "node:http";
import express from "express";
import {
  API_PATH_PREFIXES,
  registerClientStatic,
} from "../src/static-client";
import { errorHandler, notFoundHandler } from "../src/errors";

/**
 * Serviço estático do cliente (deploy de serviço único):
 * o Express de produção serve client/dist com fallback SPA, sem
 * engolir as rotas de API/WS (404 JSON preservado) e sem mudar
 * nada quando desligado (desenvolvimento no Vite).
 */

const INDEX_HTML = "<!doctype html><html><title>Harcal</title>CLIENTE-TESTE</html>";
const APP_JS = "console.log('bundle-teste');";

function makeDistDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "harcal-dist-"));
  writeFileSync(path.join(dir, "index.html"), INDEX_HTML);
  mkdirSync(path.join(dir, "assets"));
  writeFileSync(path.join(dir, "assets", "app.js"), APP_JS);
  return dir;
}

function buildApp(enabled: boolean, distDir: string): express.Express {
  const app = express();
  app.use(express.json());
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.post("/auth/register", (_req, res) => {
    res.status(201).json({ ok: true });
  });
  registerClientStatic(app, { enabled, distDir });
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

async function withServer(
  app: express.Express,
  run: (base: string) => Promise<void>,
): Promise<void> {
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test("produção: serve index, arquivos do build e fallback SPA", async () => {
  const app = buildApp(true, makeDistDir());
  await withServer(app, async (base) => {
    const root = await fetch(`${base}/`, {
      headers: { accept: "text/html" },
    });
    assert.equal(root.status, 200);
    assert.match(await root.text(), /CLIENTE-TESTE/);

    const js = await fetch(`${base}/assets/app.js`);
    assert.equal(js.status, 200);
    assert.equal(await js.text(), APP_JS);

    // Rota interna do cliente (sem arquivo, sem extensão): SPA.
    const spa = await fetch(`${base}/jogar/agora`, {
      headers: { accept: "text/html" },
    });
    assert.equal(spa.status, 200);
    assert.match(await spa.text(), /CLIENTE-TESTE/);
  });
});

test("produção: API e matchmake continuam com 404 JSON, nunca HTML", async () => {
  const app = buildApp(true, makeDistDir());
  await withServer(app, async (base) => {
    for (const prefix of API_PATH_PREFIXES) {
      const res = await fetch(`${base}${prefix}/rota-inexistente`, {
        headers: { accept: "text/html" },
      });
      assert.equal(res.status, 404, `${prefix} deveria responder 404`);
      const body = (await res.json()) as { error?: { code?: string } };
      assert.equal(body.error?.code, "NOT_FOUND", `${prefix} sem JSON`);
    }

    // Arquivo inexistente COM extensão não vira index.html.
    const missing = await fetch(`${base}/assets/nao-existe.png`, {
      headers: { accept: "text/html" },
    });
    assert.equal(missing.status, 404);

    // POST nunca cai no fallback.
    const post = await fetch(`${base}/qualquer-coisa`, { method: "POST" });
    assert.equal(post.status, 404);

    // E a API de verdade continua respondendo.
    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: "ok" });
  });
});

test("desligado (desenvolvimento): nada é servido, comportamento original", async () => {
  const app = buildApp(false, makeDistDir());
  await withServer(app, async (base) => {
    const root = await fetch(`${base}/`, {
      headers: { accept: "text/html" },
    });
    assert.equal(root.status, 404);
    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);
  });
});

test("dist ausente: registra aviso e não quebra o servidor", async () => {
  const app = express();
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  const served = registerClientStatic(app, {
    enabled: true,
    distDir: path.join(tmpdir(), "harcal-dist-que-nao-existe"),
  });
  assert.equal(served, false);
  app.use(notFoundHandler);
  app.use(errorHandler);
  await withServer(app, async (base) => {
    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);
  });
});
