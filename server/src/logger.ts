import pino from "pino";
import { config } from "./config";

/**
 * Logger central do servidor (pino, JSON estruturado).
 * O nível vem de LOG_LEVEL (ou do ambiente, ver config.ts).
 * Em desenvolvimento os logs saem em JSON puro no stdout — para leitura
 * humana, pode-se canalizar com `| npx pino-pretty` sem mudar o código.
 */
export const logger = pino({
  level: config.logLevel,
  base: { service: "harcal-server", env: config.env },
});

export type Logger = typeof logger;
