import { Router, type NextFunction, type Response } from "express";
import { AppError } from "@harcal/shared";
import { requireAuth, type AuthedRequest } from "../accounts/routes";
import {
  blockAccount,
  createClan,
  getMyClan,
  getPublicProfile,
  joinClan,
  leaveClan,
  listClans,
  listFriends,
  removeFriend,
  reportAccount,
  requestFriend,
  respondFriend,
  unblockAccount,
} from "./service";

/**
 * Rotas HTTP sociais (Etapa 10) — todas exigem conta autenticada
 * (Bearer), exceto o perfil público, que é de leitura e não expõe
 * dados da conta.
 */
const wrap =
  (fn: (req: AuthedRequest, res: Response) => Promise<void>) =>
  (req: AuthedRequest, res: Response, next: NextFunction): void => {
    fn(req, res).catch(next);
  };

function bodyName(req: AuthedRequest): string {
  const name = (req.body as { name?: unknown })?.name;
  if (typeof name !== "string" || !name.trim()) {
    throw new AppError("Informe o nome do personagem", undefined, 400);
  }
  return name;
}

export function createSocialRouter(): Router {
  const router = Router();

  router.post(
    "/friends/request",
    requireAuth,
    wrap(async (req, res) => {
      await requestFriend(req.accountId!, bodyName(req));
      res.status(201).json({ ok: true });
    }),
  );

  router.post(
    "/friends/respond",
    requireAuth,
    wrap(async (req, res) => {
      const accept = (req.body as { accept?: unknown })?.accept === true;
      await respondFriend(req.accountId!, bodyName(req), accept);
      res.json({ ok: true });
    }),
  );

  router.get(
    "/friends",
    requireAuth,
    wrap(async (req, res) => {
      res.json(await listFriends(req.accountId!));
    }),
  );

  router.delete(
    "/friends/:name",
    requireAuth,
    wrap(async (req, res) => {
      await removeFriend(req.accountId!, req.params.name!);
      res.status(204).send();
    }),
  );

  router.post(
    "/block",
    requireAuth,
    wrap(async (req, res) => {
      await blockAccount(req.accountId!, bodyName(req));
      res.status(201).json({ ok: true });
    }),
  );

  router.delete(
    "/block/:name",
    requireAuth,
    wrap(async (req, res) => {
      await unblockAccount(req.accountId!, req.params.name!);
      res.status(204).send();
    }),
  );

  router.post(
    "/report",
    requireAuth,
    wrap(async (req, res) => {
      const reason = (req.body as { reason?: unknown })?.reason;
      await reportAccount(
        req.accountId!,
        bodyName(req),
        typeof reason === "string" ? reason : "",
      );
      res.status(201).json({ ok: true });
    }),
  );

  router.post(
    "/clans",
    requireAuth,
    wrap(async (req, res) => {
      await createClan(req.accountId!, bodyName(req));
      res.status(201).json({ ok: true });
    }),
  );

  router.post(
    "/clans/join",
    requireAuth,
    wrap(async (req, res) => {
      await joinClan(req.accountId!, bodyName(req));
      res.json({ ok: true });
    }),
  );

  router.post(
    "/clans/leave",
    requireAuth,
    wrap(async (req, res) => {
      await leaveClan(req.accountId!);
      res.json({ ok: true });
    }),
  );

  router.get(
    "/clans",
    requireAuth,
    wrap(async (_req, res) => {
      res.json(await listClans());
    }),
  );

  router.get(
    "/clans/mine",
    requireAuth,
    wrap(async (req, res) => {
      res.json(await getMyClan(req.accountId!));
    }),
  );

  // Perfil público: sem autenticação, sem e-mail/dados de conta.
  router.get("/profile/:name", async (req, res, next) => {
    try {
      const profile = await getPublicProfile(req.params.name!);
      if (!profile) {
        res.status(404).json({ error: "Personagem não encontrado" });
        return;
      }
      res.json(profile);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
