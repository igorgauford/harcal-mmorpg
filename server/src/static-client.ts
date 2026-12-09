import { existsSync } from "node:fs";
import path from "node:path";
import express, { type Express } from "express";
import { logger } from "./logger";

/**
 * Cliente web servido pelo próprio servidor (deploy de serviço único).
 *
 * Em PRODUÇÃO, o Express serve os arquivos estáticos do build do
 * cliente (client/dist) e aplica o fallback SPA: qualquer GET de
 * navegação (sem extensão de arquivo e fora dos prefixos de API)
 * recebe o index.html, para as rotas internas do cliente funcionarem
 * ao recarregar a página.
 *
 * Fora de produção NADA muda: o desenvolvimento continua com o Vite
 * em http://localhost:5173 (HMR) e este módulo fica desligado.
 *
 * Prefixos que NUNCA caem no fallback (são API/WS de verdade):
 * - /auth, /characters: contas e personagens (accounts/routes)
 * - /social: amigos/clãs/perfis (montado em /social)
 * - /ranking: ranking público (economy/routes)
 * - /health: verificação de saúde
 * - /matchmake: matchmaking HTTP do Colyseus (o cliente WS usa POST)
 */
export const API_PATH_PREFIXES = [
  "/auth",
  "/characters",
  "/social",
  "/ranking",
  "/health",
  "/matchmake",
] as const;

export interface ClientStaticOptions {
  /** Pasta do build do cliente (onde está o index.html). */
  distDir: string;
  /** Só liga em produção; desligado, a função não registra nada. */
  enabled: boolean;
  /** Prefixos de API preservados (padrão: API_PATH_PREFIXES). */
  apiPrefixes?: readonly string[];
}

/**
 * Caminho padrão do build do cliente a partir deste arquivo.
 * Funciona igual em dev (server/src) e em produção (server/dist):
 * dois níveis acima está a raiz do monorepo.
 */
export function defaultClientDistDir(): string {
  return path.resolve(__dirname, "../../client/dist");
}

function isApiPath(reqPath: string, prefixes: readonly string[]): boolean {
  return prefixes.some(
    (prefix) => reqPath === prefix || reqPath.startsWith(`${prefix}/`),
  );
}

/**
 * Registra o serviço estático do cliente no app Express.
 * Retorna true se o cliente está sendo servido (habilitado + dist
 * presente); se o dist não existir, apenas avisa no log e retorna
 * false — o servidor de API/WS continua no ar normalmente.
 *
 * Deve ser chamado DEPOIS das rotas de API e ANTES do
 * notFoundHandler, para o 404 JSON continuar valendo para a API.
 */
export function registerClientStatic(
  app: Express,
  options: ClientStaticOptions,
): boolean {
  if (!options.enabled) return false;

  const indexFile = path.join(options.distDir, "index.html");
  if (!existsSync(indexFile)) {
    logger.warn(
      { distDir: options.distDir },
      "Build do cliente não encontrado; servidor segue só com API/WS (rode `npm run build`)",
    );
    return false;
  }

  const prefixes = options.apiPrefixes ?? API_PATH_PREFIXES;

  // Arquivos reais do build (JS/CSS/assets). `index: false` porque a
  // raiz "/" também passa pelo fallback abaixo, de forma uniforme.
  app.use(
    express.static(options.distDir, {
      index: false,
      maxAge: "1d",
      immutable: false,
    }),
  );

  // Fallback SPA: GET de navegação (sem extensão de arquivo, fora da
  // API, pedindo HTML) recebe o index.html. Todo o resto segue para o
  // notFoundHandler e mantém o 404 JSON padrão.
  app.use((req, res, next) => {
    if (req.method !== "GET") return next();
    if (isApiPath(req.path, prefixes)) return next();
    if (path.extname(req.path) !== "") return next();
    const accept = req.headers.accept ?? "";
    if (!accept.includes("text/html") && !accept.includes("*/*")) {
      return next();
    }
    res.sendFile(indexFile);
  });

  logger.info(
    { distDir: options.distDir },
    "Cliente web sendo servido pelo servidor (serviço único)",
  );
  return true;
}
