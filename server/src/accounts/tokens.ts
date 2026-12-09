import { createHmac, randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { config } from "../config";

/**
 * Tokens de sessão (Etapa 4):
 * - **Access token:** JWT HS256 de curta duração, assinado com
 *   `JWT_SECRET` (só no servidor — regra 14). Implementação mínima e
 *   auditável sobre node:crypto (sem dependência externa).
 * - **Refresh token:** valor aleatório opaco de 32 bytes; o banco
 *   guarda apenas o SHA-256 dele. É ele que permite "recuperar a
 *   sessão" sem digitar a senha de novo; logout revoga o refresh.
 */
export interface AccessTokenPayload {
  sub: string; // accountId
  role: string;
  exp: number; // epoch segundos
  iat: number;
}

const b64url = (buf: Buffer | string): string =>
  Buffer.from(buf).toString("base64url");

export function signAccessToken(accountId: string, role: string): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: AccessTokenPayload = {
    sub: accountId,
    role,
    iat: now,
    exp: now + config.accessTokenTtlSeconds,
  };
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(payload));
  const sig = createHmac("sha256", config.jwtSecret)
    .update(`${header}.${body}`)
    .digest("base64url");
  return `${header}.${body}.${sig}`;
}

/** Verifica assinatura e validade. Retorna o payload ou null. */
export function verifyAccessToken(token: string): AccessTokenPayload | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts as [string, string, string];
    const expected = createHmac("sha256", config.jwtSecret)
      .update(`${header}.${body}`)
      .digest("base64url");
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8"),
    ) as AccessTokenPayload;
    if (typeof payload.sub !== "string" || typeof payload.exp !== "number") {
      return null;
    }
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Gera um refresh token opaco (o valor cru vai UMA vez para o cliente). */
export function generateRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Hash armazenado no banco para um refresh token. */
export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
