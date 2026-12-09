/**
 * Teste de carga (Etapa 12) — bots convidados na sala da praça.
 *
 * Sobe um servidor dedicado (porta 2610, ROOM_MAX_CLIENTS=200),
 * conecta bots em fases cumulativas de 20, 50 e 100, mantém todos
 * andando por 10 s em cada fase e mede: joins com sucesso/falha,
 * tempo de join (média e p95), conexões vivas ao fim da fase, erros
 * e memória RSS do processo do servidor.
 *
 * Uso: node tools/load-test.mjs
 * Saída: JSON no stdout e em tools/load-test-result.json.
 * Números são MEDIDOS nesta máquina — nunca estimados.
 */
import { spawn, execSync } from "node:child_process";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const require = createRequire(path.join(root, "package.json"));
const { Client } = require("colyseus.js");

const PORT = 2610;
const BASE = `http://localhost:${PORT}`;
const WS = `ws://localhost:${PORT}`;
const PHASES = [20, 50, 100];
const HOLD_MS = 10_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHealth(timeoutMs = 30000) {
  const start = Date.now();
  for (;;) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return;
    } catch {
      /* subindo */
    }
    if (Date.now() - start > timeoutMs) throw new Error("servidor não subiu");
    await sleep(300);
  }
}

function serverRssKb(pid) {
  try {
    return Number(execSync(`ps -o rss= -p ${pid}`).toString().trim());
  } catch {
    return null;
  }
}

function percentile(values, p) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

const server = spawn(
  process.execPath,
  [path.join(root, "node_modules/tsx/dist/cli.mjs"), "src/index.ts"],
  {
    cwd: path.join(root, "server"),
    env: {
      ...process.env,
      PORT: String(PORT),
      DATABASE_URL:
        "postgres://harcal:harcal_dev_local@localhost:5432/harcal_test",
      JWT_SECRET: "segredo-de-teste",
      NODE_ENV: "test",
      LOG_LEVEL: "error",
      ROOM_MAX_CLIENTS: "200",
    },
    stdio: "ignore",
  },
);

const bots = [];
const joinTimesMs = [];
let joinFailures = 0;
let botErrors = 0;

async function addBot(index) {
  const client = new Client(WS);
  const started = performance.now();
  try {
    const room = await client.joinOrCreate("world", { name: `bot-${index}` });
    joinTimesMs.push(performance.now() - started);
    const bot = { room, left: false, seq: 0, timer: null };
    room.onLeave(() => {
      bot.left = true;
    });
    room.onError(() => {
      botErrors += 1;
    });
    const dirs = [
      { dx: 1, dy: 0 },
      { dx: 0, dy: 1 },
      { dx: -1, dy: 0 },
      { dx: 0, dy: -1 },
    ];
    bot.timer = setInterval(() => {
      const dir = dirs[Math.floor(Math.random() * dirs.length)];
      bot.seq += 1;
      try {
        room.send("input", { ...dir, seq: bot.seq });
      } catch {
        /* sala caiu; o onLeave marca */
      }
    }, 250);
    bots.push(bot);
  } catch {
    joinFailures += 1;
  }
}

const results = { startedAt: new Date().toISOString(), phases: [] };
try {
  await waitForHealth();
  for (const target of PHASES) {
    const before = bots.length;
    for (let i = before; i < target; i += 1) {
      // Entrada em ondas de 10 para não mascarar o custo do join.
      if (i > before && (i - before) % 10 === 0) await sleep(250);
      await addBot(i);
    }
    await sleep(HOLD_MS);
    const alive = bots.filter((b) => !b.left).length;
    const phase = {
      target,
      joinedOkTotal: bots.length,
      joinFailuresTotal: joinFailures,
      aliveAfterHold: alive,
      botErrorsTotal: botErrors,
      joinMsAvg:
        joinTimesMs.length > 0
          ? Math.round(joinTimesMs.reduce((a, b) => a + b, 0) / joinTimesMs.length)
          : null,
      joinMsP95: percentile(joinTimesMs, 0.95)
        ? Math.round(percentile(joinTimesMs, 0.95))
        : null,
      serverRssMb: serverRssKb(server.pid)
        ? Math.round(serverRssKb(server.pid) / 1024)
        : null,
    };
    results.phases.push(phase);
    console.log(JSON.stringify(phase));
  }
  const health = await fetch(`${BASE}/health`).then((r) => r.json());
  results.finalHealth = health;
  results.finishedAt = new Date().toISOString();
} finally {
  for (const bot of bots) {
    if (bot.timer) clearInterval(bot.timer);
    try {
      bot.room.leave();
    } catch {
      /* já caiu */
    }
  }
  server.kill("SIGTERM");
  await sleep(500);
}

writeFileSync(
  path.join(here, "load-test-result.json"),
  JSON.stringify(results, null, 2),
);
console.log("RESULTADO COMPLETO:", JSON.stringify(results));
