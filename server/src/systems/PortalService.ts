import { randomBytes } from "node:crypto";
import { logger } from "../logger";

/**
 * Serviço de PORTAIS (Etapa 5) — transferência validada entre mapas.
 *
 * Quando um jogador pisa num tile de portal, o servidor emite um
 * código de uso único e curta duração, ligado ao destino exato
 * (mapa + tile de chegada). O cliente entra na sala do novo mapa
 * apresentando o código; o `onJoin` o consome e valida. Sem um
 * código válido, ninguém nasce no ponto de chegada de um portal —
 * o cliente não pode se teleportar por conta própria.
 */
export interface PortalTransfer {
  toMap: string;
  /** Tile de chegada no mapa de destino. */
  targetX: number;
  targetY: number;
  expiresAt: number;
}

const TTL_MS = 30_000;
const transfers = new Map<string, PortalTransfer>();

/** Emite um código de transferência para o destino dado. */
export function issuePortalTransfer(toMap: string, targetX: number, targetY: number): string {
  // Limpeza preguiçosa de códigos expirados.
  const now = Date.now();
  for (const [code, t] of transfers) {
    if (t.expiresAt < now) transfers.delete(code);
  }
  const code = randomBytes(16).toString("hex");
  transfers.set(code, { toMap, targetX, targetY, expiresAt: now + TTL_MS });
  logger.debug({ toMap, targetX, targetY }, "Código de portal emitido");
  return code;
}

/** Consome um código (uso único). Devolve null se inválido/expirado. */
export function consumePortalTransfer(code: string): PortalTransfer | null {
  const transfer = transfers.get(code);
  if (!transfer) return null;
  transfers.delete(code);
  if (transfer.expiresAt < Date.now()) {
    logger.warn("Código de portal expirado rejeitado");
    return null;
  }
  return transfer;
}
