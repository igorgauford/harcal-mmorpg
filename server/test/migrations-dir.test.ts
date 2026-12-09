import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  MIGRATIONS_DIR,
  resolveMigrationsDir,
} from "../src/database/migrate";

/**
 * Regressão do bug de deploy (verificação de produção):
 * o servidor compilado (dist/) não encontrava os .sql das migrations
 * e subia sem aplicar nenhuma — banco novo ficava sem tabelas.
 * A resolução da pasta precisa funcionar a partir do código-fonte
 * (testes/dev) e apontar para uma pasta real com os SQL numerados;
 * o caminho a partir do dist é exercitado na verificação manual de
 * produção (servidor compilado + banco vazio) e pela cópia dos .sql
 * no script de build do servidor.
 */
test("pasta de migrations resolve e contém os SQL numerados em ordem", () => {
  const dir = resolveMigrationsDir();
  assert.equal(dir, MIGRATIONS_DIR);
  assert.ok(existsSync(dir), `pasta deveria existir: ${dir}`);
  const files = readdirSync(dir)
    .filter((f) => /^\d+_.*\.sql$/.test(f))
    .sort();
  assert.ok(files.length >= 5, `esperava >= 5 migrations, achei ${files.length}`);
  assert.match(files[0]!, /^001_/);
  // Versões únicas e crescentes.
  const versions = files.map((f) => Number(f.slice(0, 3)));
  assert.deepEqual(versions, [...new Set(versions)].sort((a, b) => a - b));
  for (const file of files) {
    assert.ok(existsSync(path.join(dir, file)));
  }
});
