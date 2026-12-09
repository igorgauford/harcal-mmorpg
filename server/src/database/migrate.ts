import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Pool } from "pg";
import { pool } from "./pool";
import { logger } from "../logger";

/**
 * Runner de MIGRATIONS versionadas (SQL puro numerado).
 *
 * - Arquivos em server/src/database/migrations/NNN_nome.sql, aplicados
 *   em ordem, cada um numa transação, e registrados em
 *   `schema_migrations`.
 * - O servidor aplica as pendentes na inicialização (quando o banco
 *   está no ar). Também pode ser executado manualmente:
 *   `npm run db:migrate -w @harcal/server`.
 */

/**
 * Localiza a pasta de migrations nos dois modos de execução:
 * - dev/CLI (tsx em server/src/database): ./migrations ao lado;
 * - produção (node em server/dist/database): o build copia os .sql
 *   para dist/database/migrations (ver script "build" do servidor);
 *   se a cópia não existir, cai para a árvore de fontes do repo.
 * Sem esta resolução, o servidor compilado NÃO achava os .sql e as
 * migrations nunca rodavam em produção (bug pego na verificação de
 * deploy — banco novo subia sem nenhuma tabela).
 */
export function resolveMigrationsDir(): string {
  const candidates = [
    path.resolve(__dirname, "migrations"),
    path.resolve(__dirname, "../../src/database/migrations"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(
    `Pasta de migrations não encontrada (procurado em: ${candidates.join(", ")})`,
  );
}

export const MIGRATIONS_DIR = resolveMigrationsDir();

export async function runMigrations(db: Pool = pool): Promise<number> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version integer PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d+_.*\.sql$/.test(f))
    .sort();
  let applied = 0;
  for (const file of files) {
    const version = Number(file.slice(0, 3));
    const { rows } = await db.query(
      "SELECT 1 FROM schema_migrations WHERE version = $1",
      [version],
    );
    if (rows.length > 0) continue;
    const sql = readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (version) VALUES ($1)", [version]);
      await client.query("COMMIT");
      applied++;
      logger.info({ version, file }, "Migration aplicada");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }
  return applied;
}

// Execução manual via CLI (npm run db:migrate).
if (require.main === module) {
  runMigrations()
    .then(async (n) => {
      logger.info({ applied: n }, "Migrations concluídas");
      await pool.end();
      process.exit(0);
    })
    .catch(async (err) => {
      logger.error({ err }, "Falha ao aplicar migrations");
      await pool.end().catch(() => undefined);
      process.exit(1);
    });
}
