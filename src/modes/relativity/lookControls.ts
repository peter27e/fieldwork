import * as THREE from 'three/webgpu';
import type { Vec3 } from '../../physics/core/vec3';
import type { ModeContext } from '../mode';

export interface Look {
  /** Angle from +x towards +z, and up from the horizon, radians. */
  yaw: number;
  pitch: number;
  /** Vertical field of view, degrees. */
  fov: number;
}

const MAX_PITCH = 1.54;
const MIN_FOV = 12;
const MAX_FOV = 100;

/** First-person view: drag to look around, scroll to zoom. The camera stays at the origin; the world is drawn relative to it. */
export class LookControls {
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.05, 1e5);
  enabled = true;
  private look: Look;
  private held: { id: number; x: number; y: number } | null = null;
  private readonly off: (() => void)[] = [];

  constructor(private readonly ctx: ModeContext, private home: Look) {
    this.look = { ...home };
    this.apply();
    const { canvas } = ctx;
    const on = <E extends Event>(target: EventTarget, type: string, f: (e: E) => void, options?: AddEventListenerOptions): void => {
      target.addEventListener(type, f as EventListener, options);
      this.off.push(() => target.removeEventListener(type, f as EventListener, options));
    };
    on<PointerEvent>(canvas, 'pointerdown', (e) => {
      if (!this.enabled || e.button !== 0 || this.held || ctx.uiBusy()) return;
      this.held = { id: e.pointerId, x: e.clientX, y: e.clientY };
      canvas.style.cursor = 'grabbing';
    });
    on<PointerEvent>(window, 'pointermove', (e) => {
      if (this.held?.id !== e.pointerId) return;
      const perPixel = (this.look.fov * Math.PI) / 180 / canvas.clientHeight;
      this.look.yaw -= (e.clientX - this.held.x) * perPixel;
      this.look.pitch += (e.clientY - this.held.y) * perPixel;
      this.held = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this.apply();
      ctx.did('look');
    });
    const up = (e: PointerEvent): void => {
      if (this.held?.id !== e.pointerId) return;
      this.held = null;
      canvas.style.cursor = '';
    };
    on(window, 'pointerup', up);
    on(window, 'pointercancel', up);
    on<WheelEvent>(canvas, 'wheel', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      this.look.fov *= Math.exp(0.001 * e.deltaY);
      this.apply();
    }, { passive: false });
  }

  private apply(): void {
    const l = this.look;
    l.pitch = Math.min(MAX_PITCH, Math.max(-MAX_PITCH, l.pitch));
    l.yaw = Math.atan2(Math.sin(l.yaw), Math.cos(l.yaw));
    l.fov = Math.min(MAX_FOV, Math.max(MIN_FOV, l.fov));
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(new THREE.Vector3(...this.forward()));
    this.camera.fov = l.fov;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  forward(): Vec3 {
    const { yaw, pitch } = this.look;
    return [Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw)];
  }

  right(): Vec3 {
    return [-Math.sin(this.look.yaw), 0, Math.cos(this.look.yaw)];
  }

  /** The view `reset` returns to; also goes there. */
  setHome(home: Look): void {
    this.home = { ...home };
    this.reset();
  }

  reset(): void {
    this.look = { ...this.home };
    this.apply();
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / height;
    this.apply();
  }

  pose(): Look {
    return { ...this.look };
  }

  /** A saved view; anything that is not one is ignored. */
  restore(p: unknown): void {
    const l = p as Partial<Look> | null | undefined;
    if (!l || ![l.yaw, l.pitch, l.fov].every(Number.isFinite)) return;
    this.look = { yaw: l.yaw!, pitch: l.pitch!, fov: l.fov! };
    this.apply();
  }

  dispose(): void {
    for (const f of this.off) f();
    this.ctx.canvas.style.cursor = '';
  }
}
