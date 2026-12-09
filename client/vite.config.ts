import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const clientDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Vite do cliente.
 * - Desenvolvimento: `npm run dev` -> http://localhost:5173 (com HMR).
 * - Produção: `npm run build` gera client/dist (arquivos estáticos);
 *   `npm run preview` serve esse build localmente para conferência.
 *
 * Alias: o cliente importa o @harcal/shared a partir do CÓDIGO-FONTE
 * (shared/src), padrão de monorepo — assim o Vite transpila os contratos
 * junto com o cliente, sem depender da análise de exports do pacote
 * CommonJS compilado. O servidor, em Node, consome o shared/dist (CJS).
 */
export default defineConfig({
  resolve: {
    alias: {
      "@harcal/shared": path.resolve(clientDir, "../shared/src/index.ts"),
    },
  },
  server: {
    port: 5173,
    host: true,
  },
  preview: {
    port: 4173,
    host: true,
  },
  build: {
    outDir: "dist",
    sourcemap: true,
  },
});
