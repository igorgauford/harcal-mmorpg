/**
 * Sistema de ENTRADA do motor próprio — módulo independente.
 * Unifica teclado (WASD + setas) e controle mobile (joystick virtual
 * flutuante) num único vetor de movimento {x, y} em [-1, 1].
 *
 * Joystick: ao tocar/pressionar no canvas, a base aparece onde o dedo
 * encostou; arrastar define direção e intensidade (analógico); soltar
 * para na hora. O desenho do joystick é feito pela cena usando o
 * estado exposto aqui (screen-space).
 */
export interface JoystickState {
  active: boolean;
  baseX: number;
  baseY: number;
  knobX: number;
  knobY: number;
}

export class InputSystem {
  private readonly keys = new Set<string>();
  private readonly canvas: HTMLCanvasElement;
  private joyPointerId: number | null = null;
  private joyVec = { x: 0, y: 0 };
  readonly joystick: JoystickState = {
    active: false,
    baseX: 0,
    baseY: 0,
    knobX: 0,
    knobY: 0,
  };

  private static readonly JOY_RADIUS = 52;
  private static readonly DEADZONE = 0.22;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);
  }

  destroy(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.canvas.removeEventListener("pointercancel", this.onPointerUp);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const k = e.key.toLowerCase();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) {
      e.preventDefault();
    }
    this.keys.add(k);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.key.toLowerCase());
  };

  private canvasPos(e: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (this.joyPointerId !== null) return;
    const pos = this.canvasPos(e);
    this.joyPointerId = e.pointerId;
    this.joystick.active = true;
    this.joystick.baseX = pos.x;
    this.joystick.baseY = pos.y;
    this.joystick.knobX = pos.x;
    this.joystick.knobY = pos.y;
    this.joyVec = { x: 0, y: 0 };
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.joyPointerId) return;
    const pos = this.canvasPos(e);
    const dx = pos.x - this.joystick.baseX;
    const dy = pos.y - this.joystick.baseY;
    const len = Math.hypot(dx, dy);
    const max = InputSystem.JOY_RADIUS;
    const clamped = Math.min(len, max);
    const nx = len > 0 ? dx / len : 0;
    const ny = len > 0 ? dy / len : 0;
    this.joystick.knobX = this.joystick.baseX + nx * clamped;
    this.joystick.knobY = this.joystick.baseY + ny * clamped;
    const mag = clamped / max;
    this.joyVec =
      mag < InputSystem.DEADZONE ? { x: 0, y: 0 } : { x: nx * mag, y: ny * mag };
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.joyPointerId) return;
    this.joyPointerId = null;
    this.joystick.active = false;
    this.joyVec = { x: 0, y: 0 };
  };

  /** Vetor de movimento atual (teclado tem prioridade sobre o joystick). */
  getVector(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    if (this.keys.has("a") || this.keys.has("arrowleft")) x -= 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) x += 1;
    if (this.keys.has("w") || this.keys.has("arrowup")) y -= 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) y += 1;
    if (x !== 0 || y !== 0) {
      const len = Math.hypot(x, y);
      return { x: x / len, y: y / len };
    }
    return this.joyVec;
  }
}
