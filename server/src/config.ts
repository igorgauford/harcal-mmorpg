import path from "node:path";
import dotenv from "dotenv";
import { NetworkConstants } from "@harcal/shared";

// O .env fica na RAIZ do monorepo (ver .env.example).
// Funciona igual em dev (src/) e em produção (dist/): dois níveis acima.
// EXCEÇÃO: sob teste o .env NÃO é lido — os testes são herméticos
// (cada suíte injeta o próprio env) e o .env do operador é config de
// PRODUÇÃO. Sem esta guarda, o ALLOW_GUESTS=false de produção vazava
// duas vezes: (1) para o servidor que a suíte sobe com NODE_ENV=test
// e (2) para o PRÓPRIO processo de teste que importa módulos de src/
// (ex.: items/catalog -> logger -> config) e depois espalha o
// process.env contaminado ao spawnar o servidor — derrubando as
// suítes de sala com 401 (convidados negados). NODE_TEST_CONTEXT é
// definido pelo runner (node/tsx --test) nos processos de teste.
const underTest =
  process.env.NODE_ENV === "test" || process.env.NODE_TEST_CONTEXT !== undefined;
if (!underTest) {
  dotenv.config({ path: path.resolve(__dirname, "../../.env") });
}

export type NodeEnv = "development" | "production" | "test";

const env = (process.env.NODE_ENV ?? "development") as NodeEnv;

const DEV_JWT_SECRET = "dev-secret-troque-em-producao";

/**
 * Auditoria de segurança (Etapa 12): em PRODUÇÃO o servidor se recusa
 * a subir sem um JWT_SECRET próprio — o segredo de desenvolvimento é
 * público (está no código) e assinaria tokens forjados. Fora de
 * produção, o padrão de dev é aceito para não travar o fluxo local.
 */
function resolveJwtSecret(nodeEnv: NodeEnv): string {
  const secret = process.env.JWT_SECRET;
  if (nodeEnv === "production") {
    if (!secret || secret === DEV_JWT_SECRET || secret.length < 32) {
      throw new Error(
        "JWT_SECRET é obrigatório em produção (mín. 32 caracteres, diferente do padrão de desenvolvimento).",
      );
    }
    return secret;
  }
  return secret ?? DEV_JWT_SECRET;
}

/**
 * Lista de e-mails GM da env GM_EMAILS (separados por vírgula).
 * Normaliza para minúsculas (os e-mails de conta são gravados assim)
 * e ignora entradas vazias. Sem a variável, o conjunto é vazio e
 * ninguém é promovido — nenhum e-mail é hardcoded no código.
 */
function parseGmEmails(raw: string | undefined): ReadonlySet<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter((email) => email.length > 0),
  );
}

/**
 * Configuração central do servidor, lida uma única vez na inicialização.
 * Desenvolvimento e produção diferem por NODE_ENV e pelas variáveis:
 * - development: LOG_LEVEL padrão "debug", stacks de erro visíveis nas respostas.
 * - production:  LOG_LEVEL padrão "info", stacks NUNCA vazam para o cliente.
 */
export const config = {
  env,
  isProd: env === "production",
  isDev: env === "development",
  port: Number(process.env.PORT ?? NetworkConstants.DEFAULT_PORT),
  databaseUrl:
    process.env.DATABASE_URL ??
    "postgres://harcal:harcal@localhost:5432/harcal",
  logLevel:
    process.env.LOG_LEVEL ?? (env === "production" ? "info" : "debug"),
  /** Limite de jogadores por sala (env ROOM_MAX_CLIENTS). */
  roomMaxClients: Number(
    process.env.ROOM_MAX_CLIENTS ?? NetworkConstants.MAX_PLAYERS_PER_ROOM,
  ),
  /** Janela de reconexão em segundos (env RECONNECT_WINDOW_SECONDS). */
  reconnectWindowSeconds: Number(
    process.env.RECONNECT_WINDOW_SECONDS ?? NetworkConstants.RECONNECT_WINDOW_SECONDS,
  ),
  /** Segredo de assinatura dos tokens de acesso (env JWT_SECRET). NUNCA no frontend. */
  jwtSecret: resolveJwtSecret(env),
  /** Validade do token de acesso, em segundos (env ACCESS_TOKEN_TTL_SECONDS). */
  accessTokenTtlSeconds: Number(process.env.ACCESS_TOKEN_TTL_SECONDS ?? 3600),
  /** Validade do token de atualização (refresh), em dias (env REFRESH_TOKEN_TTL_DAYS). */
  refreshTokenTtlDays: Number(process.env.REFRESH_TOKEN_TTL_DAYS ?? 30),
  /**
   * Permite entrar no mundo SEM conta (modo convidado).
   * Padrão: permitido fora de produção; em produção o padrão é exigir conta.
   * Sobrescreva com env ALLOW_GUESTS=true/false.
   */
  allowGuests:
    process.env.ALLOW_GUESTS !== undefined
      ? process.env.ALLOW_GUESTS === "true"
      : env !== "production",
  /**
   * E-mails com direito a GM (role máxima "admin") — env GM_EMAILS.
   * A promoção é aplicada no cadastro e no login, de forma
   * idempotente e registrada em log (accounts/service.ensureGmRole).
   * A moderação do jogo é por ROLE de conta, nunca por nome.
   */
  gmEmails: parseGmEmails(process.env.GM_EMAILS),
} as const;

export type ServerConfig = typeof config;
