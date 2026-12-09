import { pool } from "../database/pool";
import { logger } from "../logger";

/**
 * Serviço de CHAT (Etapa 10) — processo-wide, atravessa as salas:
 * cada sala registra seus clientes ao entrar e desregistra ao sair.
 * Canais: local (só a sala, via broadcast da própria sala), global
 * (todos os registrados) e privado (um personagem online).
 *
 * Proteções:
 * - identidade é a do SERVIDOR (nome do personagem na sessão), nunca
 *   a que o cliente alega;
 * - rate limit anti-spam por cliente (intervalo mínimo + janela);
 * - chat privado respeita BLOQUEIOS entre contas;
 * - comandos de moderação (/kick, /anunciar) exigem ROLE 'admin' da
 *   conta — nunca o nome do personagem.
 */
export interface ChatPayload {
  channel: "local" | "global" | "private" | "system";
  from: string;
  text: string;
  at: number;
}

interface RegisteredClient {
  sessionId: string;
  name: string;
  accountId?: string;
  role?: string;
  roomId: string;
  send: (payload: ChatPayload) => void;
  sendSystem: (text: string) => void;
  /** Envia mensagens de party (update/convite) ao cliente. */
  sendParty: (type: string, payload: unknown) => void;
  kick: () => void;
  lastSentAt: number;
  windowStart: number;
  windowCount: number;
}

/** Intervalo mínimo entre mensagens do mesmo cliente. */
const MIN_INTERVAL_MS = 500;
/** Máximo de mensagens por janela de 5 s. */
const WINDOW_MS = 5000;
const WINDOW_MAX = 5;
export const CHAT_MAX_LENGTH = 200;

const clients = new Map<string, RegisteredClient>();

/** Registra um cliente conectado (chamado pela sala no join). */
export function registerChatClient(entry: RegisteredClient): void {
  clients.set(entry.sessionId, entry);
}

/** Remove o registro (saída definitiva da sala). */
export function unregisterChatClient(sessionId: string): void {
  clients.delete(sessionId);
}

/** Quem está online (para amigos/party): por accountId. */
export function isAccountOnline(accountId: string): boolean {
  for (const c of clients.values()) if (c.accountId === accountId) return true;
  return false;
}

/** Notifica a conta (party): encontra o cliente online dela. */
export function notifyAccount(
  accountId: string,
  kind: "update" | "invite",
  payload: unknown,
): void {
  for (const c of clients.values()) {
    if (c.accountId === accountId) {
      c.sendParty(kind === "update" ? "party_update" : "party_invited", payload);
      return;
    }
  }
}

/** Cliente registrado pelo nome do personagem (online), se houver. */
export function findByCharacterName(name: string): RegisteredClient | undefined {
  const lower = name.toLowerCase();
  for (const c of clients.values()) {
    if (c.name.toLowerCase() === lower) return c;
  }
  return undefined;
}

/** Aplica o rate limit; devolve false se a mensagem deve cair. */
function passRateLimit(entry: RegisteredClient): boolean {
  const now = Date.now();
  if (now - entry.lastSentAt < MIN_INTERVAL_MS) return false;
  if (now - entry.windowStart > WINDOW_MS) {
    entry.windowStart = now;
    entry.windowCount = 0;
  }
  if (entry.windowCount >= WINDOW_MAX) return false;
  entry.lastSentAt = now;
  entry.windowCount += 1;
  return true;
}

/** Um dos dois bloqueou o outro? (só com contas dos dois lados) */
async function isBlockedEitherWay(
  aAccountId?: string,
  bAccountId?: string,
): Promise<boolean> {
  if (!aAccountId || !bAccountId) return false;
  const { rows } = await pool.query(
    `SELECT 1 FROM blocks
      WHERE (blocker_id = $1 AND blocked_id = $2)
         OR (blocker_id = $2 AND blocked_id = $1)`,
    [aAccountId, bAccountId],
  );
  return rows.length > 0;
}

export interface ChatSendRequest {
  channel: "local" | "global" | "private";
  text: string;
  to?: string;
}

/**
 * Processa o envio de um cliente. `broadcastLocal` é injetado pela
 * sala (o canal local é só dela). Devolve true se algo foi entregue.
 */
export async function handleChatSend(
  sessionId: string,
  request: ChatSendRequest,
  broadcastLocal: (payload: ChatPayload) => void,
): Promise<boolean> {
  const sender = clients.get(sessionId);
  if (!sender) return false;
  const text = typeof request?.text === "string" ? request.text.trim() : "";
  if (!text || text.length > CHAT_MAX_LENGTH) {
    sender.sendSystem("Mensagem inválida (vazia ou longa demais).");
    return false;
  }

  // Comandos de moderação (ROLE da conta, nunca o nome).
  if (text.startsWith("/")) {
    return handleCommand(sender, text);
  }

  if (!passRateLimit(sender)) {
    sender.sendSystem("Você está enviando mensagens rápido demais.");
    return false;
  }

  const payload: ChatPayload = {
    channel: request.channel,
    from: sender.name,
    text,
    at: Date.now(),
  };

  if (request.channel === "local") {
    broadcastLocal(payload);
    return true;
  }
  if (request.channel === "global") {
    for (const c of clients.values()) c.send(payload);
    return true;
  }
  if (request.channel === "private") {
    const targetName = typeof request.to === "string" ? request.to : "";
    const target = findByCharacterName(targetName);
    if (!target) {
      sender.sendSystem(`"${targetName}" não está online.`);
      return false;
    }
    if (await isBlockedEitherWay(sender.accountId, target.accountId)) {
      sender.sendSystem("Não foi possível entregar a mensagem.");
      return false;
    }
    target.send(payload);
    sender.send(payload); // o remetente vê a própria mensagem privada
    return true;
  }
  return false;
}

/** Comandos com / — moderação por ROLE de conta. */
function handleCommand(sender: RegisteredClient, text: string): boolean {
  const [command, ...rest] = text.slice(1).split(" ");
  const arg = rest.join(" ").trim();
  if (command === "kick" || command === "anunciar") {
    if (sender.role !== "admin") {
      sender.sendSystem("Comando restrito à administração.");
      return false;
    }
    if (command === "anunciar") {
      const payload: ChatPayload = {
        channel: "system",
        from: "Administração",
        text: arg,
        at: Date.now(),
      };
      for (const c of clients.values()) c.send(payload);
      return true;
    }
    // /kick <nome do personagem>
    const target = findByCharacterName(arg);
    if (!target) {
      sender.sendSystem(`"${arg}" não está online.`);
      return false;
    }
    logger.warn(
      { admin: sender.name, alvo: target.name },
      "Moderação: jogador expulso pelo chat",
    );
    target.sendSystem("Você foi removido do jogo pela administração.");
    target.kick();
    return true;
  }
  sender.sendSystem(`Comando desconhecido: /${command}`);
  return false;
}
