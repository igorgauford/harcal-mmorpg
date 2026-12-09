import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import type { MapData } from "@harcal/shared";
import { logger } from "../logger";

/**
 * Serviço de MAPAS do servidor (Etapas 3/5).
 *
 * Carrega os dados de um mapa (JSON em server/data/maps) SOB DEMANDA:
 * o mapa só entra em memória quando a primeira sala dele é criada e é
 * descarregado quando a última sala fecha — o servidor nunca carrega o
 * mundo inteiro de uma vez. Os dados carregados são a verdade de
 * colisão/portais/NPCs usada pela simulação.
 */
const MAPS_DIR = path.resolve(__dirname, "../../data/maps");

const cache = new Map<string, MapData>();
const refCount = new Map<string, number>();

/** Carrega (ou reutiliza) os dados de um mapa, registrando um usuário. */
export function acquireMap(mapId: string): MapData {
  const existing = cache.get(mapId);
  if (existing) {
    refCount.set(mapId, (refCount.get(mapId) ?? 0) + 1);
    return existing;
  }
  const file = path.join(MAPS_DIR, `${mapId}.json`);
  if (!existsSync(file)) {
    throw new Error(`Mapa não encontrado: ${mapId} (${file})`);
  }
  const data = JSON.parse(readFileSync(file, "utf8")) as MapData;
  cache.set(mapId, data);
  refCount.set(mapId, 1);
  logger.info({ mapId, size: `${data.width}x${data.height}` }, "Mapa carregado sob demanda");
  return data;
}

/** Libera um uso do mapa; descarrega quando ninguém mais usa. */
export function releaseMap(mapId: string): void {
  const count = (refCount.get(mapId) ?? 0) - 1;
  if (count <= 0) {
    cache.delete(mapId);
    refCount.delete(mapId);
    logger.info({ mapId }, "Mapa descarregado (sem salas ativas)");
  } else {
    refCount.set(mapId, count);
  }
}

/** Mapa atualmente em memória (sem adquirir referência). */
export function peekMap(mapId: string): MapData | undefined {
  return cache.get(mapId);
}

/** Ids dos mapas carregados neste momento (diagnóstico/testes). */
export function loadedMapIds(): string[] {
  return [...cache.keys()];
}
