/**
 * Logger simples do cliente, com níveis (espelha a ideia do pino do
 * servidor, sem dependências — só console com prefixo e filtro por nível).
 */
export type LogLevel = "debug" | "info" | "warn" | "error";

const ORDER: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

let currentLevel: LogLevel = "debug";

export function setLogLevel(level: LogLevel): void {
  currentLevel = level;
}

function log(level: LogLevel, ...args: unknown[]): void {
  if (ORDER[level] < ORDER[currentLevel]) return;
  const prefix = `[harcal:${level}]`;
  switch (level) {
    case "error":
      console.error(prefix, ...args);
      break;
    case "warn":
      console.warn(prefix, ...args);
      break;
    default:
      console.log(prefix, ...args);
  }
}

export const logger = {
  debug: (...args: unknown[]): void => log("debug", ...args),
  info: (...args: unknown[]): void => log("info", ...args),
  warn: (...args: unknown[]): void => log("warn", ...args),
  error: (...args: unknown[]): void => log("error", ...args),
};
