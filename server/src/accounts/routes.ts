import { Router, type NextFunction, type Request, type Response } from "express";
import { AppError, ErrorCode } from "@harcal/shared";
import { verifyAccessToken } from "./tokens";
import {
  createCharacter,
  deleteCharacter,
  getAccountPublic,
  listCharacters,
  loginAccount,
  logoutAccount,
  refreshSession,
  registerAccount,
} from "./service";

/**
 * Rotas HTTP de CONTAS E PERSONAGENS (Etapa 4).
 * Base: /auth e /characters. Respostas de erro seguem o formato
 * padrão { error: { code, message } } via errorHandler global.
 * Nenhuma resposta inclui senha ou hash (o serviço só devolve os
 * tipos públicos do @harcal/shared).
 */
export interface AuthedRequest extends Request {
  accountId?: string;
  accountRole?: string;
}

/** Middleware: exige Bearer <accessToken> válido. */
export function requireAuth(
  req: AuthedRequest,
  _res: Response,
  next: NextFunction,
): void {
  const header = req.header("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const payload = token ? verifyAccessToken(token) : null;
  if (!payload) {
    next(new AppError("Não autenticado", ErrorCode.UNAUTHORIZED, 401));
    return;
  }
  req.accountId = payload.sub;
  req.accountRole = payload.role;
  next();
}

const wrap =
  (fn: (req: AuthedRequest, res: Response) => Promise<void>) =>
  (req: AuthedRequest, res: Response, next: NextFunction): void => {
    fn(req, res).catch(next);
  };

export function createAccountsRouter(): Router {
  const router = Router();

  router.post(
    "/auth/register",
    wrap(async (req, res) => {
      const tokens = await registerAccount(req.body?.email, req.body?.password);
      res.status(201).json(tokens);
    }),
  );

  router.post(
    "/auth/login",
    wrap(async (req, res) => {
      const tokens = await loginAccount(req.body?.email, req.body?.password);
      res.json(tokens);
    }),
  );

  router.post(
    "/auth/refresh",
    wrap(async (req, res) => {
      const tokens = await refreshSession(req.body?.refreshToken);
      res.json(tokens);
    }),
  );

  router.post(
    "/auth/logout",
    wrap(async (req, res) => {
      await logoutAccount(req.body?.refreshToken);
      res.status(204).send();
    }),
  );

  router.get(
    "/auth/me",
    requireAuth,
    wrap(async (req, res) => {
      res.json(await getAccountPublic(req.accountId!));
    }),
  );

  router.get(
    "/characters",
    requireAuth,
    wrap(async (req, res) => {
      res.json(await listCharacters(req.accountId!));
    }),
  );

  router.post(
    "/characters",
    requireAuth,
    wrap(async (req, res) => {
      const character = await createCharacter(
        req.accountId!,
        req.body?.name,
        req.body?.appearance ?? "hero_male",
      );
      res.status(201).json(character);
    }),
  );

  router.delete(
    "/characters/:id",
    requireAuth,
    wrap(async (req, res) => {
      await deleteCharacter(req.accountId!, req.params.id!, req.body?.confirmName);
      res.status(204).send();
    }),
  );

  return router;
}
