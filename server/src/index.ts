import { createServer } from "node:http";
import { readdirSync } from "node:fs";
import path from "node:path";
import express from "express";
import { Server } from "colyseus";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { RoomNames, type HealthStatus } from "@harcal/shared";
import { config } from "./config";
import { logger } from "./logger";
import { checkDatabase, closeDatabase } from "./database/pool";
import { runMigrations } from "./database/migrate";
import { createAccountsRouter } from "./accounts/routes";
import { createSocialRouter } from "./social/routes";
import { createEconomyRouter } from "./economy/routes";
import { WorldRoom } from "./rooms/WorldRoom";
import {
  defaultClientDistDir,
  registerClientStatic,
} from "./static-client";
import {
  errorHandler,
  notFoundHandler,
  registerProcessErrorHandlers,
} from "./errors";

/**
 * Bootstrap do servidor:
 * - Express serve as rotas HTTP (contas, social, economia, /health)
 *   no MESMO servidor HTTP que o transporte WebSocket do Colyseus.
 * - Em produção, serve também o cliente web (client/dist) — ver
 *   static-client.ts. Em desenvolvimento, o cliente roda no Vite.
 * - O PostgreSQL é opcional nesta fase: se estiver fora, o servidor
 *   sobe mesmo assim e o /health reporta db: "down".
 */
async function bootstrap(): Promise<void> {
  registerProcessErrorHandlers();

  const app = express();
  app.use(express.json());

  // Contas e personagens (Etapa 4): /auth/* e /characters/*.
  app.use(createAccountsRouter());
  app.use("/social", createSocialRouter());
  app.use(createEconomyRouter());

  app.get("/health", async (_req, res) => {
    const dbUp = await checkDatabase();
    const body: HealthStatus = {
      status: "ok",
      env: config.env,
      db: dbUp ? "up" : "down",
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
    res.json(body);
  });

  // Deploy de serviço único: em produção o servidor também serve o
  // cliente web (client/dist) com fallback SPA. Em desenvolvimento
  // fica desligado — o cliente roda no Vite (porta 5173).
  registerClientStatic(app, {
    enabled: config.isProd,
    distDir: defaultClientDistDir(),
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  const httpServer = createServer(app);

  const gameServer = new Server({
    transport: new WebSocketTransport({ server: httpServer }),
  });
  gameServer.define(RoomNames.WORLD, WorldRoom);
  // Uma sala por mapa (Etapa 5): world_<mapId> para cada arquivo de
  // mapa em server/data/maps. A sala descobre o mapa pelo próprio nome.
  const mapsDir = path.resolve(__dirname, "../data/maps");
  const mapRooms: string[] = [];
  for (const file of readdirSync(mapsDir)) {
    if (!file.endsWith(".json")) continue;
    const mapId = file.replace(/\.json$/, "");
    gameServer.define(RoomNames.worldRoomName(mapId), WorldRoom);
    mapRooms.push(mapId);
  }

  await gameServer.listen(config.port);
  logger.info(
    { port: config.port, env: config.env, logLevel: config.logLevel },
    `Harcal server ouvindo em http://localhost:${config.port} (health: /health, salas: ${RoomNames.WORLD} + ${mapRooms.join(", ")})`,
  );

  const dbUp = await checkDatabase();
  if (!dbUp) {
    logger.warn(
      "Servidor iniciado SEM PostgreSQL (db: down). Para subir o banco de desenvolvimento: npm run db:up",
    );
  } else {
    // Migrations pendentes são aplicadas na inicialização.
    try {
      const applied = await runMigrations();
      if (applied > 0) logger.info({ applied }, "Migrations aplicadas na inicialização");
    } catch (err) {
      logger.error({ err }, "Falha ao aplicar migrations na inicialização");
    }
  }

  const shutdown = (signal: string): void => {
    logger.info({ signal }, "Encerrando o servidor...");
    void (async () => {
      try {
        await gameServer.gracefullyShutdown(false);
        await closeDatabase();
      } catch (err) {
        logger.error({ err }, "Erro durante o shutdown");
      } finally {
        process.exit(0);
      }
    })();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

bootstrap().catch((err) => {
  logger.fatal({ err }, "Falha fatal ao iniciar o servidor");
  process.exit(1);
});
