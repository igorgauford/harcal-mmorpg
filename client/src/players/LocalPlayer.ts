import {
  PlayerConstants,
  directionFromVector,
  moveWithCollision,
  type Direction,
  type MapData,
} from "@harcal/shared";
import type { CharacterDrawState } from "../entities/EntityRenderer";

/**
 * Jogador LOCAL: PREDIÇÃO do lado do cliente (Etapas 2/3).
 * O movimento é calculado localmente com as MESMAS funções e a MESMA
 * velocidade que o servidor usa, para responder ao dedo/tecla sem
 * atraso; a posição oficial é a do servidor e `reconcile()` corrige a
 * predição quando ela diverge (snap se longe, ajuste suave se perto).
 * A cena envia apenas o vetor de entrada à rede (nunca a posição).
 */
export class LocalPlayer implements CharacterDrawState {
  x: number;
  y: number;
  dir: Direction = "down";
  moving = false;
  animTimeMs = 0;
  name: string;
  nameColor = "#ffe9a8";
  private map: MapData;

  constructor(map: MapData, name: string, x: number, y: number) {
    this.map = map;
    this.name = name;
    this.x = x;
    this.y = y;
  }

  /** Avança a predição em um quadro. `vec` é o vetor de entrada [-1,1]. */
  update(deltaMs: number, vec: { x: number; y: number }): void {
    const hasInput = Math.abs(vec.x) > 0.001 || Math.abs(vec.y) > 0.001;
    if (hasInput) {
      const dir = directionFromVector(vec.x, vec.y);
      if (dir) this.dir = dir;
      // O vetor já carrega a intensidade (teclado = módulo 1;
      // joystick analógico = módulo <= 1): deslocamento = vetor × dist.
      const dist = (PlayerConstants.SPEED_PX_PER_SEC * deltaMs) / 1000;
      const next = moveWithCollision(
        this.map,
        this.x,
        this.y,
        vec.x * dist,
        vec.y * dist,
        PlayerConstants.COLLISION_HALF_WIDTH,
      );
      this.moving = next.x !== this.x || next.y !== this.y;
      this.x = next.x;
      this.y = next.y;
      if (this.moving) this.animTimeMs += deltaMs;
    } else {
      this.moving = false;
    }
  }

  /**
   * Reconcilia a predição com a posição oficial do servidor:
   * - divergência grande (> 64 px): snap (algo sério divergiu);
   * - divergência pequena: corrige 25% do caminho por chamada.
   */
  reconcile(serverX: number, serverY: number): void {
    const dx = serverX - this.x;
    const dy = serverY - this.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 64) {
      this.x = serverX;
      this.y = serverY;
    } else if (dist > 3) {
      this.x += dx * 0.25;
      this.y += dy * 0.25;
    }
  }

  /** Teleporte local (nascimento/troca de mapa) — uso das cenas. */
  setPosition(x: number, y: number): void {
    this.x = x;
    this.y = y;
  }

  /** Troca o mapa usado na colisão (troca de mapa — Etapa 5). */
  setMap(map: MapData): void {
    this.map = map;
  }
}
