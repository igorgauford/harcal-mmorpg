/**
 * Testes de integração do MULTIPLAYER AUTORITATIVO (Etapa 3).
 *
 * Sobe o servidor real (tsx) numa porta de teste e conecta clientes
 * Colyseus de verdade (colyseus.js):
 * 1. dois clientes na mesma sala — um anda, o outro VÊ a posição mudar;
 * 2. velocidade impossível é limitada pelo servidor;
 * 3. colisão do servidor barra parede/muro (posição final caminhável);
 * 4. limite de jogadores por sala (ROOM_MAX_CLIENTS=2);
 * 5. reconexão recupera a mesma sessão/entidade e a posição.
 *
 * Executar: npm test -w @harcal/server
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client, type Room } from "colyseus.js";
import { isPixelWalkable, type MapData } from "@harcal/shared";
import { readFileSync } from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, "..");
const tsxCli = path.resolve(here, "../../node_modules/tsx/dist/cli.mjs");
const map = JSON.parse(
  readFileSync(path.resolve(serverDir, "data/maps/praca.json"), "utf8"),
) as MapData;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface RunningServer {
  proc: ChildProcess;
  port: number;
  client: Client;
}

async function startServer(port: number, extraEnv: Record<string, string> = {}): Promise<RunningServer> {
  const proc = spawn(process.execPath, [tsxCli, "src/index.ts"], {
    cwd: serverDir,
    env: {
      ...process.env,
      NODE_ENV: "test",
      LOG_LEVEL: "error",
      PORT: String(port),
      DATABASE_URL: "postgres://harcal:harcal@localhost:5432/harcal",
      ...extraEnv,
    },
    stdio: "pipe",
  });
  const client = new Client(`ws://localhost:${port}`);
  const deadline = Date.now() + 30000;
  for (;;) {
    try {
      const res = await fetch(`http://localhost:${port}/health`);
      if (res.ok) break;
    } catch {
      /* ainda subindo */
    }
    if (Date.now() > deadline) {
      proc.kill("SIGKILL");
      throw new Error(`Servidor não subiu na porta ${port}`);
    }
    await sleep(250);
  }
  return { proc, port, client };
}

async function stopServer(s: RunningServer): Promise<void> {
  s.proc.kill("SIGTERM");
  await Promise.race([
    new Promise((r) => s.proc.once("exit", r)),
    sleep(4000).then(() => s.proc.kill("SIGKILL")),
  ]);
}

/** Envia comandos de entrada repetidos (como o cliente real faz). */
async function sendInputFor(room: Room, dx: number, dy: number, durationMs: number): Promise<void> {
  const end = Date.now() + durationMs;
  let seq = 0;
  while (Date.now() < end) {
    room.send("input", { dx, dy, seq: ++seq });
    await sleep(50);
  }
  room.send("input", { dx: 0, dy: 0, seq: ++seq });
}

interface PlayerView {
  x: number;
  y: number;
  dir: string;
  moving: boolean;
  name: string;
}

/**
 * Retorna uma CÓPIA (snapshot) dos valores do jogador.
 * Importante: o objeto do estado do Colyseus é VIVO — guardar a
 * referência e ler depois mostra o valor atual, não o da época.
 */
function playerOf(room: Room, sessionId: string): PlayerView | undefined {
  const state = room.state as { players: Map<string, PlayerView> };
  const p = state.players.get(sessionId);
  if (!p) return undefined;
  return { x: p.x, y: p.y, dir: p.dir, moving: p.moving, name: p.name };
}

let main: RunningServer;

before(async () => {
  main = await startServer(2591);
});

after(async () => {
  await stopServer(main);
});

test("dois clientes na mesma sala: um anda, o outro vê", async () => {
  const a = await main.client.joinOrCreate("world", { name: "AliceTeste" });
  const b = await main.client.joinOrCreate("world", { name: "BetoTeste" });
  await sleep(300);
  const aSeenByB0 = playerOf(b, a.sessionId);
  assert.ok(aSeenByB0, "B deve enxergar A no estado");
  assert.equal(aSeenByB0.name, "AliceTeste");

  await sendInputFor(a, 1, 0, 700);
  await sleep(250);
  const aSeenByB1 = playerOf(b, a.sessionId);
  assert.ok(aSeenByB1);
  assert.ok(
    aSeenByB1.x - aSeenByB0.x >= 40,
    `A deveria ter andado >=40px aos olhos de B (andou ${aSeenByB1.x - aSeenByB0.x})`,
  );
  assert.equal(aSeenByB1.dir, "right");
  await a.leave();
  await b.leave();
});

test("velocidade impossível é limitada pelo servidor", async () => {
  const a = await main.client.joinOrCreate("world", { name: "FlashTeste" });
  await sleep(250);
  const p0 = playerOf(a, a.sessionId)!;
  const t0 = Date.now();
  await sendInputFor(a, 50, 0, 600); // vetor com módulo 50 (o cliente real manda <= 1)
  await sleep(200);
  const p1 = playerOf(a, a.sessionId)!;
  const elapsed = (Date.now() - t0) / 1000;
  const maxAllowed = 170 * elapsed * 1.35; // velocidade oficial + folga de rede
  assert.ok(p1.x - p0.x > 20, "deve andar (comando válido na direção)");
  assert.ok(
    p1.x - p0.x <= maxAllowed,
    `deslocamento ${p1.x - p0.x}px excede o máximo físico ${maxAllowed}px`,
  );
  await a.leave();
});

test("colisão do servidor: muro barra o jogador", async () => {
  const a = await main.client.joinOrCreate("world", { name: "MuroTeste" });
  await sleep(250);
  // Para o norte: há um muro em y=8 (x 21..28) e a parede lateral em x=21.
  await sendInputFor(a, 0, -1, 2600);
  await sleep(200);
  const p = playerOf(a, a.sessionId)!;
  assert.ok(isPixelWalkable(map, p.x, p.y), "posição final deve ser caminhável");
  const tileY = Math.floor(p.y / 32);
  assert.ok(tileY >= 9, `deveria ter parado no muro (tileY=${tileY}, esperado >= 9)`);
  await a.leave();
});

test("reconexão recupera a sessão, a entidade e a posição", async () => {
  const client = new Client(`ws://localhost:${main.port}`);
  const a = await client.joinOrCreate("world", { name: "VoltaTeste" });
  await sleep(250);
  await sendInputFor(a, 1, 0, 500);
  await sleep(200);
  const before = playerOf(a, a.sessionId)!;
  const token = a.reconnectionToken;
  const sessionId = a.sessionId;

  await a.leave(false); // saída NÃO consentida (queda de conexão)
  await sleep(400);

  const back = await client.reconnect(token);
  assert.equal(back.sessionId, sessionId, "sessão deve ser a mesma");
  await sleep(250);
  const after = playerOf(back, sessionId);
  assert.ok(after, "a entidade deve continuar existindo após reconectar");
  assert.ok(
    Math.abs(after.x - before.x) <= 20,
    `posição deve ser preservada (antes ${before.x}, depois ${after.x})`,
  );
  await back.leave();
});

test("limite de jogadores por sala", async () => {
  const limited = await startServer(2592, { ROOM_MAX_CLIENTS: "2" });
  try {
    const c1 = await limited.client.joinOrCreate("world", { name: "UmTeste" });
    const roomId = c1.roomId;
    const c2 = await limited.client.joinById(roomId, { name: "DoisTeste" });
    await assert.rejects(
      () => limited.client.joinById(roomId, { name: "TresTeste" }),
      "o terceiro cliente deve ser recusado (sala cheia)",
    );
    await c1.leave();
    await c2.leave();
  } finally {
    await stopServer(limited);
  }
});
