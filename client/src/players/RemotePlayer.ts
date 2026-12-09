import {
  directionFromVector,
  type Direction,
} from "@harcal/shared";
import type { CharacterDrawState } from "../entities/EntityRenderer";

interface Snapshot {
  t: number;
  x: number;
  y: number;
}

/** Atraso de interpolação: renderizamos o remoto ~120 ms "no passado". */
const INTERPOLATION_DELAY_MS = 120;

/**
 * Jogador REMOTO (Etapa 3): INTERPOLAÇÃO por buffer de snapshots.
 * Cada posição recebida do estado vira um snapshot com timestamp; a
 * renderização amostra o instante (agora - atraso) entre dois
 * snapshots, gerando movimento suave mesmo com patch de 20 Hz e
 * jitter de rede. A direção/animação vêm do delta entre snapshots.
 */
export class RemotePlayer implements CharacterDrawState {
  x: number;
  y: number;
  dir: Direction = "down";
  moving = false;
  animTimeMs = 0;
  name: string;
  private readonly snapshots: Snapshot[] = [];

  constructor(name: string, x: number, y: number) {
    this.name = name;
    this.x = x;
    this.y = y;
    this.snapshots.push({ t: performance.now(), x, y });
  }

  /** Registra uma nova posição autoritativa recebida do servidor. */
  setTarget(x: number, y: number): void {
    const last = this.snapshots[this.snapshots.length - 1];
    if (last && Math.abs(last.x - x) < 0.01 && Math.abs(last.y - y) < 0.01) return;
    this.snapshots.push({ t: performance.now(), x, y });
    if (this.snapshots.length > 30) this.snapshots.shift();
  }

  update(deltaMs: number): void {
    const renderTime = performance.now() - INTERPOLATION_DELAY_MS;
    const snaps = this.snapshots;
    if (snaps.length === 0) return;

    let a = snaps[0]!;
    let b = snaps[snaps.length - 1]!;
    for (let i = 0; i < snaps.length - 1; i++) {
      if (snaps[i]!.t <= renderTime && snaps[i + 1]!.t >= renderTime) {
        a = snaps[i]!;
        b = snaps[i + 1]!;
        break;
      }
    }
    while (snaps.length > 2 && snaps[1]!.t <= renderTime) snaps.shift();

    let x = b.x;
    let y = b.y;
    if (b.t > a.t && renderTime <= b.t) {
      const f = Math.max(0, Math.min(1, (renderTime - a.t) / (b.t - a.t)));
      x = a.x + (b.x - a.x) * f;
      y = a.y + (b.y - a.y) * f;
    }

    const dx = x - this.x;
    const dy = y - this.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.6) {
      const dir = directionFromVector(dx, dy);
      if (dir) this.dir = dir;
      this.x = x;
      this.y = y;
      this.moving = true;
      this.animTimeMs += deltaMs;
    } else {
      this.moving = false;
    }
  }
}
