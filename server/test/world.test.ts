/**
 * Testes de integração da Etapa 5 (mundo):
 * - uma sala por mapa (world_<mapId>), jogadores isolados por mapa;
 * - NPCs no estado: fixos e com rota (o de rota se move sozinho);
 * - conversa com NPC validada por distância no servidor;
 * - portal: pisar no tile emite código; o código válido nasce no
 *   destino; código inválido nasce no spawn padrão;
 * - zoneAt (shared) identifica a zona do jogador.
 *
 * Executar: npm test -w @harcal/server
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client as ColyseusClient, type Room } from "colyseus.js";
import { zoneAt, type MapData } from "@harcal/shared";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, "..");
const PORT = 2594;
const client = new ColyseusClient(`ws://localhost:${PORT}`);

let proc: ChildProcess | undefined;

async function waitForHealth(timeoutMs = 30000): Promise<void> {
  const start = Date.now();
  for (;;) {
    try {
      const res = await fetch(`http://localhost:${PORT}/health`);
      if (res.ok) return;
    } catch {
      /* subindo */
    }
    if (Date.now() - start > timeoutMs) throw new Error("servidor não subiu");
    await new Promise((r) => setTimeout(r, 300));
  }
}

before(async () => {
  const tsxCli = path.resolve(here, "../../node_modules/tsx/dist/cli.mjs");
  proc = spawn(process.execPath, [tsxCli, "src/index.ts"], {
    cwd: serverDir,
    env: {
      ...process.env,
      PORT: String(PORT),
      NODE_ENV: "test",
      DATABASE_URL: "postgres://harcal:harcal_dev_local@localhost:5432/harcal_test",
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

function loadMap(id: string): MapData {
  return JSON.parse(
    readFileSync(path.join(serverDir, "data/maps", `${id}.json`), "utf8"),
  ) as MapData;
}

async function waitFor(
  fn: () => boolean,
  timeoutMs = 6000,
  stepMs = 100,
): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  return fn();
}

test("salas por mapa: jogadores isolados entre mapas", async () => {
  const praca = await client.joinOrCreate("world", { name: "NaPraca" });
  const floresta = await client.joinOrCreate("world_floresta", { name: "NaFloresta" });
  await new Promise((r) => setTimeout(r, 400));
  const pState: any = praca.state;
  const fState: any = floresta.state;
  assert.equal(pState.players.size, 1);
  assert.equal(fState.players.size, 1);
  assert.equal(pState.players.get(praca.sessionId).mapId, "praca");
  assert.equal(fState.players.get(floresta.sessionId).mapId, "floresta");
  await praca.leave(true);
  await floresta.leave(true);
});

test("NPCs: existem no estado e o NPC de rota se move sozinho", async () => {
  const praca = await client.joinOrCreate("world", { name: "VeNpc" });
  await new Promise((r) => setTimeout(r, 300));
  const npcs: any = (praca.state as any).npcs;
  assert.ok(npcs.get("mercador-praca"), "mercador fixo presente");
  assert.ok(npcs.get("guarda-praca"), "guarda presente");
  await praca.leave(true);

  const floresta = await client.joinOrCreate("world_floresta", { name: "VeRota" });
  await new Promise((r) => setTimeout(r, 300));
  const viajante: any = (floresta.state as any).npcs.get("viajante-floresta");
  assert.ok(viajante, "viajante presente na floresta");
  const x0 = viajante.x as number;
  const y0 = viajante.y as number;
  await new Promise((r) => setTimeout(r, 2600));
  const moved = Math.hypot(viajante.x - x0, viajante.y - y0);
  assert.ok(moved > 10, `NPC de rota deve se mover (moveu ${moved.toFixed(1)}px)`);
  await floresta.leave(true);
});

test("conversa com NPC: distância validada pelo servidor", async () => {
  const room = await client.joinOrCreate("world", { name: "Conversa" });
  await new Promise((r) => setTimeout(r, 300));
  const dialogues: any[] = [];
  const systems: any[] = [];
  room.onMessage("dialogue", (m) => dialogues.push(m));
  room.onMessage("system", (m) => systems.push(m));

  // Guarda está ao lado do spawn da praça -> diálogo sai.
  room.send("talk_npc", { npcId: "guarda-praca" });
  assert.ok(
    await waitFor(() => dialogues.length === 1, 3000),
    "diálogo do guarda deve chegar",
  );
  assert.equal(dialogues[0].name, "Guarda Rui");
  assert.ok(dialogues[0].lines.length >= 1);

  // Mercador está longe -> servidor recusa com aviso do sistema.
  room.send("talk_npc", { npcId: "mercador-praca" });
  assert.ok(
    await waitFor(() => systems.length === 1, 3000),
    "recusa por distância deve chegar",
  );
  assert.match(systems[0].text, /longe demais/);
  assert.equal(dialogues.length, 1, "nenhum diálogo novo foi entregue");
  await room.leave(true);
});

test("portal: pisar emite código; código válido nasce no destino", async () => {
  const room: Room = await client.joinOrCreate("world", { name: "Viajante" });
  await new Promise((r) => setTimeout(r, 300));
  let portalMsg: any = null;
  room.onMessage("portal", (m) => {
    portalMsg = m;
  });
  // Anda para leste até o círculo de pedras (tile 30,20 da praça).
  const iv = setInterval(() => room.send("input", { dx: 1, dy: 0, seq: 1 }), 50);
  const got = await waitFor(() => portalMsg !== null, 8000);
  clearInterval(iv);
  room.send("input", { dx: 0, dy: 0, seq: 2 });
  assert.ok(got, "mensagem de portal deve chegar ao pisar no tile");
  assert.equal(portalMsg.toMap, "floresta");
  assert.ok(typeof portalMsg.code === "string" && portalMsg.code.length >= 16);
  await room.leave(true);

  // Com o código: nasce no tile de chegada (2,20) da floresta.
  const dest = await client.joinOrCreate("world_floresta", {
    name: "Viajante",
    transferCode: portalMsg.code,
  });
  await new Promise((r) => setTimeout(r, 300));
  const meDest: any = (dest.state as any).players.get(dest.sessionId);
  assert.ok(
    Math.abs(meDest.x - 80) <= 20 && Math.abs(meDest.y - 671) <= 20,
    `destino do portal esperado perto de (80,671); atual (${meDest.x},${meDest.y})`,
  );
  await dest.leave(true);

  // Código reutilizado (uso único) ou inventado: spawn padrão (10,20).
  const bogus = await client.joinOrCreate("world_floresta", {
    name: "Esperto",
    transferCode: portalMsg.code,
  });
  await new Promise((r) => setTimeout(r, 300));
  const meBogus: any = (bogus.state as any).players.get(bogus.sessionId);
  assert.ok(
    Math.abs(meBogus.x - 336) <= 20,
    `sem código válido deve nascer no spawn (336); atual ${meBogus.x}`,
  );
  await bogus.leave(true);
});

test("zoneAt: identifica a zona pelo ponto dos pés", () => {
  const praca = loadMap("praca");
  // Spawn da praça (25,20) está dentro da zona "Praça".
  const zone = zoneAt(praca, 25 * 32 + 16, 20 * 32 + 16);
  assert.equal(zone?.name, "Praça");
  const floresta = loadMap("floresta");
  // Centro da área de monstros da floresta (46,10).
  const mz = zoneAt(floresta, 46 * 32 + 16, 10 * 32 + 16);
  assert.equal(mz?.type, "monster_area");
});
