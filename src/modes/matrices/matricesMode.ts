import * as THREE from 'three/webgpu';
import { applyPose, poseOf } from '../../render/cameraPose';
import { onCameraUse } from '../../render/orbitUse';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { signal } from '../../ui/signals';
import { fmt } from '../../physics/core/format';
import { clampToRegion } from '../../physics/core/region';
import type { Vec3 } from '../../physics/core/vec3';
import { column, det3, frobenius3, identity3, mulVec3, type Mat3 } from '../../physics/matrices/mat3';
import { inverse3 } from '../../physics/matrices/svd';
import type { QualityState } from '../../app/quality';
import type { GuideStep,
  ActionSpec, ChallengeSpec, ChallengeStatus, ChoiceSpec, Diagnostic, FormulaSpec, InfoContent, LegendSpec, MatrixSpec, Mode,
  ModeContext, PaletteItem, ParamGroup, ParamSpec, PresetSpec, ProbeReading, SceneInfo, TimeInfo, ToggleSpec,
} from '../mode';
import { RUN_UNREADABLE } from '../mode';
import { DT, MatricesSim, SANDBOX_REGION, STEPS_PER_SECOND, type ActionResult, type StagePath } from './sim/matricesSim';
import { CHALLENGES, CHALLENGE_ORDER, MAX_FACTORS, MAX_FLOW_PARTICLES, PRESETS, PRESET_ORDER, newId, type MObject } from './sim/model';
import { KIND_NAMES, MatricesView, SPEED_CMAP_FROM, type Lattice, type MatricesDetail } from './matricesView';
import type { MPick } from './pick';
import { MATRICES_GUIDE, CHALLENGE_TEXT, MATRICES_INFO, PRESET_TEXT, TERM_NOTES } from './content';
import { BASIS_COLORS, EIGEN_COLOR, SINGULAR_COLOR, SOURCE_COLOR, TARGET_COLOR } from './colors';

/** The preset the mode opens with. */
const OPENING = 'shear';

const PASSED_KEY = 'fieldwork.matrices.passed';
/** Stages of the map played per time unit (one per second at ×1). */
const STAGES_PER_TIME = 1;
/** With "Start again" on, the flow restarts after this many time units: by then a sink is empty. */
const REPEAT_AFTER = 12;
/** Largest entry the sandbox accepts, and the range of dragged and nudged ones. */
const ENTRY_LIMIT = 10;
const ENTRY_DRAG = 3;
/** Dragged tips and objects land on multiples of this, so the numbers stay readable (Alt: free). */
const SNAP = 0.05;
/** A flattened image cannot be dragged back to its original: σ₃/σ₁ must stay above this. */
const DRAG_MIN_RCOND = 1e-3;
/** Keep dragged objects this far inside the box (local units). */
const MARGIN = 0.05;

const SUB = '₁₂₃';
const v3 = (p: Vec3): THREE.Vector3 => new THREE.Vector3(p[0], p[1], p[2]);
const vecText = (p: Vec3): string => `(${p.map((x) => fmt(x, 3)).join(', ')})`;

export interface MatricesSettings {
  /** The same nine numbers read as a map x ↦ A·x or as a flow ẋ = A·x. */
  reading: 'map' | 'flow';
  path: StagePath;
  lattice: Lattice;
  ghosts: boolean;
  eigen: boolean;
  singular: boolean;
  repeat: boolean;
  /** Stage the map is held at, or null for "played to the end". */
  held: number | null;
}

export const DEFAULT_SETTINGS: MatricesSettings = {
  reading: 'map', path: 'svd', lattice: '3d', ghosts: true, eigen: true, singular: false, repeat: true, held: null,
};

/** Settings from a save: unknown keys are dropped, values of the wrong kind fall back to the default. */
export function settingsFrom(x: unknown): MatricesSettings {
  const s = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const pick = <T,>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);
  const flag = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
  const d = DEFAULT_SETTINGS;
  return {
    reading: pick(s.reading, ['map', 'flow'] as const, d.reading),
    path: pick(s.path, ['svd', 'factors'] as const, d.path),
    lattice: pick(s.lattice, ['off', 'plane', '3d'] as const, d.lattice),
    ghosts: flag(s.ghosts, d.ghosts),
    eigen: flag(s.eigen, d.eigen),
    singular: flag(s.singular, d.singular),
    repeat: flag(s.repeat, d.repeat),
    held: typeof s.held === 'number' && Number.isFinite(s.held) ? Math.min(3, Math.max(0, s.held)) : null,
  };
}

/** The app's quality setting as detail for the Matrices visuals. */
export function detailFor(q: QualityState): MatricesDetail {
  return { drawFraction: Math.min(1, q.simScale) };
}

const GLYPHS = {
  cube: '<svg viewBox="0 0 24 24"><path d="M4 8l8-4 8 4v8l-8 4-8-4z M4 8l8 4 8-4 M12 12v8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  sphere: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.4"/><ellipse cx="12" cy="12" rx="8" ry="3" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="2 2"/></svg>',
  cloud: '<svg viewBox="0 0 24 24"><g fill="currentColor"><circle cx="8" cy="9" r="1.2"/><circle cx="13" cy="6" r="1.2"/><circle cx="17" cy="10" r="1.2"/><circle cx="6" cy="14" r="1.2"/><circle cx="11" cy="12" r="1.2"/><circle cx="15" cy="15" r="1.2"/><circle cx="10" cy="17" r="1.2"/></g></svg>',
  vector: '<svg viewBox="0 0 24 24"><path d="M5 19L18 6M18 6h-6M18 6v6" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
};

type Drag =
  | { what: 'basis'; j: 0 | 1 | 2 }
  /** `back` takes a dragged point of the image to the original (null for the outline itself). */
  | { what: 'object'; id: string; back: Mat3 | null };

interface DragState {
  target: Drag;
  pointerId: number;
  /** The dragged point when the drag began, local units. */
  start: THREE.Vector3;
  plane: THREE.Plane;
  /** Shift: motion along this axis instead of in the plane. */
  axis: THREE.Vector3;
  offset: THREE.Vector3;
  moved: boolean;
  x: number;
  y: number;
}

/**
 * Matrices mode: adapts `MatricesSim` to the screen, the pointer and the shared interface. The view draws
 * the sim; this class owns the camera, what is selected, how far the map has been played, and the UI.
 */
export class MatricesMode implements Mode {
  readonly id = 'matrices' as const;
  readonly title = 'Matrices';
  readonly scenes: SceneInfo[] = [{ id: 'sandbox', title: 'Space as clay' }];
  readonly version = signal(0);
  readonly sim = new MatricesSim(SANDBOX_REGION, { passed: (id) => this.onPassed(id) });

  private ctx!: ModeContext;
  private view!: MatricesView;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 0.05, 400);
  private orbit!: OrbitControls;
  private settings: MatricesSettings = { ...DEFAULT_SETTINGS };
  private selected: string | null = null;
  /** How far the map has been played, 0 (identity) … stageCount (A). */
  private stage = 3;
  /** Which matrix of a chain the coloured tips change. */
  private edited = 0;
  private drag: DragState | null = null;
  private pendingDeselect: { x: number; y: number } | null = null;
  /** Something changed since the last frame was drawn (for `settled`). */
  private dirty = true;
  private disposers: (() => void)[] = [];
  private raycaster = new THREE.Raycaster();

  // ------------------------------------------------------------------ lifecycle
  init(ctx: ModeContext, sceneId: string): void {
    void sceneId;
    this.ctx = ctx;
    this.camera.position.set(9, 8, 21);
    this.camera.lookAt(0, 0, 0);
    this.orbit = new OrbitControls(this.camera, ctx.canvas);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.minDistance = 4;
    this.orbit.maxDistance = 70;
    this.orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    onCameraUse(this.orbit, () => ctx.did('look'));
    this.view = new MatricesView({ overlay: ctx.overlay }, this.sim.region);
    this.scene.add(this.view.root);
    this.view.setDetail(detailFor(ctx.quality.peek()));
    this.disposers.push(ctx.quality.subscribe(() => this.view.setDetail(detailFor(ctx.quality.peek()))));
    try {
      const saved = JSON.parse(localStorage.getItem(PASSED_KEY) ?? '[]') as string[];
      for (const id of saved) if (CHALLENGES[id]) this.sim.passed.add(id);
    } catch {
      /* no saved progress */
    }
    this.bindPointer();
    this.loadPreset(OPENING);
  }

  dispose(): void {
    for (const d of this.disposers) d();
    this.disposers = [];
    this.view.dispose();
    this.orbit.dispose();
  }

  currentScene(): string {
    return 'sandbox';
  }

  setScene(sceneId: string): void {
    void sceneId;
  }

  private bump(): void {
    this.dirty = true;
    this.version.value = this.version.peek() + 1;
  }

  // ------------------------------------------------------------------ playing the map
  private get stages(): number {
    return this.sim.stageCount(this.settings.path);
  }

  /** Show the whole map A: after every edit, so what is dragged is what is seen. */
  private showWhole(): void {
    this.settings.held = null;
    this.stage = this.stages;
    this.dirty = true;
  }

  private play(): void {
    this.settings.held = null;
    this.stage = 0;
    this.dirty = true;
  }

  /** The matrix was edited (or refused to be). Returns true if it changed. */
  private applied(r: ActionResult): boolean {
    if (!r.ok) {
      this.ctx.toast(r.reason);
      return false;
    }
    this.showWhole();
    return true;
  }

  private stageName(): string {
    const s = this.stage;
    if (s <= 0) return 'identity';
    if (s >= this.stages) return 'the whole map A';
    if (this.settings.path === 'factors') return `applying A${SUB[this.stages - 1 - Math.floor(s)]}`;
    return s < 1 ? 'rotating by Vᵀ' : s < 2 ? 'stretching by Σ' : 'rotating by U';
  }

  // ------------------------------------------------------------------ time
  time(): TimeInfo {
    const flow = this.settings.reading === 'flow';
    return {
      dt: DT,
      stepsPerSecond: STEPS_PER_SECOND,
      reversible: true,
      reverseNote: '',
      formatTime: (t) => (flow ? `t = ${t.toFixed(2)}` : `${Math.min(this.stage, this.stages).toFixed(2)} / ${this.stages} · ${this.stageName()}`),
    };
  }

  simTime(): number {
    return this.sim.time();
  }

  step(dt: number): void {
    const dir = dt >= 0 ? 1 : -1;
    if (this.settings.reading === 'map') {
      if (this.settings.held !== null) return;
      const next = Math.min(this.stages, Math.max(0, this.stage + dir * DT * STAGES_PER_TIME));
      if (next === this.stage) return;
      this.stage = next;
    } else {
      if (!this.sim.step(dir)) return;
      if (dir > 0 && this.settings.repeat && this.sim.time() >= REPEAT_AFTER) this.sim.reset();
    }
    this.dirty = true;
  }

  reset(): void {
    if (this.settings.reading === 'map') this.play();
    else this.sim.reset();
    this.dirty = true;
  }

  // ------------------------------------------------------------------ render
  /** The map as far as it has been played. */
  private shownMap(): Mat3 {
    return this.sim.mapStage(this.settings.path, this.stage);
  }

  render(alpha: number): void {
    void alpha;
    const s = this.settings;
    this.view.sync(this.sim, {
      reading: s.reading, map: this.shownMap(), lattice: s.lattice, ghosts: s.ghosts, eigen: s.eigen, singular: s.singular, selected: this.selected,
    });
    this.dirty = false;
    this.orbit.update();
    this.view.updateLabels(this.camera);
    this.ctx.post.render(this.scene, this.camera);
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.view.resize(width, height);
  }

  setCamera(position: [number, number, number], target: [number, number, number]): void {
    this.camera.position.set(...position);
    this.orbit.target.set(...target);
    this.orbit.minDistance = Math.min(this.orbit.minDistance, this.camera.position.distanceTo(this.orbit.target));
    this.orbit.update();
  }

  settled(): boolean {
    return !this.dirty && this.view.syncedWith(this.sim);
  }

  // ------------------------------------------------------------------ pointer editing
  private bindPointer(): void {
    const canvas = this.ctx.canvas;
    const down = (e: PointerEvent): void => this.onDown(e);
    const move = (e: PointerEvent): void => this.onMove(e);
    const up = (e: PointerEvent): void => this.onUp(e);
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

  private rayAt(clientX: number, clientY: number): THREE.Ray {
    const r = this.ctx.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.ray.clone();
  }

  private onDown(e: PointerEvent): void {
    if (e.button !== 0 || this.ctx.uiBusy()) return;
    const hit = this.view.pick(this.rayAt(e.clientX, e.clientY));
    if (!hit) {
      this.pendingDeselect = { x: e.clientX, y: e.clientY };
      return;
    }
    if (hit.kind === 'object' && this.selected !== hit.id) {
      this.selected = hit.id;
      this.bump();
    }
    const drag = this.startDrag(hit, e);
    // own this drag: keep OrbitControls out of it
    this.orbit.enabled = false;
    e.stopPropagation();
    this.drag = drag;
  }

  private startDrag(hit: MPick, e: PointerEvent): DragState | null {
    const local = this.view.localRay(this.rayAt(e.clientX, e.clientY));
    let target: Drag;
    let start: THREE.Vector3;
    let normal: THREE.Vector3;
    if (hit.kind === 'basis') {
      // grabbed while the map is still playing: jump to the whole map, and drag from there
      this.showWhole();
      target = { what: 'basis', j: hit.j };
      start = v3(column(this.sim.matrix(), hit.j));
      normal = facingAxis(local.direction);
    } else {
      const o = this.sim.find(hit.id);
      if (!o) return null;
      const D = this.settings.reading === 'flow' ? this.sim.flowMap : this.shownMap();
      const anchor = o.kind === 'vector' ? o.v : o.center;
      if (hit.part === 'image') {
        const back = inverse3(D, DRAG_MIN_RCOND);
        if (!back) {
          this.ctx.toast('Space is flat here: a point of the image has no single original. Drag the grey outline instead.');
          return null;
        }
        target = { what: 'object', id: o.id, back };
        start = v3(mulVec3(D, anchor));
      } else {
        target = { what: 'object', id: o.id, back: null };
        start = v3(anchor);
      }
      normal = o.kind === 'vector' ? facingAxis(local.direction) : new THREE.Vector3(0, 1, 0);
    }
    const d: DragState = {
      target, pointerId: e.pointerId, start, axis: normal.clone(), offset: new THREE.Vector3(), moved: false, x: e.clientX, y: e.clientY,
      plane: new THREE.Plane().setFromNormalAndCoplanarPoint(normal, start),
    };
    if (e.shiftKey) {
      // move along the plane's normal: use the plane through that axis that faces the eye
      const side = local.direction.clone().addScaledVector(normal, -local.direction.dot(normal));
      if (side.lengthSq() < 1e-6) return null;
      d.plane.setFromNormalAndCoplanarPoint(side.normalize(), start);
    } else d.axis.set(0, 0, 0);
    const p = local.intersectPlane(d.plane, new THREE.Vector3());
    if (p) d.offset.copy(start).sub(p);
    return d;
  }

  private onMove(e: PointerEvent): void {
    const d = this.drag;
    if (!d) {
      if (e.buttons === 0 && e.target === this.ctx.canvas) {
        const hit = this.view.pick(this.rayAt(e.clientX, e.clientY));
        this.ctx.canvas.style.cursor = hit ? 'grab' : '';
      }
      return;
    }
    if (e.pointerId !== d.pointerId) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3) return;
    const p = this.view.localRay(this.rayAt(e.clientX, e.clientY)).intersectPlane(d.plane, new THREE.Vector3());
    if (!p) return;
    this.ctx.canvas.style.cursor = 'grabbing';
    p.add(d.offset);
    if (d.axis.lengthSq() > 0) p.copy(d.start).addScaledVector(d.axis, p.clone().sub(d.start).dot(d.axis));
    const free = e.altKey;
    d.moved = this.dragTo(d.target, [p.x, p.y, p.z], free) || d.moved;
  }

  /** Put the dragged thing at local point `p`; the numbers it sets are rounded to SNAP unless `free`. */
  private dragTo(t: Drag, p: Vec3, free: boolean): boolean {
    const tidy = (x: number): number => clampToRegion(this.sim.region, free ? x : Number((Math.round(x / SNAP) * SNAP).toFixed(2)), MARGIN);
    if (t.what === 'basis') {
      return this.applied(this.sim.dragColumn(this.edited, t.j, [tidy(p[0]), tidy(p[1]), tidy(p[2])]));
    }
    const o = this.sim.find(t.id);
    if (!o) return false;
    const q = t.back ? mulVec3(t.back, p) : p;
    const at: Vec3 = [tidy(q[0]), tidy(q[1]), tidy(q[2])];
    if (o.kind === 'vector') o.v = at;
    else o.center = at;
    this.sim.changed();
    this.dirty = true;
    return true;
  }

  private onUp(e: PointerEvent): void {
    if (this.pendingDeselect && e.button === 0) {
      const moved = Math.hypot(e.clientX - this.pendingDeselect.x, e.clientY - this.pendingDeselect.y) > 4;
      if (!moved && this.selected) {
        this.selected = null;
        this.bump();
      }
      this.pendingDeselect = null;
    }
    this.orbit.enabled = true;
    const d = this.drag;
    if (!d || e.pointerId !== d.pointerId) return;
    this.drag = null;
    this.ctx.canvas.style.cursor = '';
    if (!d.moved) return;
    if (d.target.what === 'basis') {
      this.ctx.commit(`Move A·e${SUB[d.target.j]}`);
      this.ctx.did('tip');
    } else this.ctx.commit(`Move ${this.kindName(d.target.id)}`);
  }

  private kindName(id: string): string {
    const o = this.sim.find(id);
    return o ? KIND_NAMES[o.kind] : 'object';
  }

  // ------------------------------------------------------------------ palette & editing
  guide(): GuideStep[] {
    return MATRICES_GUIDE;
  }

  palette(): PaletteItem[] {
    const where = 'It is placed in the original space and shows up where the matrix sends it.';
    return [
      { id: 'cube', label: 'Cube', glyph: GLYPHS.cube, hint: `A unit cube: its volume becomes |det A|. ${where}` },
      { id: 'sphere', label: 'Sphere', glyph: GLYPHS.sphere, hint: `A sphere: it becomes an ellipsoid, coloured by the stretch. ${where}` },
      { id: 'cloud', label: 'Points', glyph: GLYPHS.cloud, hint: `A cloud of points. ${where}` },
      { id: 'vector', label: 'v', glyph: GLYPHS.vector, hint: `An arrow from the origin; compare v with A·v. ${where}` },
    ];
  }

  place(itemId: string, clientX: number, clientY: number): void {
    const hit = this.view.planePoint(this.rayAt(clientX, clientY), 0) ?? new THREE.Vector3();
    const tidy = (x: number): number => clampToRegion(this.sim.region, Number((Math.round(x / SNAP) * SNAP).toFixed(2)), MARGIN);
    const p: Vec3 = [tidy(hit.x), 0, tidy(hit.z)];
    let o: MObject;
    if (itemId === 'cube') o = { kind: 'cube', id: newId('cube'), center: p, size: 1 };
    else if (itemId === 'sphere') o = { kind: 'sphere', id: newId('sphere'), center: p, radius: 0.6 };
    else if (itemId === 'cloud') o = { kind: 'cloud', id: newId('cloud'), center: p, radius: 1, count: 400, seed: 1 };
    // an arrow of no length could not be seen or grabbed
    else if (itemId === 'vector') o = { kind: 'vector', id: newId('vector'), v: Math.hypot(...p) > 0.3 ? p : [1, 1, 0] };
    else return;
    this.addObject(o, `Add ${KIND_NAMES[o.kind]}`);
  }

  private addObject(o: MObject, label: string): void {
    while (this.sim.find(o.id)) o.id = newId(o.kind); // ids from a loaded file may be taken
    const r = this.sim.add(o);
    if (!r.ok) return this.ctx.toast(r.reason);
    this.selected = o.id;
    this.bump();
    this.ctx.commit(label);
    this.ctx.did('object');
  }

  edit(command: 'delete' | 'duplicate' | 'deselect'): void {
    const o = this.sim.find(this.selected);
    if (command === 'deselect' || !o) {
      if (this.selected) {
        this.selected = null;
        this.bump();
      }
      return;
    }
    if (command === 'delete') {
      this.sim.remove(o.id);
      this.selected = null;
      this.bump();
      this.ctx.commit(`Delete ${KIND_NAMES[o.kind]}`);
      return;
    }
    const c = structuredClone(o);
    c.id = newId(c.kind);
    const shift = (x: number): number => clampToRegion(this.sim.region, Number((x + 0.5).toFixed(2)), MARGIN);
    if (c.kind === 'vector') c.v = [shift(c.v[0]), c.v[1], c.v[2]];
    else c.center = [shift(c.center[0]), c.center[1], c.center[2]];
    this.addObject(c, `Duplicate ${KIND_NAMES[c.kind]}`);
  }

  onKey(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    if (e.key === 'x' || e.key === 'X') {
      this.swap();
      return true;
    }
    if (e.key === 'v' || e.key === 'V') {
      this.setReading(this.settings.reading === 'map' ? 'flow' : 'map');
      this.ctx.commit(`Read A as a ${this.settings.reading}`);
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ the chain
  private swap(): void {
    if (!this.applied(this.sim.swapFactors())) return;
    this.bump();
    this.ctx.commit('Swap the matrices');
  }

  private setReading(r: 'map' | 'flow'): void {
    if (r === this.settings.reading) return;
    this.settings.reading = r;
    // each reading starts from its own beginning: the flow at t = 0, the map played out
    this.sim.reset();
    this.showWhole();
    this.bump();
    this.ctx.did('reading');
  }

  private chainActions(): ActionSpec[] {
    const two = this.sim.factors.length === 2;
    const after = (r: ActionResult, label: string): void => {
      if (!this.applied(r)) return;
      this.edited = Math.min(this.edited, this.sim.factors.length - 1);
      if (this.sim.factors.length < 2) this.settings.path = 'svd';
      this.showWhole();
      this.bump();
      this.ctx.commit(label);
    };
    const out: ActionSpec[] = [];
    if (this.sim.factors.length < MAX_FACTORS) {
      out.push({ id: 'add', label: 'Add a matrix', hint: 'A second matrix that acts after this one', run: () => { this.edited = 0; after(this.sim.addFactor(), 'Add a matrix'); } });
    }
    if (two) {
      out.push({ id: 'swap', label: 'Swap order (X)', hint: 'A₁·A₂ becomes A₂·A₁', run: () => this.swap() });
      out.push({ id: 'remove-1', label: 'Remove A₁', run: () => after(this.sim.removeFactor(0), 'Remove A₁') });
      out.push({ id: 'remove-2', label: 'Remove A₂', run: () => after(this.sim.removeFactor(1), 'Remove A₂') });
    }
    out.push({ id: 'identity', label: two ? `A${SUB[this.edited]} := I` : 'A := I', hint: 'Back to the identity: nothing moves', run: () => after(this.sim.setFactor(this.edited, identity3()), 'Set to the identity') });
    return out;
  }

  // ------------------------------------------------------------------ controls
  /** Name of factor f: A for a single matrix, A₁ or A₂ in a chain. */
  private factorName(f: number): string {
    return this.sim.factors.length > 1 ? `A${SUB[f]}` : 'A';
  }

  private matrixSpec(f: number): MatrixSpec {
    const name = this.factorName(f);
    return {
      id: `factor-${f}`,
      label: name,
      columns: BASIS_COLORS.map((color, j) => ({ label: `${name}·e${SUB[j]}`, color })),
      entries: Array.from({ length: 9 }, (_, k): ParamSpec => {
        const row = Math.floor(k / 3);
        const col = k % 3;
        return {
          id: `a-${f}-${row}-${col}`,
          label: `${name} row ${row + 1}, column ${col + 1}`,
          symbol: `a_{${row + 1}${col + 1}}`,
          unit: '',
          min: -ENTRY_DRAG,
          max: ENTRY_DRAG,
          step: 0.01,
          get: () => this.sim.factors[f]?.[k] ?? 0,
          set: (v) => {
            if (Math.abs(v) > ENTRY_LIMIT) {
              this.ctx.toast(`Entries go from −${ENTRY_LIMIT} to ${ENTRY_LIMIT} here; the matrix was not changed.`);
              return;
            }
            this.applied(this.sim.setEntry(f, row, col, v));
          },
        };
      }),
    };
  }

  controls(): ParamGroup[] {
    const groups: ParamGroup[] = [];
    const sel = this.sim.find(this.selected);
    if (sel) groups.push(this.selectionGroup(sel));
    groups.push(this.matrixGroup(), this.settings.reading === 'map' ? this.mapGroup() : this.flowGroup(), this.showGroup());
    return groups;
  }

  private matrixGroup(): ParamGroup {
    const two = this.sim.factors.length === 2;
    const choices: ChoiceSpec[] = [
      {
        id: 'reading',
        label: 'Read A as',
        options: [
          { value: 'map', label: 'Map x ↦ A·x' },
          { value: 'flow', label: 'Flow ẋ = A·x' },
        ],
        get: () => this.settings.reading,
        set: (v) => this.setReading(v as 'map' | 'flow'),
        hint: 'The same nine numbers: where points go, or how fast they move (V).',
      },
    ];
    if (two) {
      choices.push({
        id: 'edited',
        label: 'Tips change',
        options: [
          { value: '0', label: 'A₁' },
          { value: '1', label: 'A₂' },
        ],
        get: () => String(this.edited),
        set: (v) => {
          this.edited = Number(v);
          this.bump();
        },
        hint: 'Which matrix of the chain follows when you drag a coloured tip.',
      });
    }
    return {
      id: 'matrix',
      title: two ? 'A = A₁·A₂ (A₂ acts first)' : 'The matrix A',
      note: 'Drag a coloured tip in the scene (Shift: in depth, Alt: free), or change a number here.',
      choices,
      matrices: this.sim.factors.map((_, f) => this.matrixSpec(f)),
      actions: this.chainActions(),
      params: [],
    };
  }

  private mapGroup(): ParamGroup {
    const choices: ChoiceSpec[] = [];
    if (this.sim.factors.length === 2) {
      choices.push({
        id: 'path',
        label: 'Play as',
        options: [
          { value: 'svd', label: 'Rotate, stretch, rotate' },
          { value: 'factors', label: 'A₂, then A₁' },
        ],
        get: () => this.settings.path,
        set: (v) => {
          this.settings.path = v as StagePath;
          this.play();
          this.bump();
        },
      });
    }
    return {
      id: 'map',
      title: 'Play the map',
      note: 'Reset (R) plays it from the identity. The slider holds it part-way.',
      choices,
      toggles: [
        {
          id: 'playing',
          label: 'Hold at this stage',
          get: () => this.settings.held !== null,
          set: (v) => {
            this.settings.held = v ? this.stage : null;
            this.dirty = true;
          },
        },
      ],
      params: [
        {
          id: 'stage', label: 'Stage', symbol: 's', unit: `of ${this.stages}`, min: 0, max: this.stages, step: 0.01, digits: 3,
          get: () => this.stage,
          set: (v) => {
            this.stage = v;
            this.settings.held = v;
            this.dirty = true;
          },
          hint: this.settings.path === 'svd' ? '0–1 rotate by Vᵀ, 1–2 stretch by Σ, 2–3 rotate by U.' : '0–1 apply A₂, 1–2 apply A₁.',
        },
      ],
    };
  }

  private flowGroup(): ParamGroup {
    const flow = (patch: Partial<MatricesSim['flow']>): void => {
      this.sim.setFlow({ ...this.sim.flow, ...patch });
      this.dirty = true;
    };
    return {
      id: 'flow',
      title: 'Particles of the flow',
      toggles: [
        {
          id: 'repeat', label: `Start again after t = ${REPEAT_AFTER}`, get: () => this.settings.repeat,
          set: (v) => (this.settings.repeat = v),
          hint: 'By then a sink has swallowed its particles and a source has thrown them out.',
        },
      ],
      params: [
        { id: 'count', label: 'Particles', symbol: 'N', unit: '', min: 100, max: MAX_FLOW_PARTICLES, scale: 'log', digits: 3, get: () => this.sim.flow.count, set: (v) => flow({ count: Math.round(v) }), hint: 'All of them are stepped exactly, in 64-bit numbers.' },
        { id: 'spread', label: 'Start within', symbol: '\\pm', unit: '', min: 0.2, max: 4, step: 0.05, digits: 3, get: () => this.sim.flow.spread, set: (v) => flow({ spread: v }) },
      ],
    };
  }

  private showGroup(): ParamGroup {
    const s = this.settings;
    const tog = (id: 'ghosts' | 'eigen' | 'singular', label: string, hint: string): ToggleSpec => ({
      id: `show-${id}`, label, hint,
      get: () => s[id],
      set: (v) => {
        s[id] = v;
        this.dirty = true;
      },
    });
    return {
      id: 'show',
      title: 'Show',
      choices: [
        {
          id: 'lattice', label: 'Moving grid',
          options: [
            { value: '3d', label: '3D' },
            { value: 'plane', label: 'x–y plane' },
            { value: 'off', label: 'Off' },
          ],
          get: () => s.lattice,
          set: (v) => {
            s.lattice = v as Lattice;
            this.dirty = true;
          },
        },
      ],
      toggles: [
        tog('ghosts', 'Outlines before the map', 'The original basis vectors and objects, in grey.'),
        tog('eigen', 'Eigenvectors (yellow)', 'Lines that keep their direction. A complex pair shows as the ellipse it turns points along.'),
        tog('singular', 'Singular directions (pink)', 'The perpendicular directions that stay perpendicular; their lengths are the singular values.'),
      ],
      params: [],
    };
  }

  private selectionGroup(o: MObject): ParamGroup {
    const L = this.sim.region.halfSize - MARGIN;
    const p = (id: string, label: string, symbol: string, min: number, max: number, get: () => number, set: (v: number) => void, step = 0.05): ParamSpec => ({
      id: `sel-${id}`, label, symbol, unit: '', min, max, step, digits: 3, get,
      set: (v) => {
        set(v);
        this.sim.changed();
        this.dirty = true;
      },
    });
    const at = (v: Vec3, names: [string, string, string], label: string): ParamSpec[] =>
      ([0, 1, 2] as const).map((i) => p(`p${i}`, `${label} ${'xyz'[i]}`, names[i], -L, L, () => v[i], (x) => (v[i] = x)));
    const group = { id: 'sel', title: `Selected: ${KIND_NAMES[o.kind]}` };
    if (o.kind === 'vector') return { ...group, note: 'v before the map. Drag its tip, or the tip of A·v.', params: at(o.v, ['v_1', 'v_2', 'v_3'], 'Component') };
    const note = 'Size and place before the map. Drag to move, Shift-drag to move vertically.';
    const centre = at(o.center, ['c_1', 'c_2', 'c_3'], 'Centre');
    if (o.kind === 'cube') return { ...group, note, params: [p('size', 'Edge', 'a', 0.2, 4, () => o.size, (v) => (o.size = v)), ...centre] };
    const radius = p('radius', 'Radius', 'r', 0.1, 3, () => o.radius, (v) => (o.radius = v));
    if (o.kind === 'sphere') return { ...group, note, params: [radius, ...centre] };
    return { ...group, note, params: [radius, p('count', 'Points', 'N', 50, 4000, () => o.count, (v) => (o.count = Math.round(v)), 50), ...centre] };
  }

  // ------------------------------------------------------------------ formulas
  formulas(): FormulaSpec[] {
    const flow = this.settings.reading === 'flow';
    const { factors } = this.sim;
    const matrix = (f: number): string => {
      const F = factors[f]!;
      const cell = (r: number, c: number): string =>
        `\\textcolor{${BASIS_COLORS[c]}}{\\htmlData{term=col${c + 1}}{\\htmlData{param=a-${f}-${r}-${c}}{${texNum(F[3 * r + c]!)}}}}`;
      return `\\begin{pmatrix}${[0, 1, 2].map((r) => [0, 1, 2].map((c) => cell(r, c)).join(' & ')).join(' \\\\ ')}\\end{pmatrix}`;
    };
    const A = `\\htmlData{term=map}{A}`;
    const x = `\\htmlData{term=point}{\\vec x}`;
    // two matrices side by side would not fit the panel
    const chain = factors.length === 2 ? `A_1\\cdot A_2\\\\[6pt] A_1 = ${matrix(0)}\\\\[8pt] A_2 = ${matrix(1)}` : matrix(0);
    const { eigen, svd, det, flow: kind } = this.sim.analysis();
    const out: FormulaSpec[] = [];
    out.push(
      flow
        ? {
            id: 'flow', title: 'The flow: the matrix gives the velocity', terms: TERM_NOTES,
            tex: () => `\\htmlData{term=velocity}{\\dot{\\vec x}} = ${A}\\cdot\\vec x\\,,\\quad A = ${chain}`,
          }
        : { id: 'map', title: 'The map: the columns are the images of the basis', terms: TERM_NOTES, tex: () => `${x} \\mapsto ${A}\\cdot\\vec x\\,,\\quad A = ${chain}` },
    );
    const lambdas = eigen.real.length || eigen.complex
      ? eigen.values
          .filter((v) => v.im >= 0)
          .map((v) => (v.im > 0 ? `${texNum(v.re)} \\pm ${texNum(v.im)}\\,\\mathrm i` : texNum(v.re)))
          .join('\\,,\\; ')
      : '';
    if (flow) {
      const F = this.sim.volume();
      out.push(
        {
          id: 'solution', title: 'Its exact solution', terms: TERM_NOTES,
          tex: () => `\\vec x(t) = \\htmlData{term=carried}{e^{A t}}\\cdot\\htmlData{term=start}{\\vec x_0}\\,,\\quad \\det e^{A t} = e^{t\\,\\mathrm{tr}A}\\approx ${texNum(F.expected)}`,
        },
        { id: 'eigen', title: kind.growth < 0 ? 'All particles sink into the origin' : 'Not every particle sinks in', terms: TERM_NOTES, tex: () => `A\\cdot\\htmlData{term=eigen}{\\vec v} = \\lambda\\,\\vec v\\,,\\quad \\lambda\\approx ${lambdas}` },
      );
      return out;
    }
    out.push(
      { id: 'det', title: 'Volume', terms: TERM_NOTES, tex: () => `\\htmlData{term=det}{\\det A} \\approx ${texNum(det)}` },
      { id: 'eigen', title: 'Directions that stay', terms: TERM_NOTES, tex: () => `A\\cdot\\htmlData{term=eigen}{\\vec v} = \\lambda\\,\\vec v\\,,\\quad \\lambda\\approx ${lambdas}` },
      {
        id: 'svd', title: 'Rotate, stretch, rotate', terms: TERM_NOTES,
        tex: () => `A = \\htmlData{term=rotation}{U}\\cdot\\htmlData{term=sigma}{\\Sigma}\\cdot\\htmlData{term=rotation}{V^\\mathsf{T}}\\,,\\quad \\sigma\\approx ${svd.sigma.map((v) => texNum(v)).join('\\,,\\; ')}`,
      },
    );
    return out;
  }

  highlight(termId: string | null): void {
    this.view.emphasize(termId);
    this.dirty = true;
  }

  // ------------------------------------------------------------------ info, legends, diagnostics, probe
  info(): InfoContent {
    return MATRICES_INFO;
  }

  legends(): LegendSpec[] {
    const s = this.settings;
    const out: LegendSpec[] = [];
    const has = (k: MObject['kind']): boolean => this.sim.objects.some((o) => o.kind === k);
    if (s.reading === 'flow') out.push({ id: 'speed', title: 'Particle speed |A·x|', kind: 'sequential', from: SPEED_CMAP_FROM, scale: 'log', min: this.view.speedMax / 100, max: this.view.speedMax });
    if (has('sphere')) out.push({ id: 'stretch', title: 'Sphere: stretch of each direction', kind: 'sequential', min: 0, max: this.view.stretchMax });
    out.push({ id: 'basis', title: 'Runs along', kind: 'swatches', swatches: BASIS_COLORS.map((color, j) => ({ color, label: `e${SUB[j]}` })) });
    const sw: { color: string; label: string }[] = [];
    if (s.eigen) sw.push({ color: EIGEN_COLOR, label: 'keeps its line' });
    if (s.singular) sw.push({ color: SINGULAR_COLOR, label: 'singular direction' });
    if (s.ghosts) sw.push({ color: SOURCE_COLOR, label: 'before the map' });
    const ch = this.sim.challenge ? CHALLENGES[this.sim.challenge] : undefined;
    if (ch?.target || ch?.mark) sw.push({ color: TARGET_COLOR, label: 'challenge' });
    if (sw.length) out.push({ id: 'lines', title: 'Lines', kind: 'swatches', swatches: sw });
    if (has('cube')) out.push({ id: 'det', title: 'Cube tint: det < 0 · det > 0', kind: 'diverging' });
    return out;
  }

  diagnostics(): Diagnostic[] {
    const { det, eigen, residuals, commutator, everyDirection } = this.sim.analysis();
    const out: Diagnostic[] = [];
    if (this.settings.reading === 'map') {
      out.push({
        id: 'det', label: 'Volume of the unit cube', value: `det A = ${fmt(det, 4)}`, drift: residuals.volume, limit: 1e-12, driftKind: 'relative',
        detail: 'The volume enclosed by the mapped cube, measured from its faces with the divergence theorem, minus det A. Relative to ‖A‖³.',
      });
      out.push({
        id: 'svd', label: 'A − U·Σ·Vᵀ', value: `‖A‖ = ${fmt(frobenius3(this.sim.matrix()), 4)}`, drift: residuals.svd, limit: 1e-12, driftKind: 'relative',
        detail: 'What the three moves rotate, stretch, rotate miss of A. Relative to ‖A‖.',
      });
    }
    out.push({
      id: 'eigen', label: 'A·v − λ·v', value: everyDirection ? 'every direction' : `${eigen.real.length} real direction${eigen.real.length === 1 ? '' : 's'}`, drift: residuals.eigen, limit: 1e-12, driftKind: 'relative',
      detail: `Worst eigenvector, relative to ‖A‖.${eigen.complex ? ' The complex pair is checked too.' : ''}`,
    });
    if (this.settings.reading === 'flow') {
      const v = this.sim.volume();
      out.push({
        id: 'liouville', label: 'Carried volume factor', value: `${fmt(v.measured, 4)}${this.sim.flowMapHeld ? ' · held' : ''}`, drift: v.drift, limit: 1e-9, driftKind: 'relative',
        detail: 'Determinant of the map that the flow has built up step by step, against Liouville’s e^(∫ tr A dt). Relative to the product of the lengths of its columns. Held once space has been stretched a million-fold.',
      });
      out.push({ id: 'inside', label: 'Particles in the box', value: `${this.sim.activeCount().toLocaleString('en')} of ${this.sim.flow.count.toLocaleString('en')}` });
    }
    if (this.sim.factors.length === 2) {
      out.push({
        id: 'commutator', label: 'A₁·A₂ − A₂·A₁', value: commutator < 1e-15 ? '0: order does not matter' : `${fmt(100 * commutator, 3)} %`,
        detail: 'How much the two orders differ: ‖A₁·A₂ − A₂·A₁‖ relative to ‖A₁‖·‖A₂‖.',
      });
    }
    return out;
  }

  probe(clientX: number, clientY: number): ProbeReading | null {
    if (this.drag) return null;
    const ray = this.rayAt(clientX, clientY);
    const hit = this.view.pick(ray);
    const flow = this.settings.reading === 'flow';
    const A = this.sim.matrix();
    if (hit?.kind === 'basis') {
      const c = column(A, hit.j);
      const e: Vec3 = [+(hit.j === 0), +(hit.j === 1), +(hit.j === 2)];
      return { title: `Image of e${SUB[hit.j]}: drag it`, rows: [{ label: `e${SUB[hit.j]}`, value: vecText(e) }, { label: `A·e${SUB[hit.j]}`, value: vecText(c) }, { label: 'length', value: fmt(Math.hypot(...c), 4) }] };
    }
    const o = hit ? this.sim.find(hit.id) : undefined;
    if (o) {
      const p = o.kind === 'vector' ? o.v : o.center;
      const rows: ProbeReading['rows'] = [{ label: o.kind === 'vector' ? 'v' : 'centre', value: vecText(p) }];
      if (!flow) rows.push({ label: 'goes to', value: vecText(this.sim.mapAt(p)) });
      const D = flow ? this.sim.flowMap : A;
      const V0 = o.kind === 'cube' ? o.size ** 3 : o.kind === 'sphere' ? (4 / 3) * Math.PI * o.radius ** 3 : null;
      if (V0 !== null) rows.push({ label: 'volume before', value: fmt(V0, 4) }, { label: flow ? 'volume now' : 'volume after', value: fmt(V0 * det3(D), 4) });
      if (o.kind === 'vector') {
        const w = this.sim.mapAt(o.v);
        const a = Math.hypot(...o.v);
        const b = Math.hypot(...w);
        if (a > 0 && b > 0) {
          const cos = (o.v[0] * w[0] + o.v[1] * w[1] + o.v[2] * w[2]) / (a * b);
          rows.push({ label: 'length factor', value: fmt(b / a, 4) }, { label: 'turned by', value: `${fmt((Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI, 3)}°` });
        }
      }
      return { title: KIND_NAMES[o.kind], rows };
    }
    const pt = this.view.planePoint(ray, 0);
    const L = this.sim.region.halfSize;
    if (!pt || Math.abs(pt.x) > L || Math.abs(pt.z) > L) return null;
    const p: Vec3 = [pt.x, 0, pt.z];
    const w = this.sim.velocityAt(p);
    return flow
      ? { title: 'Flow at the floor', rows: [{ label: 'x', value: vecText(p) }, { label: 'velocity', value: vecText(w) }, { label: 'speed', value: fmt(Math.hypot(...w), 4) }] }
      : { title: 'Point of the floor', rows: [{ label: 'x', value: vecText(p) }, { label: 'A·x', value: vecText(w) }, { label: 'length factor', value: fmt(Math.hypot(...w) / Math.max(1e-12, Math.hypot(...p)), 4) }] };
  }

  // ------------------------------------------------------------------ presets and challenges
  presets(): PresetSpec[] {
    return PRESET_ORDER.map((id) => ({ id, title: PRESETS[id]!.title, description: PRESET_TEXT[id]?.description ?? '' }));
  }

  /** A new scene is in the sim: its reading and settings, nothing selected. */
  private openScene(patch: Partial<MatricesSettings>): void {
    this.settings = { ...DEFAULT_SETTINGS, ...patch };
    this.selected = null;
    this.edited = 0;
  }

  loadPreset(id: string): void {
    if (!this.sim.loadPreset(id)) return;
    const t = PRESET_TEXT[id];
    this.openScene({ reading: t?.reading ?? 'map', lattice: t?.lattice ?? '3d', singular: t?.singular ?? false });
    this.play();
    this.bump();
  }

  startFresh(): void {
    this.loadPreset(OPENING);
    this.orbit.reset();
  }

  challenges(): ChallengeSpec[] {
    return CHALLENGE_ORDER.map((id) => ({ id, title: CHALLENGES[id]!.title, goal: CHALLENGES[id]!.goal, hint: CHALLENGE_TEXT[id]?.hint ?? '' }));
  }

  challengeStatus(): ChallengeStatus {
    return { active: this.sim.challenge, passed: this.sim.passed, progress: this.sim.progress };
  }

  startChallenge(id: string | null): void {
    if (!id) {
      this.sim.endChallenge();
      this.bump();
      return;
    }
    if (!this.sim.startChallenge(id)) return;
    const reading = CHALLENGE_TEXT[id]?.reading ?? 'map';
    this.openScene({ reading, lattice: reading === 'flow' ? 'off' : 'plane' });
    this.showWhole();
    this.bump();
  }

  private onPassed(id: string): void {
    try {
      localStorage.setItem(PASSED_KEY, JSON.stringify([...this.sim.passed]));
    } catch {
      /* storage unavailable */
    }
    this.ctx.toast(`Challenge passed: ${CHALLENGES[id]?.title ?? id}`);
    this.bump();
  }

  // ------------------------------------------------------------------ persistence
  serialize(): unknown {
    return { ...this.sim.serialize(), view: { ...this.settings } };
  }

  /** Everything lives on the CPU, so there is nothing to wait for. */
  capture(): Promise<unknown> {
    const run = { ...this.sim.running(), stage: this.stage, edited: this.edited };
    return Promise.resolve({ ...structuredClone(this.serialize() as object), camera: poseOf(this.camera, this.orbit), run });
  }

  deserialize(state: unknown): void {
    const r = this.sim.deserialize(state);
    if (!r.ok) throw new Error(r.reason);
    this.settings = settingsFrom((state as { view?: unknown }).view);
    if (this.sim.factors.length < 2) this.settings.path = 'svd';
    // an undo or a shared link shows the scene as it was left, not a replay
    const { held } = this.settings;
    this.stage = Math.min(this.stages, held ?? this.stages);
    this.edited = Math.min(this.edited, this.sim.factors.length - 1);
    if (!this.sim.find(this.selected)) this.selected = null;
    const s = state as { camera?: unknown; run?: { stage?: unknown; edited?: unknown } | null };
    applyPose(this.camera, this.orbit, s.camera);
    if (s.run !== undefined) this.resume(s.run);
    this.bump();
  }

  /** Continue a saved run: the flow, how far the map was played, and which matrix the tips change. */
  private resume(run: { stage?: unknown; edited?: unknown } | null): void {
    const stage = run?.stage as number;
    const edited = run?.edited as number;
    const fits = Number.isFinite(stage) && stage >= 0 && stage <= this.stages && Number.isInteger(edited) && edited >= 0 && edited < this.sim.factors.length;
    if (fits && this.sim.resume(run)) {
      this.stage = stage;
      this.edited = edited;
    } else this.ctx.toast(RUN_UNREADABLE);
  }
}

// ------------------------------------------------------------------ helpers

/** The coordinate axis most nearly along the line of sight: tips are dragged in the plane across it. */
export function facingAxis(dir: THREE.Vector3): THREE.Vector3 {
  const a = [Math.abs(dir.x), Math.abs(dir.y), Math.abs(dir.z)];
  const i = a.indexOf(Math.max(...a));
  return new THREE.Vector3(+(i === 0), +(i === 1), +(i === 2));
}

/** A number with two decimals and room for the sign, so formulas keep their width while it changes. */
export function texNum(x: number): string {
  if (!Number.isFinite(x)) return x > 0 ? '\\infty' : '-\\infty';
  const a = Math.abs(x);
  if (a >= 1000 || (a > 0 && a < 0.005 && a > 1e-12)) {
    const [m = '0', e = '0'] = x.toExponential(1).split('e');
    return `${x < 0 ? '' : '\\phantom{-}'}${m}\\cdot 10^{${Number(e)}}`;
  }
  const t = x.toFixed(2);
  return t === '-0.00' ? '\\phantom{-}0.00' : x < 0 ? t : `\\phantom{-}${t}`;
}
