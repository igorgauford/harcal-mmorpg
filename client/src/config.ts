/**
 * Configuração do cliente, lida das variáveis VITE_* (ver .env.example).
 * Prioridade:
 * 1. VITE_COLYSEUS_URL / VITE_API_URL definidas no build.
 * 2. Build de PRODUÇÃO sem variáveis: a MESMA origem da página —
 *    no deploy de serviço único o servidor Express serve o cliente
 *    e a API/WS na mesma porta (ver server/src/static-client.ts).
 * 3. Desenvolvimento: o servidor local em ws://localhost:2567
 *    (o cliente roda no Vite, porta 5173).
 */
function defaultColyseusUrl(): string {
  if (import.meta.env.PROD && typeof location !== "undefined") {
    const scheme = location.protocol === "https:" ? "wss:" : "ws:";
    return `${scheme}//${location.host}`;
  }
  return "ws://localhost:2567";
}

const colyseusUrl =
  (import.meta.env.VITE_COLYSEUS_URL as string | undefined) ??
  defaultColyseusUrl();

export const clientConfig = {
  /** URL WebSocket do servidor Colyseus. */
  colyseusUrl,
  /** URL HTTP da API (contas/personagens): mesmo host, ws->http. */
  apiUrl:
    (import.meta.env.VITE_API_URL as string | undefined) ??
    colyseusUrl.replace(/^ws/, "http"),
  /** Nível de log do cliente: debug | info | warn | error. */
  logLevel:
    (import.meta.env.VITE_LOG_LEVEL as string | undefined) ?? "debug",
} as const;
