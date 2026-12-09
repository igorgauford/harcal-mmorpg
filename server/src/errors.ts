import type { NextFunction, Request, Response } from "express";
import { AppError, ErrorCode, type ApiErrorBody } from "@harcal/shared";
import { config } from "./config";
import { logger } from "./logger";

/** 404 padronizado para rotas HTTP desconhecidas. */
export function notFoundHandler(req: Request, res: Response): void {
  const body: ApiErrorBody = {
    error: {
      code: ErrorCode.NOT_FOUND,
      message: `Rota não encontrada: ${req.method} ${req.path}`,
    },
  };
  res.status(404).json(body);
}

/**
 * Handler global de erros das rotas HTTP.
 * - Loga sempre o erro completo (com stack) no servidor.
 * - Responde com o corpo padrão { error: { code, message } }.
 * - Em produção, erros NÃO operacionais viram "Erro interno do servidor"
 *   e a stack nunca é incluída na resposta.
 */
export function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const appError =
    err instanceof AppError
      ? err
      : new AppError(err.message || "Erro interno", ErrorCode.UNKNOWN, 500, false);

  logger.error(
    { err, code: appError.code, method: req.method, path: req.path },
    "Erro tratado pelo handler global",
  );

  const body: ApiErrorBody = {
    error: {
      code: appError.code,
      message:
        config.isProd && !appError.isOperational
          ? "Erro interno do servidor"
          : appError.message,
      ...(config.isProd ? {} : { stack: appError.stack }),
    },
  };
  res.status(appError.statusCode).json(body);
}

/**
 * Tratamento de erros não tratados do processo:
 * - unhandledRejection: loga e segue (não derruba o servidor).
 * - uncaughtException: loga como fatal e encerra (estado inconsistente).
 */
export function registerProcessErrorHandlers(): void {
  process.on("unhandledRejection", (reason) => {
    logger.error({ reason }, "unhandledRejection (promise sem catch)");
  });
  process.on("uncaughtException", (err) => {
    logger.fatal({ err }, "uncaughtException — encerrando o processo");
    process.exit(1);
  });
}
