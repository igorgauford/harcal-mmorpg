import { Router, type Request, type Response, type NextFunction } from "express";
import { pool } from "../database/pool";
import { AppError, ErrorCode } from "@harcal/shared";

/**
 * Rotas HTTP de economia (Etapa 9).
 * GET /ranking — ranking público de personagens (nome, nível, XP),
 * paginado. Sem e-mail nem dados de conta: só o personagem em jogo.
 */
export function createEconomyRouter(): Router {
  const router = Router();

  router.get(
    "/ranking",
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const page = Math.max(1, Number(req.query.page ?? 1) || 1);
        const size = Math.min(50, Math.max(1, Number(req.query.size ?? 10) || 10));
        const { rows: countRows } = await pool.query<{ total: string }>(
          "SELECT COUNT(*)::text AS total FROM characters WHERE deleted_at IS NULL",
        );
        const { rows } = await pool.query<{
          name: string;
          level: number;
          xp: number;
        }>(
          `SELECT name, level, xp FROM characters
            WHERE deleted_at IS NULL
            ORDER BY level DESC, xp DESC, created_at ASC
            LIMIT $1 OFFSET $2`,
          [size, (page - 1) * size],
        );
        res.json({
          page,
          size,
          total: Number(countRows[0]?.total ?? 0),
          entries: rows.map((r, i) => ({
            position: (page - 1) * size + i + 1,
            name: r.name,
            level: r.level,
            xp: r.xp,
          })),
        });
      } catch (err) {
        next(
          err instanceof AppError
            ? err
            : new AppError("Falha ao carregar o ranking", ErrorCode.UNKNOWN, 500),
        );
      }
    },
  );

  return router;
}
