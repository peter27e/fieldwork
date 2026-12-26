import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Mode, ModeContext } from './mode';
import { onCameraUse } from '../render/orbitUse';

/** What one scene of a mode with several does itself; `MultiSceneMode` passes everything through to the open one. */
export type ModeScene = Omit<Mode, 'id' | 'title' | 'scenes' | 'note' | 'version' | 'init' | 'currentScene' | 'setScene' | 'sceneOf'>;

export interface SceneHost {
  ctx: ModeContext;
  /** Controls, tools or legends changed structure. */
  bump(): void;
  /** Challenges solved so far, in all scenes. */
  passed: Set<string>;
  onPassed(id: string, title: string): void;
}

/** Camera, orbit controls and pointer of a scene. A scene that takes a press (`onDown` returns true) keeps it until the release. */
export abstract class SceneBase {
  protected readonly scene = new THREE.Scene();
  protected readonly camera = new THREE.PerspectiveCamera(42, 1, 0.05, 400);
  protected readonly orbit: OrbitControls;
  protected readonly ctx: ModeContext;
  protected readonly disposers: (() => void)[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private held: number | null = null;

  constructor(protected readonly host: SceneHost, eye: [number, number, number], target: [number, number, number] = [0, 0, 0]) {
    const ctx = (this.ctx = host.ctx);
    this.camera.position.set(...eye);
    this.orbit = new OrbitControls(this.camera, ctx.canvas);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.minDistance = 4;
    this.orbit.maxDistance = 70;
    this.orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    this.orbit.target.set(...target);
    this.orbit.update();
    this.orbit.saveState();
    onCameraUse(this.orbit, () => ctx.did('look'));
    this.bind();
  }

  /** Left press; true to keep the pointer for the scene. */
  protected abstract onDown(ray: THREE.Ray, e: PointerEvent): boolean;
  /** Moves while the scene holds the pointer. */
  protected abstract onDrag(ray: THREE.Ray, e: PointerEvent): void;
  protected abstract onRelease(e: PointerEvent): void;
  /** Whether the orbit controls work once the pointer is free again; not in a view with a camera of its own. */
  protected orbiting(): boolean {
    return true;
  }
  /** Moves without a button over the canvas, or null when the pointer has left it. */
  protected onHover(ray: THREE.Ray | null): void {
    void ray;
  }

  protected rayAt(clientX: number, clientY: number): THREE.Ray {
    const r = this.ctx.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.ray.clone();
  }

  get dragging(): boolean {
    return this.held !== null;
  }

  private bind(): void {
    const { canvas } = this.ctx;
    const down = (e: PointerEvent): void => {
      if (e.button !== 0 || this.held !== null || this.ctx.uiBusy()) return;
      if (!this.onDown(this.rayAt(e.clientX, e.clientY), e)) return;
      this.held = e.pointerId;
      this.orbit.enabled = false; // keep OrbitControls out of it
      e.stopPropagation();
    };
    const move = (e: PointerEvent): void => {
      if (this.held === e.pointerId) this.onDrag(this.rayAt(e.clientX, e.clientY), e);
      else if (this.held === null && e.buttons === 0) this.onHover(e.target === canvas ? this.rayAt(e.clientX, e.clientY) : null);
    };
    const up = (e: PointerEvent): void => {
      if (this.held !== e.pointerId) return;
      this.held = null;
      this.orbit.enabled = this.orbiting();
      this.onRelease(e);
    };
    canvas.addEventListener('pointerdown', down, { capture: true });
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    this.disposers.push(() => {
      canvas.removeEventListener('pointerdown', down, { capture: true });
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      canvas.style.cursor = '';
    });
  }

  /** Share of the width by which the middle of the picture stands to the right: in a scene with a flat view beside it, the panels on the left cover more. */
  protected readonly aside: number = 0;

  protected resizeCamera(width: number, height: number): void {
    this.camera.aspect = width / height;
    if (this.aside !== 0) this.camera.setViewOffset(width, height, -this.aside * width, 0, width, height);
    this.camera.updateProjectionMatrix();
  }

  setCamera(position: [number, number, number], target: [number, number, number]): void {
    this.camera.position.set(...position);
    this.orbit.target.set(...target);
    this.orbit.minDistance = Math.min(this.orbit.minDistance, this.camera.position.distanceTo(this.orbit.target));
    this.orbit.update();
  }

  protected disposeBase(): void {
    for (const d of this.disposers) d();
    this.disposers.length = 0;
    this.orbit.dispose();
  }
}

/** A number for TeX, without a misleading "−0". */
export function texNum(x: number, digits = 3): string {
  const s = Number(x.toPrecision(digits));
  const a = Math.abs(s);
  if (a !== 0 && (a >= 1e5 || a < 1e-3)) {
    const [m, e] = s.toExponential(digits - 1).split('e');
    return `${Number(m)}\\cdot 10^{${Number(e)}}`;
  }
  return String(Object.is(s, -0) ? 0 : s);
}
