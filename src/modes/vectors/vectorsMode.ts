import * as THREE from 'three/webgpu';
import { applyPose, poseOf } from '../../render/cameraPose';
import { onCameraUse } from '../../render/orbitUse';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { signal } from '../../ui/signals';
import { CUT_COLOR, NOTHING } from './sliceOverlay';
import { fmt, fmtSI } from '../../physics/core/format';
import type { GuideStep,
  ChallengeSpec, ChallengeStatus, Diagnostic, FormulaSpec, InfoContent, LegendSpec, Mode, ModeContext,
  PaletteItem, ParamGroup, ParamSpec, PresetSpec, ProbeReading, SceneInfo, TimeInfo, ChoiceSpec,
} from '../mode';
import { RUN_UNREADABLE } from '../mode';
import type { Vec3 } from '../../physics/core/vec3';
import { normalize, norm, sub, dot } from '../../physics/core/vec3';
import { mu0 } from '../../physics/vectors/types';
import { UNITS, toSI, fromSI, type ParticleKind } from '../../physics/vectors/units';
import { planeBasis } from '../../physics/vectors/ampere';
import { GPU_STEPS_CAP, LINE_CMAP_FROM, VectorsView, signColor, type Pick, type VectorsDetail } from './vectorsView';
import type { QualityState } from '../../app/quality';
import type { FieldRequest, FieldResponse } from './sim/fieldCompute';
import {
  DEFAULT_VIEW, anchorOf, newId, setAnchor,
  type VObject, type ViewSettings, type VKind, type SurfaceObj, type LoopObj, type ParticleObj,
} from './sim/model';
import { PRESETS, PRESET_ORDER, CHALLENGES, CHALLENGE_ORDER, viewWith } from './sim/presets';
import { clampToRegion } from '../../physics/core/region';
import { DT, NULL_CLEARANCE, REGION_MARGIN_CM, SANDBOX_REGION, STEPS_PER_SECOND, VectorsSim, wrapAngle } from './sim/vectorsSim';
import { VECTORS_GUIDE, VECTORS_INFO, TERM_NOTES, CHALLENGE_TEXT, PRESET_TEXT } from './content';

/** The preset the mode opens with. */
const OPENING = 'dipole';

/** GPU beam substeps per frame are capped; past it the beam runs slower than the clock (reported). */
const PASSED_KEY = 'fieldwork.vectors.passed';

const ns = (t: number): number => toSI.time(t) * 1e9;
const hex = (c: THREE.Color): string => `#${c.clone().convertLinearToSRGB().getHexString()}`;

/** TeX number with DIN 1302 multiplication dot. */
function texNum(x: number, digits = 3): string {
  if (!Number.isFinite(x)) return '\\infty';
  if (x === 0) return '0';
  const e = Math.floor(Math.log10(Math.abs(x)));
  if (e >= -2 && e < 4) return x.toFixed(Math.max(0, digits - 1 - e)).replace('-', '-');
  const m = x / 10 ** e;
  return `${m.toFixed(digits - 1)}\\cdot 10^{${e}}`;
}

const GLYPHS = {
  plus: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M12 8.5v7M8.5 12h7" stroke="currentColor" stroke-width="1.5"/></svg>',
  minus: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8.5 12h7" stroke="currentColor" stroke-width="1.5"/></svg>',
  wire: '<svg viewBox="0 0 24 24"><path d="M12 3v18" stroke="currentColor" stroke-width="2"/><path d="M9 9l3-3 3 3" fill="none" stroke="currentColor" stroke-width="1.5"/><ellipse cx="12" cy="15" rx="7" ry="2.5" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="2 2"/></svg>',
  uniformE: '<svg viewBox="0 0 24 24"><path d="M4 7h14M4 12h14M4 17h14" stroke="currentColor" stroke-width="1.5"/><path d="M16 5l3 2-3 2M16 10l3 2-3 2M16 15l3 2-3 2" fill="none" stroke="currentColor" stroke-width="1.2"/><text x="3" y="23" font-size="6" fill="currentColor">E</text></svg>',
  uniformB: '<svg viewBox="0 0 24 24"><path d="M4 7h14M4 12h14M4 17h14" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3 2"/><path d="M16 5l3 2-3 2M16 10l3 2-3 2M16 15l3 2-3 2" fill="none" stroke="currentColor" stroke-width="1.2"/><text x="3" y="23" font-size="6" fill="currentColor">B</text></svg>',
  particle: '<svg viewBox="0 0 24 24"><circle cx="7" cy="16" r="2.5" fill="currentColor"/><path d="M9 14c3-4 7-6 11-6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="2 2"/></svg>',
  gun: '<svg viewBox="0 0 24 24"><path d="M3 10h7l2-2v8l-2-2H3z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M14 12h1M17 10h1M17 14h1M20 12h1M20 9h1M20 15h1" stroke="currentColor" stroke-width="1.6"/></svg>',
  surface: '<svg viewBox="0 0 24 24"><path d="M12 4c5 0 8 3 7.5 7.5S16 20 11 19.5 3.5 15 4.5 10 8 4 12 4z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5 11c4 2 10 2 14 0" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="2 2"/></svg>',
  loop: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="13" rx="8" ry="4.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M18 9.5l2 1.5-2.6.8" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
};

const SPECIES: { value: ParticleKind; label: string }[] = [
  { value: 'electron', label: 'e⁻' },
  { value: 'positron', label: 'e⁺' },
  { value: 'proton', label: 'p' },
  { value: 'alpha', label: 'α' },
];

const DIRS: { value: string; label: string; v: Vec3 }[] = [
  { value: '+x', label: '+x', v: [1, 0, 0] },
  { value: '-x', label: '−x', v: [-1, 0, 0] },
  { value: '+y', label: '+y', v: [0, 1, 0] },
  { value: '-y', label: '−y', v: [0, -1, 0] },
  { value: '+z', label: '+z', v: [0, 0, 1] },
  { value: '-z', label: '−z', v: [0, 0, -1] },
];

interface DragState {
  id: string;
  part: 'body' | 'handle' | 'deform';
  pointerId: number;
  plane: THREE.Plane;
  offset: THREE.Vector3;
  moved: boolean;
  startX: number;
  startY: number;
  /** For deform drags: index of the bump being pulled, and its start amplitude. */
  bump?: number;
  bumpStart?: THREE.Vector3;
  bumpNormal?: THREE.Vector3;
  bumpAmp0?: number;
}

export class VectorsMode implements Mode {
  readonly id = 'vectors' as const;
  readonly title = 'Vectors';
  readonly scenes: SceneInfo[] = [{ id: 'sandbox', title: 'Fields & forces' }];
  readonly version = signal(0);

  private ctx!: ModeContext;
  private view!: VectorsView;
  /** The sandbox's own stage: the sim's view in a scene, seen by an orbiting camera. */
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 0.05, 400);
  private orbit!: OrbitControls;
  /** Detail of the visuals, from the app's quality setting. */
  private detail: VectorsDetail = detailFor({ preset: 'high', dprCap: 1.5, renderScale: 1, simScale: 1, bloom: true });
  private worker!: Worker;

  /** The simulation itself; everything else in this class adapts it to the screen, the pointer and the UI. */
  readonly sim = new VectorsSim(SANDBOX_REGION, { passed: (id) => this.onPassed(id) });
  private settings: ViewSettings = { ...DEFAULT_VIEW };
  private selected: string | null = null;


  private seq = 0;
  private inFlight = false;
  private fieldDirty = true;
  private resp: FieldResponse | null = null;
  /** Scene revision (`sim.revision`) the request in flight was made for. */
  private requestRev = -1;
  private sliceDirty = true;
  private lastSliceAt = 0;
  private objectsDirty = true;
  private lastRender = performance.now();
  private frameNo = 0;

  private palIds: string[] | null = null;

  private drag: DragState | null = null;
  private disposers: (() => void)[] = [];

  // ------------------------------------------------------------------ lifecycle
  init(ctx: ModeContext, sceneId: string): void {
    void sceneId;
    this.ctx = ctx;
    this.camera.position.set(15, 13, 19);
    this.camera.lookAt(0, 0, 0);
    this.orbit = new OrbitControls(this.camera, ctx.canvas);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.minDistance = 5;
    this.orbit.maxDistance = 70;
    this.orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    onCameraUse(this.orbit, () => ctx.did('look'));
    this.view = new VectorsView({ renderer: ctx.renderer, overlay: ctx.overlay }, this.sim.region);
    this.scene.add(this.view.root);
    this.detail = detailFor(ctx.quality.peek());
    this.view.setDetail(this.detail);
    this.disposers.push(
      ctx.quality.subscribe(() => {
        this.detail = detailFor(ctx.quality.peek());
        this.view.setDetail(this.detail);
        this.fieldDirty = true;
      }),
    );
    this.worker = new Worker(new URL('./fieldWorker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<FieldResponse>) => this.onField(e.data);
    this.worker.onerror = (e) => {
      console.error('field worker failed', e.message);
      this.inFlight = false;
    };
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
    this.worker.terminate();
    this.view.dispose();
    this.orbit.dispose();
  }

  currentScene(): string {
    return 'sandbox';
  }

  setScene(sceneId: string): void {
    void sceneId;
  }

  // ------------------------------------------------------------------ scene state
  private bump(): void {
    this.version.value = this.version.peek() + 1;
  }

  /** Call after any change to the scene objects or constants. */
  private touch(): void {
    this.sim.changed();
    this.afterSimChange();
  }

  /** The sim changed: mark what depends on it for an update (the view follows the sim itself, `view.sync`). */
  private afterSimChange(): void {
    this.fieldDirty = true;
    this.sliceDirty = true;
    this.objectsDirty = true;
  }

  private setObjects(objects: VObject[], view: Partial<ViewSettings>): void {
    this.sim.load(objects);
    this.afterLoad(view);
  }

  /** A whole new scene is in the sim: new view settings, no selection, an empty beam. */
  private afterLoad(view: Partial<ViewSettings>): void {
    this.settings = viewWith(view);
    this.selected = null;
    this.dropDrag();
    this.afterSimChange();
    this.bump();
  }

  // ------------------------------------------------------------------ time
  time(): TimeInfo {
    return {
      dt: DT,
      stepsPerSecond: STEPS_PER_SECOND,
      reversible: true,
      reverseNote:
        'Single test particles run backwards exactly (the Boris step is time-reversible). Beams pause while reversing: their particles are created at the gun and removed at the walls, which cannot be undone.',
      formatTime: (t) => `t = ${fmt(ns(t), 4)} ns`,
    };
  }

  simTime(): number {
    return this.sim.time();
  }

  step(dt: number): void {
    this.sim.step(dt >= 0 ? 1 : -1);
  }

  reset(): void {
    this.sim.reset();
  }

  // ------------------------------------------------------------------ render
  render(alpha: number): void {
    void alpha;
    const now = performance.now();
    const realDt = Math.min(0.1, (now - this.lastRender) / 1000);
    this.lastRender = now;
    this.frameNo++;
    if (this.view.sync(this.sim)) this.afterSimChange();
    this.view.advance(realDt, this.settings.tracers, DT);
    if (this.objectsDirty) {
      this.objectsDirty = false;
      this.view.syncObjects(this.sim.objects, this.selected, this.sim.src, this.sim.k);
      this.view.colorIntegrals(this.sim.objects, this.sim.src, this.sim.k);
      this.view.updateArrows(this.sim.src, this.sim.k, this.settings);
      this.view.emphasize(this.view.emphasis);
    }
    if (this.fieldDirty && !this.inFlight) this.requestField();
    if (this.sliceDirty && now - this.lastSliceAt > 120) {
      this.sliceDirty = false;
      this.lastSliceAt = now;
      this.view.slice.update(this.settings.slice, this.settings.sliceHeight, this.sim.src, this.sim.k);
      const glow = this.settings.slice !== 'div';
      if (this.view.glow !== glow) {
        this.view.glow = glow;
        this.objectsDirty = true;
      }
    }
    if (this.frameNo % 6 === 0) this.sim.checkEnergies();
    this.view.updateParticles([...this.sim.sims.values()], this.sim.src, this.sim.k, this.settings, this.sim.stepIndex === 0, this.sim.objects, this.selected);
    this.view.trapSphere.visible = this.sim.challenge === 'trap';
    this.orbit.update();
    this.view.updateLabels(this.camera);
    this.ctx.post.render(this.scene, this.camera);
  }

  private requestField(): void {
    this.fieldDirty = false;
    this.inFlight = true;
    this.requestRev = this.sim.revision;
    const req: FieldRequest = {
      seq: ++this.seq,
      src: this.sim.src,
      k: { ...this.sim.k },
      bounds: this.sim.region.halfSize,
      eLines: this.settings.eLines,
      bLines: this.settings.bLines,
      lineMode: this.settings.lineMode,
      lineDensity: this.settings.lineDensity,
      equipotentials: this.settings.equipotentials,
      isoResolution: this.detail.isoResolution,
      surfaces: this.sim.objects.filter((o): o is SurfaceObj => o.kind === 'surface').map((s) => ({ id: s.id, s: { center: s.center, radius: s.radius, axes: s.axes, bumps: s.bumps } })),
      loops: this.sim.objects.filter((o): o is LoopObj => o.kind === 'loop').map((l) => ({ id: l.id, l: { center: l.center, normal: l.normal, radius: l.radius, stretch: l.stretch, bumps: l.bumps } })),
    };
    this.worker.postMessage(req);
  }

  private onField(r: FieldResponse): void {
    this.inFlight = false;
    if (r.seq !== this.seq) return;
    this.resp = r;
    this.sim.setIntegrals(this.requestRev, r);
    this.view.setFieldGeometry(r, this.settings);
    this.view.updateArrows(this.sim.src, this.sim.k, this.settings);
    this.judgeField();
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.view.resize(width, height);
  }

  setCamera(position: [number, number, number], target: [number, number, number]): void {
    this.camera.position.set(...position);
    this.orbit.target.set(...target);
    // the orbit keeps at least minDistance from its target; this view is meant to be closer
    this.orbit.minDistance = Math.min(this.orbit.minDistance, this.camera.position.distanceTo(this.orbit.target));
    this.orbit.update();
  }

  settled(): boolean {
    return !this.inFlight && !this.fieldDirty && !this.sliceDirty && !this.objectsDirty && this.view.syncedWith(this.sim);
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

  /** Keep a coordinate 0.2 cm inside the sim's region. */
  private clamp(x: number): number {
    return clampToRegion(this.sim.region, x, REGION_MARGIN_CM);
  }

  private raycaster = new THREE.Raycaster();

  /** The world ray under a pointer position. */
  private rayAt(clientX: number, clientY: number): THREE.Ray {
    const r = this.ctx.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.ray.clone();
  }

  /** The same ray in the sim's local cm, where drags are worked out. */
  private localRayAt(clientX: number, clientY: number): THREE.Ray {
    return this.view.localRay(this.rayAt(clientX, clientY));
  }

  private editable(o: VObject | undefined): o is VObject {
    return !!o && !o.locked;
  }

  private onDown(e: PointerEvent): void {
    if (e.button !== 0 || this.ctx.uiBusy()) return;
    const hit = this.view.pick(this.rayAt(e.clientX, e.clientY), this.camera, e.altKey);
    if (!hit) {
      this.pendingDeselect = { x: e.clientX, y: e.clientY };
      return;
    }
    const o = this.sim.find(hit.id);
    if (!o) return;
    if (this.selected !== o.id) {
      this.selected = o.id;
      this.objectsDirty = true;
      this.bump();
    }
    if (!this.editable(o)) return;
    // own this drag: keep OrbitControls out of it
    this.orbit.enabled = false;
    e.stopPropagation();
    this.drag = this.startDrag(o, hit, e);
  }

  private pendingDeselect: { x: number; y: number } | null = null;

  private startDrag(o: VObject, hit: Pick, e: PointerEvent): DragState {
    const camDir = new THREE.Vector3();
    this.camera.getWorldDirection(camDir);
    const anchor = v3(anchorOf(o));
    const base: DragState = { id: o.id, part: hit.part, pointerId: e.pointerId, plane: new THREE.Plane(), offset: new THREE.Vector3(), moved: false, startX: e.clientX, startY: e.clientY };
    if (e.altKey && (o.kind === 'surface' || o.kind === 'loop')) {
      base.part = 'deform';
      base.plane.setFromNormalAndCoplanarPoint(camDir.clone().negate(), hit.point);
      base.bumpStart = hit.point.clone();
      if (o.kind === 'surface') {
        const local = hit.point.clone().sub(v3(o.center)).divide(v3(o.axes)).normalize();
        const d: Vec3 = [local.x, local.y, local.z];
        let idx = o.bumps.findIndex((b) => Math.acos(Math.min(1, dot(b.dir, d))) < 0.35);
        if (idx < 0) {
          o.bumps.push({ dir: d, amplitude: 0, width: 0.45 });
          idx = o.bumps.length - 1;
        }
        base.bump = idx;
        base.bumpAmp0 = o.bumps[idx]!.amplitude;
        base.bumpNormal = hit.point.clone().sub(v3(o.center)).normalize();
      } else {
        const [e1, e2] = planeBasis(normalize([...o.normal] as Vec3));
        const rel = sub([hit.point.x, hit.point.y, hit.point.z], o.center);
        const angle = Math.atan2(dot(rel, e2) / o.stretch[1], dot(rel, e1) / o.stretch[0]);
        let idx = o.bumps.findIndex((b) => Math.abs(wrapAngle(b.angle - angle)) < 0.35);
        if (idx < 0) {
          o.bumps.push({ angle, amplitude: 0, width: 0.35 });
          idx = o.bumps.length - 1;
        }
        base.bump = idx;
        base.bumpAmp0 = o.bumps[idx]!.amplitude;
        base.bumpNormal = hit.point.clone().sub(v3(o.center)).normalize();
      }
      return base;
    }
    if (hit.part === 'handle') {
      base.plane.setFromNormalAndCoplanarPoint(camDir.clone().negate(), anchor);
      return base;
    }
    if (e.shiftKey) {
      // vertical move: plane through the anchor containing the vertical, facing the camera
      const n = new THREE.Vector3(camDir.x, 0, camDir.z);
      if (n.lengthSq() < 1e-6) n.set(0, 0, 1);
      base.plane.setFromNormalAndCoplanarPoint(n.normalize(), anchor);
    } else {
      base.plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), anchor);
    }
    const p = this.localRayAt(e.clientX, e.clientY).intersectPlane(base.plane, new THREE.Vector3());
    if (p) base.offset.copy(anchor).sub(p);
    return base;
  }

  private onMove(e: PointerEvent): void {
    const d = this.drag;
    if (!d) {
      if (e.buttons === 0 && e.target === this.ctx.canvas) {
        const hit = this.view.pick(this.rayAt(e.clientX, e.clientY), this.camera);
        const o = hit ? this.sim.find(hit.id) : undefined;
        this.ctx.canvas.style.cursor = o ? (o.locked ? 'not-allowed' : hit!.part === 'handle' ? 'crosshair' : 'grab') : '';
      }
      return;
    }
    if (e.pointerId !== d.pointerId) return;
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 3) return;
    d.moved = true;
    this.ctx.canvas.style.cursor = 'grabbing';
    const o = this.sim.find(d.id);
    if (!o) return;
    const p = this.localRayAt(e.clientX, e.clientY).intersectPlane(d.plane, new THREE.Vector3());
    if (!p) return;
    if (d.part === 'deform') {
      const amp = (d.bumpAmp0 ?? 0) + p.clone().sub(d.bumpStart!).dot(d.bumpNormal!) / Math.max(0.5, (o as SurfaceObj | LoopObj).radius);
      const clamped = Math.max(-0.6, Math.min(1.5, amp));
      if (o.kind === 'surface') o.bumps[d.bump!]!.amplitude = clamped;
      else if (o.kind === 'loop') o.bumps[d.bump!]!.amplitude = clamped;
    } else if (d.part === 'handle') {
      const a = v3(anchorOf(o));
      const dirV = p.clone().sub(a);
      const len = dirV.length();
      if (len < 1e-3) return;
      dirV.divideScalar(len);
      const dv: Vec3 = [dirV.x, dirV.y, dirV.z];
      if (o.kind === 'wire' || o.kind === 'uniformE' || o.kind === 'uniformB' || o.kind === 'gun') o.dir = dv;
      else if (o.kind === 'loop') o.normal = dv;
      else if (o.kind === 'particle') {
        o.dir = dv;
        o.speed = clampSpeed((Math.max(0, len - 0.6) / 2.4) ** 2);
      }
    } else {
      p.add(d.offset);
      const np: Vec3 = [this.clamp(p.x), this.clamp(p.y), this.clamp(p.z)];
      setAnchor(o, np);
    }
    this.touch();
  }

  /** The object under the pointer has gone or was replaced (undo, a preset, Delete): the rest of the drag does nothing. */
  private dropDrag(): void {
    if (!this.drag) return;
    this.drag = null;
    this.orbit.enabled = true;
    this.ctx.canvas.style.cursor = '';
  }

  private onUp(e: PointerEvent): void {
    if (this.pendingDeselect && e.button === 0) {
      const moved = Math.hypot(e.clientX - this.pendingDeselect.x, e.clientY - this.pendingDeselect.y) > 4;
      if (!moved && this.selected) {
        this.selected = null;
        this.objectsDirty = true;
        this.bump();
      }
      this.pendingDeselect = null;
    }
    const d = this.drag;
    if (!d || e.pointerId !== d.pointerId) return;
    this.drag = null;
    this.orbit.enabled = true;
    this.ctx.canvas.style.cursor = '';
    if (d.moved) {
      const o = this.sim.find(d.id);
      const label = d.part === 'deform' ? 'Deform' : d.part === 'handle' ? 'Turn' : 'Move';
      this.ctx.commit(`${label} ${o ? kindName(o.kind) : ''}`);
      if (label === 'Move') this.ctx.did('move');
      this.judgeField();
    }
  }

  // ------------------------------------------------------------------ palette & editing
  guide(): GuideStep[] {
    return VECTORS_GUIDE;
  }

  palette(): PaletteItem[] {
    const all: PaletteItem[] = [
      { id: 'charge+', label: '+q', glyph: GLYPHS.plus, hint: 'Positive charge (a small charged ball). Drag into the scene.' },
      { id: 'charge-', label: '−q', glyph: GLYPHS.minus, hint: 'Negative charge.' },
      { id: 'wire', label: 'Wire', glyph: GLYPHS.wire, hint: 'Long straight wire carrying a current.' },
      { id: 'uniformE', label: 'E₀', glyph: GLYPHS.uniformE, hint: 'Uniform electric field filling space.' },
      { id: 'uniformB', label: 'B₀', glyph: GLYPHS.uniformB, hint: 'Uniform magnetic field filling space.' },
      { id: 'particle', label: 'e⁻', glyph: GLYPHS.particle, hint: 'Test particle (64-bit, with trail). Drag its white handle to aim and set the speed.' },
      { id: 'gun', label: 'Gun', glyph: GLYPHS.gun, hint: 'Particle gun: a beam of thousands of particles on the GPU (32-bit).' },
      { id: 'surface', label: 'Gauss', glyph: GLYPHS.surface, hint: 'Closed Gauss surface; shows the electric flux. Alt-drag on it to deform.' },
      { id: 'loop', label: 'Loop', glyph: GLYPHS.loop, hint: 'Ampère loop; shows the circulation of B. Alt-drag on it to deform.' },
    ];
    return this.palIds ? all.filter((p) => this.palIds!.includes(p.id)) : all;
  }

  place(itemId: string, clientX: number, clientY: number): void {
    if (this.palIds && !this.palIds.includes(itemId)) return;
    const p = this.view.planePoint(this.rayAt(clientX, clientY), 0) ?? new THREE.Vector3();
    const pos: Vec3 = [this.clamp(p.x), 0, this.clamp(p.z)];
    let o: VObject;
    switch (itemId) {
      case 'charge+':
      case 'charge-':
        if (this.full('charge')) return;
        o = { kind: 'charge', id: newId('charge'), pos, q: itemId === 'charge+' ? 1 : -1, radius: 0.25 };
        break;
      case 'wire':
        if (this.full('wire')) return;
        o = { kind: 'wire', id: newId('wire'), point: pos, dir: [0, 1, 0], current: 1, radius: 0.12 };
        break;
      case 'uniformE':
      case 'uniformB': {
        const existing = this.sim.objects.find((x) => x.kind === itemId);
        if (existing) {
          this.selected = existing.id;
          this.objectsDirty = true;
          this.bump();
          return this.ctx.toast('A uniform field fills all space; there is one of each. Selected the existing one.');
        }
        o = { kind: itemId, id: newId(itemId), pos, dir: itemId === 'uniformE' ? [1, 0, 0] : [0, 1, 0], magnitude: itemId === 'uniformE' ? fromSI.efield(2e3) : fromSI.bfield(1e-3) };
        break;
      }
      case 'particle':
        o = { kind: 'particle', id: newId('particle'), pos, dir: [1, 0, 0], speed: 0.02, species: 'electron' };
        break;
      case 'gun':
        if (this.full('gun')) return;
        o = { kind: 'gun', id: newId('gun'), pos, dir: [1, 0, 0], speed: 0.02, species: 'electron', spread: 0.08 };
        break;
      case 'surface':
        o = { kind: 'surface', id: newId('surface'), center: pos, radius: 3, axes: [1, 1, 1], bumps: [] };
        break;
      case 'loop':
        o = { kind: 'loop', id: newId('loop'), center: pos, normal: [0, 1, 0], radius: 2.5, stretch: [1, 1], bumps: [] };
        break;
      default:
        return;
    }
    if (!this.sim.add(o)) return;
    this.selected = o.id;
    this.afterSimChange();
    this.bump();
    this.ctx.commit(`Add ${kindName(o.kind)}`);
    if (o.kind === 'charge' || o.kind === 'particle') this.ctx.did(o.kind);
  }

  /** True (and a toast) if no more objects of this kind fit (see `VectorsSim.cap`). */
  private full(kind: VKind): boolean {
    if (!this.sim.full(kind)) return false;
    this.ctx.toast(`At most ${this.sim.cap(kind)} ${kind}s`);
    return true;
  }

  edit(command: 'delete' | 'duplicate' | 'deselect'): void {
    const o = this.sim.find(this.selected);
    if (command === 'deselect' || !o) {
      if (this.selected) {
        this.selected = null;
        this.objectsDirty = true;
        this.bump();
      }
      return;
    }
    if (o.locked) return this.ctx.toast('This object is fixed by the challenge');
    if (command === 'delete') {
      this.sim.remove(o.id);
      this.selected = null;
      this.dropDrag();
      this.afterSimChange();
      this.bump();
      this.ctx.commit(`Delete ${kindName(o.kind)}`);
    } else {
      if (o.kind === 'uniformE' || o.kind === 'uniformB') return this.ctx.toast('There is one uniform field of each kind; change its strength instead');
      if (this.palIds && !this.palIds.some((p) => p.startsWith(o.kind))) return;
      if (this.full(o.kind)) return;
      const c = this.sim.duplicate(o.id);
      if (!c) return;
      this.selected = c.id;
      this.afterSimChange();
      this.bump();
      this.ctx.commit(`Duplicate ${kindName(o.kind)}`);
    }
  }

  // ------------------------------------------------------------------ controls
  controls(): ParamGroup[] {
    const groups: ParamGroup[] = [];
    const sel = this.sim.find(this.selected);
    if (sel) groups.push(this.selectionGroup(sel));
    groups.push(this.viewGroup());
    groups.push(this.whatIfGroup());
    return groups;
  }

  private p(spec: Omit<ParamSpec, 'set'> & { set(v: number): void }, after: () => void = () => this.touch()): ParamSpec {
    return {
      ...spec,
      set: (v: number) => {
        spec.set(v);
        after();
      },
    };
  }

  private dirChoice(get: () => Vec3, set: (v: Vec3) => void, label = 'Direction'): ChoiceSpec {
    return {
      id: 'sel-dir',
      label,
      options: DIRS.map((d) => ({ value: d.value, label: d.label })),
      get: () => {
        const v = get();
        return DIRS.find((d) => d.v[0] === v[0] && d.v[1] === v[1] && d.v[2] === v[2])?.value ?? '';
      },
      set: (v) => {
        const d = DIRS.find((x) => x.value === v);
        if (d) {
          set([...d.v] as Vec3);
          this.touch();
        }
      },
      hint: 'Or drag the white handle in the scene.',
    };
  }

  private selectionGroup(o: VObject): ParamGroup {
    const title = `Selected: ${kindName(o.kind)}`;
    if (o.locked) return { id: 'sel', title, params: [], note: o.kind === 'gate' || o.kind === 'target' ? 'Challenge marker.' : 'Fixed by the challenge.' };
    switch (o.kind) {
      case 'charge':
        return {
          id: 'sel',
          title,
          note: 'Drag to move, Shift-drag to move vertically.',
          params: [
            this.p({ id: 'sel-q', label: 'Charge', symbol: 'q', unit: 'nC', min: -10, max: 10, step: 0.05, digits: 3, get: () => o.q, set: (v) => (o.q = v) }),
            this.p({ id: 'sel-radius', label: 'Ball radius', symbol: 'a', unit: 'cm', min: 0.05, max: 1.5, step: 0.01, digits: 2, get: () => o.radius, set: (v) => (o.radius = v), hint: 'The charge is a uniformly charged ball; outside it the field is exactly Coulomb.' }),
          ],
        };
      case 'wire':
        return {
          id: 'sel',
          title,
          note: 'Drag to move, white handle to tilt.',
          choices: [this.dirChoice(() => o.dir, (v) => (o.dir = v))],
          params: [
            this.p({ id: 'sel-I', label: 'Current', symbol: 'I', unit: 'A', min: -300, max: 300, step: 0.5, digits: 4, get: () => toSI.current(o.current), set: (v) => (o.current = fromSI.current(v)) }),
            this.p({ id: 'sel-radius', label: 'Wire radius', symbol: 'a', unit: 'cm', min: 0.05, max: 1, step: 0.01, digits: 2, get: () => o.radius, set: (v) => (o.radius = v) }),
          ],
        };
      case 'uniformE':
        return {
          id: 'sel',
          title,
          note: 'Fills all space; the arrow is only its handle.',
          choices: [this.dirChoice(() => o.dir, (v) => (o.dir = v))],
          params: [this.p({ id: 'sel-E0', label: 'Strength', symbol: '|\\vec E_0|', unit: 'kV/m', min: 0.01, max: 2000, scale: 'log', digits: 3, get: () => toSI.efield(o.magnitude) / 1e3, set: (v) => (o.magnitude = fromSI.efield(v * 1e3)) })],
        };
      case 'uniformB':
        return {
          id: 'sel',
          title,
          note: 'Fills all space; the arrow is only its handle.',
          choices: [this.dirChoice(() => o.dir, (v) => (o.dir = v))],
          params: [this.p({ id: 'sel-B0', label: 'Strength', symbol: '|\\vec B_0|', unit: 'mT', min: 0.001, max: 100, scale: 'log', digits: 4, get: () => toSI.bfield(o.magnitude) * 1e3, set: (v) => (o.magnitude = fromSI.bfield(v * 1e-3)) })],
        };
      case 'particle':
      case 'gun': {
        const params: ParamSpec[] = [
          this.p({ id: 'sel-speed', label: 'Launch speed', symbol: '\\beta', unit: 'c', min: 1e-4, max: 0.95, scale: 'log', digits: 3, get: () => o.speed, set: (v) => (o.speed = clampSpeed(v)), hint: 'As a fraction of the speed of light.' }),
        ];
        if (o.kind === 'gun') params.push(this.p({ id: 'sel-spread', label: 'Beam spread', symbol: '\\vartheta', unit: '°', min: 0, max: 45, step: 0.5, digits: 3, get: () => (o.spread * 180) / Math.PI, set: (v) => (o.spread = (v * Math.PI) / 180) }));
        return {
          id: 'sel',
          title,
          note: o.kind === 'particle' ? 'Drag the white handle to aim; its length sets the speed. Editing restarts this particle.' : 'Drag the white handle to aim.',
          choices: [
            {
              id: 'sel-species',
              label: 'Species',
              options: SPECIES,
              get: () => o.species,
              set: (v) => {
                o.species = v as ParticleKind;
                this.touch();
                this.objectsDirty = true;
              },
            },
            this.dirChoice(() => o.dir, (v) => (o.dir = v)),
          ],
          params,
        };
      }
      case 'surface':
        return {
          id: 'sel',
          title,
          note: 'Alt-drag on the surface to push or pull it. Drag to move it.',
          toggles: [{ id: 'sel-plain', label: 'Remove bumps', get: () => o.bumps.length === 0, set: (v) => { if (v) { o.bumps = []; this.touch(); } } }],
          params: [
            this.p({ id: 'sel-R', label: 'Size', symbol: 'R', unit: 'cm', min: 0.5, max: 10, step: 0.05, digits: 3, get: () => o.radius, set: (v) => (o.radius = v) }),
            this.p({ id: 'sel-ax', label: 'Stretch x', symbol: 's_x', unit: '', min: 0.3, max: 2.5, step: 0.01, digits: 2, get: () => o.axes[0], set: (v) => (o.axes = [v, o.axes[1], o.axes[2]]) }),
            this.p({ id: 'sel-ay', label: 'Stretch y', symbol: 's_y', unit: '', min: 0.3, max: 2.5, step: 0.01, digits: 2, get: () => o.axes[1], set: (v) => (o.axes = [o.axes[0], v, o.axes[2]]) }),
            this.p({ id: 'sel-az', label: 'Stretch z', symbol: 's_z', unit: '', min: 0.3, max: 2.5, step: 0.01, digits: 2, get: () => o.axes[2], set: (v) => (o.axes = [o.axes[0], o.axes[1], v]) }),
          ],
        };
      case 'loop':
        return {
          id: 'sel',
          title,
          note: 'Alt-drag on the loop to bend it; white handle tilts it.',
          choices: [this.dirChoice(() => o.normal, (v) => (o.normal = v), 'Normal')],
          toggles: [{ id: 'sel-plain', label: 'Remove bumps', get: () => o.bumps.length === 0, set: (v) => { if (v) { o.bumps = []; this.touch(); } } }],
          params: [
            this.p({ id: 'sel-R', label: 'Size', symbol: 'R', unit: 'cm', min: 0.3, max: 10, step: 0.05, digits: 3, get: () => o.radius, set: (v) => (o.radius = v) }),
            this.p({ id: 'sel-sx', label: 'Stretch 1', symbol: 's_1', unit: '', min: 0.3, max: 2.5, step: 0.01, digits: 2, get: () => o.stretch[0], set: (v) => (o.stretch = [v, o.stretch[1]]) }),
            this.p({ id: 'sel-sy', label: 'Stretch 2', symbol: 's_2', unit: '', min: 0.3, max: 2.5, step: 0.01, digits: 2, get: () => o.stretch[1], set: (v) => (o.stretch = [o.stretch[0], v]) }),
          ],
        };
      default:
        return { id: 'sel', title, params: [] };
    }
  }

  private viewGroup(): ParamGroup {
    const s = this.settings;
    const geo = (): void => {
      this.fieldDirty = true;
      this.objectsDirty = true;
    };
    const tog = (id: keyof ViewSettings & string, label: string, hint?: string, after: () => void = geo) => ({
      id: `view-${id}`,
      label,
      hint,
      get: () => s[id] as boolean,
      set: (v: boolean) => {
        (s as unknown as Record<string, unknown>)[id] = v;
        after();
      },
    });
    return {
      id: 'view',
      title: 'Show',
      toggles: [
        tog('eLines', 'Electric field lines (solid)'),
        tog('bLines', 'Magnetic field lines (dashed)'),
        tog('equipotentials', 'Equipotential surfaces'),
        tog('arrows', 'Arrow grid on the slice plane'),
        tog('trails', 'Particle trails'),
        tog('forces', 'Force arrows on particles', 'Warm: electric force q·E. Cool: magnetic force q·v×B. Lengths are log-scaled.'),
      ],
      choices: [
        {
          id: 'view-lineMode',
          label: 'Field lines',
          options: [
            { value: 'plane', label: 'Work plane' },
            { value: '3d', label: '3D' },
          ],
          get: () => s.lineMode,
          set: (v) => {
            s.lineMode = v as ViewSettings['lineMode'];
            geo();
          },
          hint: 'Work plane: lines seeded in the horizontal plane through each source. 3D: seeded all around, density ∝ |q|.',
        },
        {
          id: 'view-tracers',
          label: 'Flow tracers (illustration)',
          options: [
            { value: 'E', label: 'E' },
            { value: 'B', label: 'B' },
            { value: 'off', label: 'Off' },
          ],
          get: () => s.tracers,
          set: (v) => (s.tracers = v as ViewSettings['tracers']),
          hint: 'Dots drifting along the field direction. They show direction only; they are not particles.',
        },
        {
          id: 'view-slice',
          label: 'Slice heat map',
          options: [
            { value: 'none', label: 'Off' },
            { value: 'potential', label: 'φ' },
            { value: 'div', label: '∇·E' },
            { value: 'curl', label: '∇×B' },
            { value: 'grad', label: '|∇φ|' },
          ],
          get: () => s.slice,
          set: (v) => {
            s.slice = v as ViewSettings['slice'];
            this.sliceDirty = true;
            this.lastSliceAt = 0;
          },
          hint: 'Operators by central finite differences on the horizontal slice.',
        },
      ],
      params: [
        this.p({ id: 'view-density', label: 'Line density', symbol: 'N/q', unit: 'per nC', min: 2, max: 24, step: 1, digits: 2, get: () => s.lineDensity, set: (v) => (s.lineDensity = Math.round(v)) }, geo),
        this.p({ id: 'view-slice-h', label: 'Slice height', symbol: 'y', unit: 'cm', min: -10, max: 10, step: 0.1, digits: 3, get: () => s.sliceHeight, set: (v) => (s.sliceHeight = v) }, () => {
          this.sliceDirty = true;
          this.objectsDirty = true;
        }),
      ],
    };
  }

  private whatIfGroup(): ParamGroup {
    return {
      id: 'whatif',
      title: 'Constants of nature',
      whatIf: true,
      note: 'μ₀ := 1/(ε₀·c²) follows. Particle launch speeds stay given as fractions of c.',
      params: [
        this.p({ id: 'eps0', label: 'Vacuum permittivity', symbol: '\\varepsilon_0', unit: 'F/m', min: UNITS.eps0_SI * 0.1, max: UNITS.eps0_SI * 10, scale: 'log', digits: 4, ourValue: UNITS.eps0_SI, get: () => this.sim.k.eps0 * UNITS.eps0_SI, set: (v) => (this.sim.k.eps0 = v / UNITS.eps0_SI) }),
        this.p({ id: 'c', label: 'Speed of light', symbol: 'c', unit: 'm/s', min: UNITS.c_m_per_s * 0.05, max: UNITS.c_m_per_s * 20, scale: 'log', digits: 4, ourValue: UNITS.c_m_per_s, get: () => this.sim.k.c * UNITS.c_m_per_s, set: (v) => (this.sim.k.c = v / UNITS.c_m_per_s) }),
      ],
    };
  }

  // ------------------------------------------------------------------ formulas
  formulas(): FormulaSpec[] {
    const sel = this.sim.find(this.selected);
    const eps = `\\varepsilon_0 = \\htmlData{param=eps0}{${texNum(this.sim.k.eps0 * UNITS.eps0_SI, 4)}}\\,\\mathrm{F/m}`;
    const mu = `\\mu_0 = \\tfrac{1}{\\varepsilon_0 c^2} = ${texNum(mu0(this.sim.k) * UNITS.mu0_SI, 4)}\\,\\mathrm{H/m}`;
    const out: FormulaSpec[] = [];
    const qLive = sel?.kind === 'charge' && !sel.locked ? `\\qquad q = \\htmlData{param=sel-q}{${texNum(sel.q, 3)}}\\,\\mathrm{nC}` : '';
    out.push({
      id: 'coulomb',
      title: 'Electric field of the charges',
      tex: () =>
        `\\htmlData{term=e-field}{\\vec E}(\\vec r) = \\htmlData{term=charges}{\\sum_i q_i}\\,\\frac{\\htmlData{term=distance}{\\vec r-\\vec r_i}}{4\\pi\\,\\htmlData{term=eps0}{\\varepsilon_0}\\,|\\vec r-\\vec r_i|^3} + \\htmlData{term=uniform-e}{\\vec E_0}\\\\[4pt]\\small ${eps}${qLive}`,
      terms: TERM_NOTES,
    });
    const iLive = sel?.kind === 'wire' && !sel.locked ? `\\qquad I = \\htmlData{param=sel-I}{${texNum(toSI.current(sel.current), 3)}}\\,\\mathrm{A}` : '';
    out.push({
      id: 'wire',
      title: 'Magnetic field of a wire',
      tex: () =>
        `|\\htmlData{term=b-field}{\\vec B}| = \\frac{\\htmlData{term=mu0}{\\mu_0}\\,\\htmlData{term=wire-current}{I}}{2\\pi\\,\\htmlData{term=rho}{\\rho}}\\\\[4pt]\\small ${mu}${iLive}`,
      terms: TERM_NOTES,
    });
    const vLive = (sel?.kind === 'particle' || sel?.kind === 'gun') && !sel.locked ? `\\qquad \\beta = \\htmlData{param=sel-speed}{${texNum(sel.speed, 3)}}` : '';
    out.push({
      id: 'lorentz',
      title: 'Lorentz force (integrated by the Boris method)',
      tex: () =>
        `\\htmlData{term=momentum}{\\frac{\\mathrm d\\vec p}{\\mathrm dt}} \\htmlData{term=lorentz}{=} \\htmlData{term=force-e}{q\\,\\vec E} + \\htmlData{term=force-b}{q\\,\\vec v\\times\\vec B},\\quad \\vec p = \\gamma\\, m\\,\\vec v${vLive ? `\\\\[4pt]\\small ${vLive.replace('\\qquad ', '')}` : ''}`,
      terms: TERM_NOTES,
    });
    const flux = this.resp?.flux[0];
    if (this.sim.objects.some((o) => o.kind === 'surface')) {
      out.push({
        id: 'gauss',
        title: 'Gauss’s law (live)',
        tex: () => {
          const live = flux
            ? `\\\\[4pt]\\small ${texNum(toSI.efield(flux.flux) * toSI.length(1) ** 2, 5)}\\,\\mathrm{V{\\cdot}m} \\;\\text{vs}\\; ${texNum((toSI.efield(flux.enclosed / this.sim.k.eps0)) * toSI.length(1) ** 2, 5)}\\,\\mathrm{V{\\cdot}m}`
            : '';
          return `\\htmlData{term=flux}{\\oint_S \\vec E\\cdot\\mathrm d\\vec A} = \\frac{\\htmlData{term=q-enc}{Q_\\mathrm{enc}}}{\\varepsilon_0}${live}`;
        },
        terms: TERM_NOTES,
      });
    }
    const circ = this.resp?.circulation[0];
    if (this.sim.objects.some((o) => o.kind === 'loop')) {
      out.push({
        id: 'ampere',
        title: 'Ampère’s law (live)',
        tex: () => {
          const live = circ
            ? `\\\\[4pt]\\small ${texNum(toSI.bfield(circ.circulation) * toSI.length(1), 5)}\\,\\mathrm{T{\\cdot}m} \\;\\text{vs}\\; ${texNum(toSI.bfield(mu0(this.sim.k) * circ.enclosed) * toSI.length(1), 5)}\\,\\mathrm{T{\\cdot}m}`
            : '';
          return `\\htmlData{term=circulation}{\\oint_C \\vec B\\cdot\\mathrm d\\vec s} = \\mu_0\\,\\htmlData{term=i-enc}{I_\\mathrm{enc}}${live}`;
        },
        terms: TERM_NOTES,
      });
    }
    return out;
  }

  highlight(termId: string | null): void {
    this.view.emphasize(termId);
  }

  // ------------------------------------------------------------------ info, legends, diagnostics, probe
  info(): InfoContent {
    return VECTORS_INFO;
  }

  legends(): LegendSpec[] {
    const out: LegendSpec[] = [];
    const s = this.settings;
    const hasE = this.sim.src.charges.length > 0 || norm(this.sim.src.uniformE) > 0;
    const hasB = this.sim.src.wires.length > 0 || norm(this.sim.src.uniformB) > 0;
    const r2 = (x: number): number => Number(x.toPrecision(2));
    if (s.eLines && hasE) out.push({ id: 'e', title: '|E| on solid lines', kind: 'sequential', from: LINE_CMAP_FROM, scale: 'log', unit: 'V/m', min: r2(toSI.efield(this.view.eRange.lo)), max: r2(toSI.efield(this.view.eRange.hi)) });
    if (s.bLines && hasB) out.push({ id: 'b', title: '|B| on dashed lines', kind: 'sequential', from: LINE_CMAP_FROM, scale: 'log', unit: 'T', min: r2(toSI.bfield(this.view.bRange.lo)), max: r2(toSI.bfield(this.view.bRange.hi)) });
    const sw: { color: string; label: string }[] = [];
    if (this.sim.objects.some((o) => o.kind === 'charge' || o.kind === 'particle' || o.kind === 'gun')) {
      sw.push({ color: hex(signColor(1)), label: 'positive' }, { color: hex(signColor(-1)), label: 'negative' });
    }
    if (s.forces && this.sim.sims.size) sw.push({ color: '#ffc773', label: 'force q·E' }, { color: '#73e5ff', label: 'force q·v×B' });
    if (s.tracers !== 'off') sw.push({ color: '#c9d6e3', label: `tracers: direction of ${s.tracers} only` });
    if (sw.length) out.push({ id: 'sw', title: 'Colours', kind: 'swatches', swatches: sw });
    if (this.sim.objects.some((o) => o.kind === 'gun')) out.push({ id: 'beam', title: 'Beam speed', kind: 'sequential', unit: 'c', min: 0, max: r2(this.view.betaMax) });
    // levels ±0.25 … ±4 times the reference potential, coloured on a signed log scale (isoColorT)
    if (s.equipotentials && this.resp?.isoScale) out.push({ id: 'iso', title: 'Equipotentials φ', kind: 'diverging', scale: 'asinh', unit: 'V', min: r2(toSI.potential(-4 * this.resp.isoScale)), max: r2(toSI.potential(4 * this.resp.isoScale)) });
    if (this.sim.objects.some((o) => o.kind === 'surface')) out.push({ id: 'flux', title: 'E·n̂ on the surface: inward · outward', kind: 'diverging' });
    if (this.sim.objects.some((o) => o.kind === 'loop')) out.push({ id: 'circ', title: 'B·t̂ along the loop: against · along', kind: 'diverging' });
    const sl = this.view.slice.legend;
    // The slice heat map covers the whole work plane, so its legend goes first (the legend panel scrolls).
    if (sl && s.slice !== 'none') out.unshift({ id: 'slice', title: `${sl.title.replace(' (slice)', '')} at y = ${fmt(s.sliceHeight, 3)} cm`, kind: sl.kind, scale: sl.scale, unit: sl.unit, min: r2(sl.min), max: r2(sl.max) });
    if (sl && (s.slice === 'div' || s.slice === 'curl')) {
      const [source, law] = s.slice === 'div' ? ['charge', '∇·E = ρ/ε₀'] : ['wire', '∇×B = μ₀·J'];
      out.splice(1, 0, {
        id: 'slice-cuts', title: 'On the slice', kind: 'swatches',
        swatches: this.view.slice.cuts
          ? [{ color: CUT_COLOR, label: `cut through a ${source}: ${law}` }, { color: NOTHING, label: 'everywhere else exactly 0' }]
          : [{ color: NOTHING, label: `exactly 0 everywhere: no ${source} at this height` }],
      });
    }
    return out;
  }

  diagnostics(): Diagnostic[] {
    const out: Diagnostic[] = [];
    let i = 0;
    for (const [id, sp] of this.sim.sims) {
      if (i >= 6) break;
      i++;
      const o = this.sim.find(id) as ParticleObj | undefined;
      const label = `${SPECIES.find((s) => s.value === o?.species)?.label ?? '?'} ${i} energy`;
      const ke = toSI.energyEV(sp.kinetic(this.sim.src, this.sim.k));
      const stopped = this.sim.stopAt.has(id);
      out.push({
        id: `p-${id}`,
        label,
        value: `${fmtSI(ke, 'eV', 4)}${stopped ? ' · left the box' : ''}`,
        drift: Number.isNaN(sp.w0) ? 0 : sp.maxDrift,
        limit: 1e-3,
        driftKind: 'relative',
        detail: 'Total energy (kinetic + q·φ) compared with its value at launch or at the last change of the fields (energy is conserved only while they stay fixed), relative to the largest kinetic energy since then. The Boris method keeps this error bounded in static fields; it grows only where the step is too coarse (very close passes).',
      });
    }
    for (const f of this.resp?.flux ?? []) {
      const total = this.sim.src.charges.reduce((a, c) => a + Math.abs(c.q), 0) / this.sim.k.eps0 || 1;
      const exp = f.enclosed / this.sim.k.eps0;
      out.push({
        id: `g-${f.id}`,
        label: 'Gauss: Φ − Q/ε₀',
        value: `Φ = ${fmtSI(toSI.efield(f.flux) * toSI.length(1) ** 2, 'V·m', 5)}`,
        drift: Math.abs(f.flux - exp) / total,
        limit: 1e-6,
        driftKind: 'relative',
        detail: `Numerical flux (adaptive Gauss–Kronrod, ${f.evaluations} field evaluations, error estimate ${fmt(f.error / total, 2)} relative) minus enclosed charge / ε₀${f.cut ? ' (a charge ball is cut by the surface; its enclosed part is integrated over its volume)' : ''}. Relative to Σ|q|/ε₀.`,
      });
    }
    for (const c of this.resp?.circulation ?? []) {
      const total = (this.sim.src.wires.reduce((a, w) => a + Math.abs(w.current), 0) || 1) * mu0(this.sim.k);
      out.push({
        id: `a-${c.id}`,
        label: 'Ampère: ∮B·ds − μ₀I',
        value: `∮ = ${fmtSI(toSI.bfield(c.circulation) * toSI.length(1), 'T·m', 5)}`,
        drift: Math.abs(c.circulation - mu0(this.sim.k) * c.enclosed) / total,
        limit: 1e-6,
        driftKind: 'relative',
        detail: `Numerical circulation (adaptive quadrature, error estimate ${fmt(c.error / total, 2)} relative) minus μ₀ times the enclosed current${c.cut ? ' (a wire cross-section is cut by the loop)' : ''}. Relative to μ₀·Σ|I|.`,
      });
    }
    if (this.sim.objects.some((o) => o.kind === 'gun')) {
      out.push({
        id: 'beam',
        label: 'Beam (GPU, 32-bit)',
        value: `${this.view.swarm.count.toLocaleString('en')} slots${this.view.beamLagging ? ' · slower than the clock' : ''}`,
        detail: this.view.beamLagging
          ? `At this speed more than ${GPU_STEPS_CAP} steps per frame are needed; the beam advances ${GPU_STEPS_CAP} per frame, so it runs slower than the clock. Single particles are unaffected.`
          : 'Each beam particle is pushed by the same Boris step on the GPU in 32-bit floats; cross-checked against the 64-bit CPU pusher in the test suite.',
      });
    }
    return out;
  }

  probe(clientX: number, clientY: number): ProbeReading | null {
    if (this.drag) return null;
    const ray = this.rayAt(clientX, clientY);
    const hit = this.view.pick(ray, this.camera);
    const o = hit ? this.sim.find(hit.id) : undefined;
    let p: Vec3;
    let title: string;
    if (o) {
      p = [hit!.point.x, hit!.point.y, hit!.point.z];
      title = kindName(o.kind);
    } else {
      const pt = this.view.planePoint(ray, this.settings.sliceHeight);
      const L = this.sim.region.halfSize;
      if (!pt || Math.abs(pt.x) > L || Math.abs(pt.z) > L) return null;
      p = [pt.x, this.settings.sliceHeight, pt.z];
      title = 'Field at the slice plane';
    }
    const { E, B, phi } = this.sim.fieldAt(p);
    const rows: ProbeReading['rows'] = [
      { label: 'position', value: `(${fmt(p[0], 3)}, ${fmt(p[1], 3)}, ${fmt(p[2], 3)}) cm` },
      { label: '|E|', value: fmtSI(toSI.efield(norm(E)), 'V/m') },
      { label: '|B|', value: fmtSI(toSI.bfield(norm(B)), 'T') },
      { label: 'φ', value: fmtSI(toSI.potential(phi), 'V') },
    ];
    if (o?.kind === 'charge') rows.unshift({ label: 'q', value: `${fmt(o.q, 3)} nC` });
    if (o?.kind === 'wire') rows.unshift({ label: 'I', value: fmtSI(toSI.current(o.current), 'A') });
    if (o?.kind === 'particle') {
      const sp = this.sim.sims.get(o.id);
      if (sp) rows.unshift({ label: 'now β', value: fmt(sp.speed(this.sim.src, this.sim.k), 4) });
    }
    if (!o && this.settings.slice !== 'none') {
      const v = this.view.slice.sample(p[0], p[2]);
      const lg = this.view.slice.legend;
      if (v !== null && lg) {
        const conv = { potential: toSI.potential, div: (x: number) => toSI.efield(x) / toSI.length(1), curl: (x: number) => toSI.bfield(x) / toSI.length(1), grad: toSI.efield, none: (x: number) => x }[this.settings.slice];
        rows.push({ label: lg.title.replace(' (slice)', ''), value: fmtSI(conv(v), lg.unit) });
      }
    }
    return { title, rows };
  }

  // ------------------------------------------------------------------ presets
  presets(): PresetSpec[] {
    return PRESET_ORDER.map((id) => ({ id, title: PRESET_TEXT[id]?.title ?? id, description: PRESET_TEXT[id]?.description ?? '' }));
  }

  loadPreset(id: string): void {
    const make = PRESETS[id];
    if (!make) return;
    this.endChallenge();
    const s = make();
    this.setObjects(s.objects, s.view);
  }

  startFresh(): void {
    this.loadPreset(OPENING);
    this.orbit.reset();
  }

  // ------------------------------------------------------------------ challenges
  challenges(): ChallengeSpec[] {
    return CHALLENGE_ORDER.map((id) => {
      const t = CHALLENGE_TEXT[id]!;
      const extra = id === 'null' ? ` Every charge must stay at least ${NULL_CLEARANCE} cm (plus its radius) away from the target.` : '';
      return { id, title: t.title, goal: t.goal + extra, hint: t.hint };
    });
  }

  challengeStatus(): ChallengeStatus {
    return { active: this.sim.challenge, passed: this.sim.passed, progress: this.sim.progress };
  }

  startChallenge(id: string | null): void {
    if (!id) {
      this.endChallenge();
      this.bump();
      return;
    }
    const s = this.sim.startChallenge(id);
    if (!s) return;
    this.afterLoad(s.view);
    this.palIds = s.palette;
    this.bump();
  }

  private endChallenge(): void {
    this.sim.endChallenge();
    this.palIds = null;
    if (!this.sim.find(this.selected)) this.selected = null;
    // the markers must leave the view too (they carry no field, so touch() is not needed)
    this.objectsDirty = true;
  }

  private onPassed(id: string): void {
    try {
      localStorage.setItem(PASSED_KEY, JSON.stringify([...this.sim.passed]));
    } catch {
      /* storage unavailable */
    }
    this.ctx.toast(`Challenge passed: ${CHALLENGE_TEXT[id]?.title ?? id}`);
    this.bump();
  }

  /** Judge static challenges, not while the player is still dragging. */
  private judgeField(): void {
    if (!this.drag) this.sim.judge();
  }

  // ------------------------------------------------------------------ persistence
  serialize(): unknown {
    const s = this.sim.serialize();
    return { v: 1, objects: s.objects, view: this.settings, constants: s.constants, challenge: s.challenge, palette: this.palIds };
  }

  async capture(): Promise<unknown> {
    if (this.view.sync(this.sim)) this.afterSimChange();
    const setup = structuredClone(this.serialize()) as object;
    const camera = poseOf(this.camera, this.orbit);
    const run = this.sim.running();
    const beam = await this.view.captureBeam(); // its copy is queued already: it belongs to the same step
    return { ...setup, camera, run: { ...run, beam } };
  }

  deserialize(state: unknown): void {
    const s = state as { v?: number; objects?: VObject[]; view?: Partial<ViewSettings>; palette?: string[] | null; camera?: unknown; run?: { beam?: unknown } | null };
    if (!s || s.v !== 1 || !Array.isArray(s.objects)) throw new Error('not a Vectors scene');
    this.sim.deserialize(state);
    this.palIds = this.sim.challenge ? (s.palette ?? null) : null;
    this.afterLoad(s.view ?? {});
    applyPose(this.camera, this.orbit, s.camera);
    if (s.run === undefined) return;
    this.view.sync(this.sim); // an empty beam with the scene's guns, to put the saved one into
    const beam = s.run?.beam ?? null;
    if (this.sim.resume(s.run) && (beam === null || this.view.restoreBeam(beam))) return;
    this.sim.reset();
    this.ctx.toast(RUN_UNREADABLE);
  }

  onKey(e: KeyboardEvent): boolean {
    const o = this.sim.find(this.selected);
    if (!o || o.locked) return false;
    // X flips the sign of the selected charge or current (Cmd/Ctrl+X is cut, not ours)
    if ((e.key === 'x' || e.key === 'X') && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (e.repeat) return true;
      if (o.kind === 'charge') o.q = -o.q;
      else if (o.kind === 'wire') o.current = -o.current;
      else return false;
      this.touch();
      this.ctx.commit('Flip sign');
      return true;
    }
    return false;
  }
}

// ------------------------------------------------------------------ helpers

const v3 = (p: Vec3): THREE.Vector3 => new THREE.Vector3(p[0], p[1], p[2]);
const clampSpeed = (v: number): number => Math.max(1e-4, Math.min(0.95, v));

/** The app's quality setting as detail for the Vectors visuals. */
export function detailFor(q: QualityState): VectorsDetail {
  return { simScale: q.simScale, isoResolution: q.simScale >= 2 ? 96 : q.simScale >= 1 ? 72 : 52 };
}

function kindName(k: VKind): string {
  return {
    charge: 'charge',
    wire: 'wire',
    uniformE: 'uniform E field',
    uniformB: 'uniform B field',
    particle: 'test particle',
    gun: 'particle gun',
    surface: 'Gauss surface',
    loop: 'Ampère loop',
    gate: 'gate',
    target: 'target',
  }[k];
}
