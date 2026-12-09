import { Pool } from "pg";
import { config } from "../config";
import { logger } from "../logger";

/**
 * Pool de conexões com o PostgreSQL (driver `pg`).
 *
 * Decisão de arquitetura desta fase: o banco é uma dependência
 * "degradável". Se o PostgreSQL estiver fora do ar, o servidor SOBE
 * mesmo assim, loga um aviso e o GET /health reporta `db: "down"`.
 * Nenhuma funcionalidade desta fase depende do banco para funcionar.
 */
export const pool = new Pool({
  connectionString: config.databaseUrl,
  connectionTimeoutMillis: 3000,
  max: 10,
});

pool.on("error", (err) => {
  logger.warn({ err }, "Erro inesperado num cliente ocioso do pool PostgreSQL");
});

let lastKnownDbUp: boolean | null = null;

/**
 * Verifica a conectividade com o banco (SELECT 1).
 * Nunca lança: retorna true/false e loga apenas nas TRANSIÇÕES de estado
 * para não inundar o log quando o banco está fora.
 */
export async function checkDatabase(): Promise<boolean> {
  try {
    await pool.query("SELECT 1");
    if (lastKnownDbUp !== true) {
      logger.info("PostgreSQL conectado");
    }
    lastKnownDbUp = true;
    return true;
  } catch (err) {
    if (lastKnownDbUp !== false) {
      logger.warn(
        { err },
        "PostgreSQL indisponível (o servidor continua rodando sem banco)",
      );
    }
    lastKnownDbUp = false;
    return false;
  }
}

/** Encerra o pool (usado no shutdown gracioso). */
export async function closeDatabase(): Promise<void> {
  await pool.end();
}
