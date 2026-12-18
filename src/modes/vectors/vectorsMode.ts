import * as THREE from 'three';
import { signal } from '../../ui/signals';
import { fmt, fmtSI } from '../../ui/dom';
import type {
  ChallengeSpec, ChallengeStatus, Diagnostic, FormulaSpec, InfoContent, LegendSpec, Mode, ModeContext,
  PaletteItem, ParamGroup, ParamSpec, PresetSpec, ProbeReading, SceneInfo, TimeInfo, ChoiceSpec,
} from '../mode';
import type { Vec3 } from '../../physics/core/vec3';
import { normalize, norm, sub, dot } from '../../physics/core/vec3';
import { OUR_UNIVERSE, mu0, type Constants, type FieldSources } from '../../physics/vectors/types';
import { UNITS, PARTICLES, toSI, fromSI, type ParticleKind } from '../../physics/vectors/units';
import { electricField, electricPotential, magneticField } from '../../physics/vectors/fields';
import { isInsideSurface } from '../../physics/vectors/gauss';
import { planeBasis } from '../../physics/vectors/ampere';
import { GpuSwarm } from '../../gpu/gpuSwarm';
import { FlowTracers } from '../../gpu/flowTracers';
import { colormapTexture } from '../../render/colormapTexture';
import { LINE_CMAP_FROM, VectorsView, signColor, type Pick } from './vectorsView';
import { SimParticle } from './sim/particlesSim';
import { SliceOverlayView } from './sliceOverlay';
import type { FieldRequest, FieldResponse } from './sim/fieldCompute';
import {
  BOUNDS, DEFAULT_VIEW, MAX_CHARGES, MAX_GUNS, MAX_WIRES, fieldSources, newId,
  type VObject, type ViewSettings, type VKind, type SurfaceObj, type LoopObj, type ParticleObj, type GunObj,
} from './sim/model';
import { PRESETS, PRESET_ORDER, CHALLENGES, CHALLENGE_ORDER, TRAP_RADIUS, TRAP_TIME_NS, CYCLOTRON_TARGET_NS, viewWith } from './sim/presets';
import { VECTORS_INFO, TERM_NOTES, CHALLENGE_TEXT, PRESET_TEXT } from './content';

/** Fixed step: 0.25 · (1 cm / c) ≈ 8.34 ps. */
const DT = 0.25;
/** 3000 steps per real second at 1× ≈ 25 ns of simulated time per second. */
const STEPS_PER_SECOND = 3000;
/** GPU beam substeps per frame are capped; past it the beam runs slower than the clock (reported). */
const GPU_STEPS_CAP = 480;
const NULL_CLEARANCE = 0.5;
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
  private slice!: SliceOverlayView;
  private swarm!: GpuSwarm;
  private tracers!: FlowTracers;
  private worker!: Worker;
  private trapSphere!: THREE.LineSegments;

  private objects: VObject[] = [];
  private settings: ViewSettings = { ...DEFAULT_VIEW };
  private k: Constants = { ...OUR_UNIVERSE };
  private src: FieldSources = fieldSources([]);
  /** `src` and the constants as JSON, to tell edits that change a field from edits that do not. */
  private fieldKey = '';
  private selected: string | null = null;

  private sims = new Map<string, SimParticle>();
  private simKeys = new Map<string, string>();
  private stopAt = new Map<string, number>();
  private stepIndex = 0;
  private gpuPending = 0;
  private gpuLagging = false;
  private gunKey = '';

  private seq = 0;
  private inFlight = false;
  private fieldDirty = true;
  private resp: FieldResponse | null = null;
  /**
   * Revision of the objects and constants, bumped by touch(). The worker answers one request at a
   * time, so `resp` may belong to an older scene (respRev < sceneRev) while the player drags.
   */
  private sceneRev = 0;
  private requestRev = -1;
  private respRev = -1;
  private sliceDirty = true;
  private lastSliceAt = 0;
  private objectsDirty = true;
  private lastRender = performance.now();
  private frameNo = 0;

  private challenge: string | null = null;
  private passed = new Set<string>();
  private progress = '';
  private palIds: string[] | null = null;
  /** Flight time (natural units) at which the trap challenge's electron left the sphere. */
  private trapEscapedAt: number | null = null;
  /** Cyclotron challenge: turns of the velocity about B, timed lap by lap. */
  private cyc = newLapTimer();

  private drag: DragState | null = null;
  private disposers: (() => void)[] = [];
  /** Upper end of the beam's β colour map (see syncGuns). */
  private betaMax = 1;

  // ------------------------------------------------------------------ lifecycle
  init(ctx: ModeContext, sceneId: string): void {
    void sceneId;
    this.ctx = ctx;
    this.view = new VectorsView(ctx);
    this.slice = new SliceOverlayView(192);
    this.view.addToScene(this.slice.mesh);
    const q = ctx.quality.peek();
    const lut = ctx.resources.track(colormapTexture('sequential'));
    // Both GPU systems are sized for simScale = 1; setQuality scales the side by √simScale.
    this.swarm = new GpuSwarm(ctx.renderer, { side: SWARM_SIDE, colormap: lut });
    this.tracers = new FlowTracers(ctx.renderer, { side: TRACER_SIDE });
    this.swarm.setQuality(q.simScale);
    this.tracers.setQuality(q.simScale);
    this.view.addToScene(this.swarm.points);
    this.view.addToScene(this.tracers.points);
    this.trapSphere = new THREE.LineSegments(
      new THREE.WireframeGeometry(new THREE.SphereGeometry(TRAP_RADIUS, 24, 12)),
      new THREE.LineBasicMaterial({ color: 0x7fe0c0, transparent: true, opacity: 0.18, depthWrite: false }),
    );
    this.trapSphere.visible = false;
    this.view.addToScene(this.trapSphere);
    this.disposers.push(
      ctx.quality.subscribe(() => {
        this.swarm.setQuality(ctx.quality.peek().simScale);
        this.tracers.setQuality(ctx.quality.peek().simScale);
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
      for (const id of saved) if (CHALLENGES[id]) this.passed.add(id);
    } catch {
      /* no saved progress */
    }
    this.bindPointer();
    this.loadPreset('dipole');
  }

  dispose(): void {
    for (const d of this.disposers) d();
    this.disposers = [];
    this.worker.terminate();
    this.swarm.dispose();
    this.tracers.dispose();
    this.slice.dispose();
    this.trapSphere.geometry.dispose();
    (this.trapSphere.material as THREE.Material).dispose();
    this.view.dispose();
    this.sims.clear();
  }

  currentScene(): string {
    return 'sandbox';
  }

  setScene(sceneId: string): void {
    void sceneId;
  }

  // ------------------------------------------------------------------ scene state
  private find(id: string | null): VObject | undefined {
    return id ? this.objects.find((o) => o.id === id) : undefined;
  }

  private bump(): void {
    this.version.value = this.version.peek() + 1;
  }

  /** Call after any change to the scene objects or constants. */
  private touch(): void {
    this.src = fieldSources(this.objects);
    this.sceneRev++;
    this.fieldDirty = true;
    this.sliceDirty = true;
    this.objectsDirty = true;
    this.swarm.setFields(this.src, this.k);
    this.tracers.setFields(this.src, this.k);
    const relaunched = this.syncSims();
    this.syncGuns();
    const fieldKey = JSON.stringify([this.src, this.k]);
    const fieldsChanged = fieldKey !== this.fieldKey;
    this.fieldKey = fieldKey;
    // Energy is conserved only while the fields stay fixed, so a change of the fields starts a new
    // energy baseline. Edits that carry no field (Gauss surface, loop, gun, a uniform field's gizmo)
    // keep it: resetting it there would hide a drift warning.
    if (fieldsChanged) {
      for (const sp of this.sims.values()) {
        sp.w0 = NaN;
        sp.maxDrift = 0;
      }
    }
    // the orbit measurement restarts with new fields or a relaunched particle
    if (fieldsChanged || relaunched) this.cyc = newLapTimer();
  }

  private particleKey(o: ParticleObj): string {
    return JSON.stringify([o.pos, o.dir, o.speed, o.species, this.k]);
  }

  /** Launch sims for new or edited particles, drop deleted ones; true if anything changed. */
  private syncSims(): boolean {
    let changed = false;
    const live = new Set<string>();
    for (const o of this.objects) {
      if (o.kind !== 'particle') continue;
      live.add(o.id);
      const key = this.particleKey(o);
      if (this.simKeys.get(o.id) !== key) {
        const sp = new SimParticle(o, this.src, this.k, DT, this.stepIndex);
        this.sims.set(o.id, sp);
        this.simKeys.set(o.id, key);
        this.stopAt.delete(o.id);
        if (this.challenge === 'trap') this.trapEscapedAt = null;
        changed = true;
      }
    }
    for (const id of [...this.sims.keys()]) {
      if (!live.has(id)) {
        this.sims.delete(id);
        this.simKeys.delete(id);
        this.stopAt.delete(id);
        changed = true;
      }
    }
    return changed;
  }

  private syncGuns(): void {
    const guns = this.objects.filter((o): o is GunObj => o.kind === 'gun').slice(0, MAX_GUNS);
    const key = JSON.stringify([guns, this.k]);
    if (key === this.gunKey) return;
    this.gunKey = key;
    this.swarm.setGuns(
      guns.map((g) => ({ pos: g.pos, dir: normalize([...g.dir] as Vec3), speed: g.speed, q: PARTICLES[g.species].q, m: PARTICLES[g.species].m, spread: g.spread })),
    );
    // Colour range of the beam speed β: twice the fastest launch speed (fields can accelerate the
    // beam), capped at 1. The legend shows the same range.
    this.betaMax = Math.min(1, 2 * Math.max(0.005, ...guns.map((g) => g.speed)));
    this.swarm.setBetaRange(0, this.betaMax);
  }

  private setObjects(objects: VObject[], view: Partial<ViewSettings>): void {
    this.objects = objects;
    this.settings = viewWith(view);
    this.selected = null;
    this.sims.clear();
    this.simKeys.clear();
    this.stopAt.clear();
    this.stepIndex = 0;
    this.gunKey = '';
    this.swarm.reset();
    this.touch();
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
    return this.stepIndex * DT;
  }

  step(dt: number): void {
    const dir: 1 | -1 = dt >= 0 ? 1 : -1;
    if (dir < 0 && this.stepIndex <= 0) return;
    const next = this.stepIndex + dir;
    for (const [id, sp] of this.sims) {
      const stop = this.stopAt.get(id);
      if (dir > 0) {
        if (stop !== undefined) continue;
        sp.step(this.src, this.k, 1);
        const p = sp.s.pos;
        if (Math.abs(p[0]) > BOUNDS || Math.abs(p[1]) > BOUNDS || Math.abs(p[2]) > BOUNDS) this.stopAt.set(id, next);
      } else {
        if (stop !== undefined) {
          if (stop !== this.stepIndex) continue;
          this.stopAt.delete(id);
        }
        sp.step(this.src, this.k, -1);
      }
    }
    if (dir > 0) this.gpuPending++;
    this.stepIndex = next;
    if (dir > 0) this.judgeStep();
  }

  reset(): void {
    this.sims.clear();
    this.simKeys.clear();
    this.stopAt.clear();
    this.stepIndex = 0;
    this.swarm.reset();
    this.trapEscapedAt = null;
    this.syncSims();
    this.cyc = newLapTimer();
  }

  // ------------------------------------------------------------------ render
  render(alpha: number): void {
    void alpha;
    const now = performance.now();
    const realDt = Math.min(0.1, (now - this.lastRender) / 1000);
    this.lastRender = now;
    this.frameNo++;
    if (this.gpuPending > 0) {
      const n = Math.min(this.gpuPending, GPU_STEPS_CAP);
      this.gpuLagging = this.gpuPending > GPU_STEPS_CAP;
      this.swarm.step(n, DT);
      this.gpuPending = 0;
    }
    this.swarm.points.visible = this.objects.some((o) => o.kind === 'gun');
    this.tracers.points.visible = this.settings.tracers !== 'off';
    if (this.settings.tracers !== 'off') {
      this.tracers.setField(this.settings.tracers);
      this.tracers.update(realDt);
    }
    if (this.objectsDirty) {
      this.objectsDirty = false;
      this.view.syncObjects(this.objects, this.selected, this.src, this.k);
      this.view.colorIntegrals(this.objects, this.src, this.k);
      this.view.updateArrows(this.src, this.k, this.settings);
      this.view.emphasize(this.view.emphasis);
    }
    if (this.fieldDirty && !this.inFlight) this.requestField();
    if (this.sliceDirty && now - this.lastSliceAt > 120) {
      this.sliceDirty = false;
      this.lastSliceAt = now;
      this.slice.update(this.settings.slice, this.settings.sliceHeight, this.src, this.k);
    }
    if (this.frameNo % 6 === 0) {
      for (const sp of this.sims.values()) {
        if (Number.isNaN(sp.w0)) sp.rebaseline(this.src, this.k);
        else sp.checkEnergy(this.src, this.k);
      }
    }
    this.view.updateParticles([...this.sims.values()], this.src, this.k, this.settings, this.stepIndex === 0, this.objects, this.selected);
    this.trapSphere.visible = this.challenge === 'trap';
    this.view.render();
  }

  private requestField(): void {
    this.fieldDirty = false;
    this.inFlight = true;
    this.requestRev = this.sceneRev;
    const q = this.ctx.quality.peek();
    const req: FieldRequest = {
      seq: ++this.seq,
      src: this.src,
      k: { ...this.k },
      bounds: BOUNDS,
      eLines: this.settings.eLines,
      bLines: this.settings.bLines,
      lineMode: this.settings.lineMode,
      lineDensity: this.settings.lineDensity,
      equipotentials: this.settings.equipotentials,
      isoResolution: q.simScale >= 2 ? 96 : q.simScale >= 1 ? 72 : 52,
      surfaces: this.objects.filter((o): o is SurfaceObj => o.kind === 'surface').map((s) => ({ id: s.id, s: { center: s.center, radius: s.radius, axes: s.axes, bumps: s.bumps } })),
      loops: this.objects.filter((o): o is LoopObj => o.kind === 'loop').map((l) => ({ id: l.id, l: { center: l.center, normal: l.normal, radius: l.radius, stretch: l.stretch, bumps: l.bumps } })),
    };
    this.worker.postMessage(req);
  }

  private onField(r: FieldResponse): void {
    this.inFlight = false;
    if (r.seq !== this.seq) return;
    this.resp = r;
    this.respRev = this.requestRev;
    this.view.setFieldGeometry(r, this.settings);
    this.view.updateArrows(this.src, this.k, this.settings);
    this.judgeField();
  }

  resize(width: number, height: number): void {
    this.view.resize(width, height);
  }

  settled(): boolean {
    return !this.inFlight && !this.fieldDirty && !this.sliceDirty && !this.objectsDirty && this.gpuPending === 0;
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

  private editable(o: VObject | undefined): o is VObject {
    return !!o && !o.locked;
  }

  private onDown(e: PointerEvent): void {
    if (e.button !== 0 || this.ctx.uiBusy()) return;
    const hit = this.view.pick(e.clientX, e.clientY, e.altKey);
    if (!hit) {
      this.pendingDeselect = { x: e.clientX, y: e.clientY };
      return;
    }
    const o = this.find(hit.id);
    if (!o) return;
    if (this.selected !== o.id) {
      this.selected = o.id;
      this.objectsDirty = true;
      this.bump();
    }
    if (!this.editable(o)) return;
    // own this drag: keep OrbitControls out of it
    this.view.controls.enabled = false;
    e.stopPropagation();
    this.drag = this.startDrag(o, hit, e);
  }

  private pendingDeselect: { x: number; y: number } | null = null;

  private startDrag(o: VObject, hit: Pick, e: PointerEvent): DragState {
    const camDir = new THREE.Vector3();
    this.view.camera.getWorldDirection(camDir);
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
    const p = this.view.ray(e.clientX, e.clientY).intersectPlane(base.plane, new THREE.Vector3());
    if (p) base.offset.copy(anchor).sub(p);
    return base;
  }

  private onMove(e: PointerEvent): void {
    const d = this.drag;
    if (!d) {
      if (e.buttons === 0 && e.target === this.ctx.canvas) {
        const hit = this.view.pick(e.clientX, e.clientY);
        const o = hit ? this.find(hit.id) : undefined;
        this.ctx.canvas.style.cursor = o ? (o.locked ? 'not-allowed' : hit!.part === 'handle' ? 'crosshair' : 'grab') : '';
      }
      return;
    }
    if (e.pointerId !== d.pointerId) return;
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 3) return;
    d.moved = true;
    this.ctx.canvas.style.cursor = 'grabbing';
    const o = this.find(d.id);
    if (!o) return;
    const p = this.view.ray(e.clientX, e.clientY).intersectPlane(d.plane, new THREE.Vector3());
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
        o.speed = clampSpeed(((len - 0.6) / 2.4) ** 2);
      }
    } else {
      p.add(d.offset);
      const np: Vec3 = [clampB(p.x), clampB(p.y), clampB(p.z)];
      setAnchor(o, np);
    }
    this.touch();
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
    this.view.controls.enabled = true;
    this.ctx.canvas.style.cursor = '';
    if (d.moved) {
      const o = this.find(d.id);
      const label = d.part === 'deform' ? 'Deform' : d.part === 'handle' ? 'Turn' : 'Move';
      this.ctx.commit(`${label} ${o ? kindName(o.kind) : ''}`);
      this.judgeField();
    }
  }

  // ------------------------------------------------------------------ palette & editing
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
    const p = this.view.planePoint(clientX, clientY, 0) ?? new THREE.Vector3();
    const pos: Vec3 = [clampB(p.x), 0, clampB(p.z)];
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
        const existing = this.objects.find((x) => x.kind === itemId);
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
    this.objects.push(o);
    this.selected = o.id;
    this.touch();
    this.bump();
    this.ctx.commit(`Add ${kindName(o.kind)}`);
  }

  /**
   * True (and a toast) if no more objects of this kind fit: the GPU field holds at most MAX_CHARGES
   * charges and MAX_WIRES wires, the beam MAX_GUNS guns. Every way of adding an object checks this.
   */
  private full(kind: VKind): boolean {
    const cap = kind === 'charge' ? MAX_CHARGES : kind === 'wire' ? MAX_WIRES : kind === 'gun' ? MAX_GUNS : Infinity;
    if (this.objects.filter((o) => o.kind === kind).length < cap) return false;
    this.ctx.toast(`At most ${cap} ${kind}s`);
    return true;
  }

  edit(command: 'delete' | 'duplicate' | 'deselect'): void {
    const o = this.find(this.selected);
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
      this.objects = this.objects.filter((x) => x !== o);
      this.selected = null;
      this.touch();
      this.bump();
      this.ctx.commit(`Delete ${kindName(o.kind)}`);
    } else {
      if (o.kind === 'uniformE' || o.kind === 'uniformB') return this.ctx.toast('There is one uniform field of each kind; change its strength instead');
      if (this.palIds && !this.palIds.some((p) => p.startsWith(o.kind))) return;
      if (this.full(o.kind)) return;
      const c = structuredClone(o);
      c.id = newId(c.kind);
      const a = anchorOf(c);
      setAnchor(c, [clampB(a[0] + 1), a[1], clampB(a[2] + 1)]);
      this.objects.push(c);
      this.selected = c.id;
      this.touch();
      this.bump();
      this.ctx.commit(`Duplicate ${kindName(o.kind)}`);
    }
  }

  // ------------------------------------------------------------------ controls
  controls(): ParamGroup[] {
    const groups: ParamGroup[] = [];
    const sel = this.find(this.selected);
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
        this.p({ id: 'eps0', label: 'Vacuum permittivity', symbol: '\\varepsilon_0', unit: 'F/m', min: UNITS.eps0_SI * 0.1, max: UNITS.eps0_SI * 10, scale: 'log', digits: 4, ourValue: UNITS.eps0_SI, get: () => this.k.eps0 * UNITS.eps0_SI, set: (v) => (this.k.eps0 = v / UNITS.eps0_SI) }),
        this.p({ id: 'c', label: 'Speed of light', symbol: 'c', unit: 'm/s', min: UNITS.c_m_per_s * 0.05, max: UNITS.c_m_per_s * 20, scale: 'log', digits: 4, ourValue: UNITS.c_m_per_s, get: () => this.k.c * UNITS.c_m_per_s, set: (v) => (this.k.c = v / UNITS.c_m_per_s) }),
      ],
    };
  }

  // ------------------------------------------------------------------ formulas
  formulas(): FormulaSpec[] {
    const sel = this.find(this.selected);
    const eps = `\\varepsilon_0 = \\htmlData{param=eps0}{${texNum(this.k.eps0 * UNITS.eps0_SI, 4)}}\\,\\mathrm{F/m}`;
    const mu = `\\mu_0 = \\tfrac{1}{\\varepsilon_0 c^2} = ${texNum(mu0(this.k) * UNITS.mu0_SI, 4)}\\,\\mathrm{H/m}`;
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
    if (this.objects.some((o) => o.kind === 'surface')) {
      out.push({
        id: 'gauss',
        title: 'Gauss’s law (live)',
        tex: () => {
          const live = flux
            ? `\\\\[4pt]\\small ${texNum(toSI.efield(flux.flux) * toSI.length(1) ** 2, 5)}\\,\\mathrm{V{\\cdot}m} \\;\\text{vs}\\; ${texNum((toSI.efield(flux.enclosed / this.k.eps0)) * toSI.length(1) ** 2, 5)}\\,\\mathrm{V{\\cdot}m}`
            : '';
          return `\\htmlData{term=flux}{\\oint_S \\vec E\\cdot\\mathrm d\\vec A} = \\frac{\\htmlData{term=q-enc}{Q_\\mathrm{enc}}}{\\varepsilon_0}${live}`;
        },
        terms: TERM_NOTES,
      });
    }
    const circ = this.resp?.circulation[0];
    if (this.objects.some((o) => o.kind === 'loop')) {
      out.push({
        id: 'ampere',
        title: 'Ampère’s law (live)',
        tex: () => {
          const live = circ
            ? `\\\\[4pt]\\small ${texNum(toSI.bfield(circ.circulation) * toSI.length(1), 5)}\\,\\mathrm{T{\\cdot}m} \\;\\text{vs}\\; ${texNum(toSI.bfield(mu0(this.k) * circ.enclosed) * toSI.length(1), 5)}\\,\\mathrm{T{\\cdot}m}`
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
    const hasE = this.src.charges.length > 0 || norm(this.src.uniformE) > 0;
    const hasB = this.src.wires.length > 0 || norm(this.src.uniformB) > 0;
    const r2 = (x: number): number => Number(x.toPrecision(2));
    if (s.eLines && hasE) out.push({ id: 'e', title: '|E| on solid lines', kind: 'sequential', from: LINE_CMAP_FROM, scale: 'log', unit: 'V/m', min: r2(toSI.efield(this.view.eRange.lo)), max: r2(toSI.efield(this.view.eRange.hi)) });
    if (s.bLines && hasB) out.push({ id: 'b', title: '|B| on dashed lines', kind: 'sequential', from: LINE_CMAP_FROM, scale: 'log', unit: 'T', min: r2(toSI.bfield(this.view.bRange.lo)), max: r2(toSI.bfield(this.view.bRange.hi)) });
    const sw: { color: string; label: string }[] = [];
    if (this.objects.some((o) => o.kind === 'charge' || o.kind === 'particle' || o.kind === 'gun')) {
      sw.push({ color: hex(signColor(1)), label: 'positive' }, { color: hex(signColor(-1)), label: 'negative' });
    }
    if (s.forces && this.sims.size) sw.push({ color: '#ffc773', label: 'force q·E' }, { color: '#73e5ff', label: 'force q·v×B' });
    if (s.tracers !== 'off') sw.push({ color: '#c9d6e3', label: `tracers: direction of ${s.tracers} only` });
    if (sw.length) out.push({ id: 'sw', title: 'Colours', kind: 'swatches', swatches: sw });
    if (this.objects.some((o) => o.kind === 'gun')) out.push({ id: 'beam', title: 'Beam speed', kind: 'sequential', unit: 'c', min: 0, max: r2(this.betaMax) });
    // levels ±0.25 … ±4 times the reference potential, coloured on a signed log scale (isoColorT)
    if (s.equipotentials && this.resp?.isoScale) out.push({ id: 'iso', title: 'Equipotentials φ', kind: 'diverging', scale: 'asinh', unit: 'V', min: r2(toSI.potential(-4 * this.resp.isoScale)), max: r2(toSI.potential(4 * this.resp.isoScale)) });
    if (this.objects.some((o) => o.kind === 'surface')) out.push({ id: 'flux', title: 'E·n̂ on the surface: inward · outward', kind: 'diverging' });
    if (this.objects.some((o) => o.kind === 'loop')) out.push({ id: 'circ', title: 'B·t̂ along the loop: against · along', kind: 'diverging' });
    const sl = this.slice.legend;
    // The slice heat map covers the whole work plane, so its legend goes first (the legend panel scrolls).
    if (sl && s.slice !== 'none') out.unshift({ id: 'slice', title: `${sl.title}, h = ${fmt(this.slice.h, 2)} cm`, kind: sl.kind, scale: sl.scale, unit: sl.unit, min: r2(sl.min), max: r2(sl.max) });
    return out;
  }

  diagnostics(): Diagnostic[] {
    const out: Diagnostic[] = [];
    let i = 0;
    for (const [id, sp] of this.sims) {
      if (i >= 6) break;
      i++;
      const o = this.find(id) as ParticleObj | undefined;
      const label = `${SPECIES.find((s) => s.value === o?.species)?.label ?? '?'} ${i} energy`;
      const ke = toSI.energyEV(sp.kinetic(this.src, this.k));
      const stopped = this.stopAt.has(id);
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
      const total = this.src.charges.reduce((a, c) => a + Math.abs(c.q), 0) / this.k.eps0 || 1;
      const exp = f.enclosed / this.k.eps0;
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
      const total = (this.src.wires.reduce((a, w) => a + Math.abs(w.current), 0) || 1) * mu0(this.k);
      out.push({
        id: `a-${c.id}`,
        label: 'Ampère: ∮B·ds − μ₀I',
        value: `∮ = ${fmtSI(toSI.bfield(c.circulation) * toSI.length(1), 'T·m', 5)}`,
        drift: Math.abs(c.circulation - mu0(this.k) * c.enclosed) / total,
        limit: 1e-6,
        driftKind: 'relative',
        detail: `Numerical circulation (adaptive quadrature, error estimate ${fmt(c.error / total, 2)} relative) minus μ₀ times the enclosed current${c.cut ? ' (a wire cross-section is cut by the loop)' : ''}. Relative to μ₀·Σ|I|.`,
      });
    }
    if (this.objects.some((o) => o.kind === 'gun')) {
      out.push({
        id: 'beam',
        label: 'Beam (GPU, 32-bit)',
        value: `${this.swarm.count.toLocaleString('en')} slots${this.gpuLagging ? ' · slower than the clock' : ''}`,
        detail: this.gpuLagging
          ? `At this speed more than ${GPU_STEPS_CAP} steps per frame are needed; the beam advances ${GPU_STEPS_CAP} per frame, so it runs slower than the clock. Single particles are unaffected.`
          : 'Each beam particle is pushed by the same Boris step on the GPU in 32-bit floats; cross-checked against the 64-bit CPU pusher in the test suite.',
      });
    }
    return out;
  }

  probe(clientX: number, clientY: number): ProbeReading | null {
    if (this.drag) return null;
    const hit = this.view.pick(clientX, clientY);
    const o = hit ? this.find(hit.id) : undefined;
    let p: Vec3;
    let title: string;
    if (o) {
      p = [hit!.point.x, hit!.point.y, hit!.point.z];
      title = kindName(o.kind);
    } else {
      const pt = this.view.planePoint(clientX, clientY, this.settings.sliceHeight);
      if (!pt || Math.abs(pt.x) > BOUNDS || Math.abs(pt.z) > BOUNDS) return null;
      p = [pt.x, pt.y, pt.z];
      title = 'Field at the slice plane';
    }
    const E = electricField(this.src, this.k, p);
    const B = magneticField(this.src, this.k, p);
    const rows: ProbeReading['rows'] = [
      { label: 'position', value: `(${fmt(p[0], 3)}, ${fmt(p[1], 3)}, ${fmt(p[2], 3)}) cm` },
      { label: '|E|', value: fmtSI(toSI.efield(norm(E)), 'V/m') },
      { label: '|B|', value: fmtSI(toSI.bfield(norm(B)), 'T') },
      { label: 'φ', value: fmtSI(toSI.potential(electricPotential(this.src, this.k, p)), 'V') },
    ];
    if (o?.kind === 'charge') rows.unshift({ label: 'q', value: `${fmt(o.q, 3)} nC` });
    if (o?.kind === 'wire') rows.unshift({ label: 'I', value: fmtSI(toSI.current(o.current), 'A') });
    if (o?.kind === 'particle') {
      const sp = this.sims.get(o.id);
      if (sp) rows.unshift({ label: 'now β', value: fmt(sp.speed(this.src, this.k), 4) });
    }
    if (!o && this.settings.slice !== 'none') {
      const v = this.slice.sample(p[0], p[2]);
      const lg = this.slice.legend;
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

  // ------------------------------------------------------------------ challenges
  challenges(): ChallengeSpec[] {
    return CHALLENGE_ORDER.map((id) => {
      const t = CHALLENGE_TEXT[id]!;
      const extra = id === 'null' ? ` Every charge must stay at least ${NULL_CLEARANCE} cm (plus its radius) away from the target.` : '';
      return { id, title: t.title, goal: t.goal + extra, hint: t.hint };
    });
  }

  challengeStatus(): ChallengeStatus {
    return { active: this.challenge, passed: this.passed, progress: this.progress };
  }

  startChallenge(id: string | null): void {
    if (!id) {
      this.endChallenge();
      this.bump();
      return;
    }
    const make = CHALLENGES[id];
    if (!make) return;
    const s = make();
    this.setObjects(s.objects, s.view);
    this.challenge = id;
    this.palIds = s.palette;
    this.progress = 'Running…';
    this.trapEscapedAt = null;
    this.bump();
  }

  private endChallenge(): void {
    this.challenge = null;
    this.palIds = null;
    this.progress = '';
    this.objects = this.objects.filter((o) => o.kind !== 'gate' && o.kind !== 'target');
    for (const o of this.objects) delete o.locked;
    if (!this.find(this.selected)) this.selected = null;
    // the markers must leave the view too (they carry no field, so touch() is not needed)
    this.objectsDirty = true;
  }

  private pass(id: string): void {
    if (this.passed.has(id)) return;
    this.passed.add(id);
    try {
      localStorage.setItem(PASSED_KEY, JSON.stringify([...this.passed]));
    } catch {
      /* storage unavailable */
    }
    this.ctx.toast(`Challenge passed: ${CHALLENGE_TEXT[id]?.title ?? id}`);
    this.bump();
  }

  /** Per-step judging (particle challenges). */
  private judgeStep(): void {
    const c = this.challenge;
    if (!c) return;
    const sp = this.sims.values().next().value as SimParticle | undefined;
    if (!sp) return;
    const t = this.stepIndex * DT;
    if (c === 'gate') {
      const g = this.objects.find((o) => o.kind === 'gate');
      if (!g || g.kind !== 'gate') return;
      const a = sub(sp.prev, g.center);
      const b = sub(sp.s.pos, g.center);
      const da = dot(a, g.normal);
      const db = dot(b, g.normal);
      if (da < 0 && db >= 0) {
        const f = da / (da - db);
        const hitP: Vec3 = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
        const r = norm(hitP);
        if (r <= g.radius) {
          this.progress = `Through the gate at t = ${fmt(ns(t), 3)} ns.`;
          this.pass('gate');
        } else this.progress = `Crossed the gate plane ${fmt(r - g.radius, 2)} cm outside the ring.`;
      } else if (this.stopAt.has(sp.obj.id) && !this.passed.has('gate')) {
        this.progress = 'The electron left the box. Change the field and press R to relaunch.';
      }
    } else if (c === 'trap') {
      // timed from the electron's launch: changing the constants relaunches it mid-run
      const flight = sp.flightTime();
      const r = norm(sp.s.pos);
      if (this.trapEscapedAt === null && r > TRAP_RADIUS) this.trapEscapedAt = flight;
      if (this.trapEscapedAt !== null) {
        this.progress = `Escaped after ${fmt(ns(this.trapEscapedAt), 3)} ns. Change the fields and press R to relaunch.`;
      } else {
        this.progress = `Inside for ${fmt(ns(flight), 3)} ns of ${TRAP_TIME_NS} ns.`;
        if (ns(flight) >= TRAP_TIME_NS) this.pass('trap');
      }
    } else if (c === 'cyclotron') {
      const Bu = this.src.uniformB;
      const bmag = norm(Bu);
      if (bmag === 0) {
        this.progress = 'There is no uniform B field.';
        return;
      }
      const bh: Vec3 = [Bu[0] / bmag, Bu[1] / bmag, Bu[2] / bmag];
      const [e1, e2] = planeBasis(bh);
      const ang = Math.atan2(dot(sp.s.u, e2), dot(sp.s.u, e1));
      if (Number.isNaN(this.cyc.lastAngle)) {
        this.cyc.t0 = t; // the first sample starts the lap
      } else {
        this.cyc.angle += wrapAngle(ang - this.cyc.lastAngle);
        if (Math.abs(this.cyc.angle) >= 2 * Math.PI) {
          // interpolate the crossing of exactly one turn within the last step
          const over = Math.abs(this.cyc.angle) - 2 * Math.PI;
          const lastInc = Math.abs(wrapAngle(ang - this.cyc.lastAngle)) || 1;
          const tCross = t - DT * (over / lastInc);
          this.cyc.period = tCross - this.cyc.t0;
          this.cyc.t0 = tCross;
          this.cyc.angle = Math.sign(this.cyc.angle) * over;
          this.cyc.laps++;
        }
      }
      this.cyc.lastAngle = ang;
      if (Number.isNaN(this.cyc.period)) this.progress = 'Measuring the first lap…';
      else {
        const T = ns(this.cyc.period);
        const err = (T - CYCLOTRON_TARGET_NS) / CYCLOTRON_TARGET_NS;
        this.progress = `Measured period ${fmt(T, 4)} ns (${err >= 0 ? '+' : '−'}${fmt(Math.abs(err) * 100, 2)} %).`;
        if (Math.abs(err) <= 0.02 && this.cyc.laps >= 1) this.pass('cyclotron');
      }
    }
  }

  /** Judging from fields and integrals (static challenges). */
  private judgeField(): void {
    const c = this.challenge;
    if (!c || this.drag) return;
    if (c === 'null') {
      const tgt = this.objects.find((o) => o.kind === 'target');
      const fixed = this.objects.find((o) => o.kind === 'charge' && o.locked);
      if (!tgt || tgt.kind !== 'target' || !fixed || fixed.kind !== 'charge') return;
      const ref = norm(electricField({ charges: [{ pos: fixed.pos, q: fixed.q, radius: fixed.radius }], wires: [], uniformE: [0, 0, 0], uniformB: [0, 0, 0] }, this.k, tgt.pos));
      const now = norm(electricField(this.src, this.k, tgt.pos));
      const tooClose = this.src.charges.some((q) => norm(sub(q.pos, tgt.pos)) < q.radius + NULL_CLEARANCE);
      const ratio = now / ref;
      this.progress = `|E| at the target: ${fmt(ratio * 100, 3)} % of the fixed charge alone${tooClose ? ' — a charge is too close to the target' : ''}.`;
      if (ratio < 0.01 && !tooClose && this.objects.some((o) => o.kind === 'charge' && !o.locked)) this.pass('null');
      return;
    }
    // The integrals below come from the worker; judge them only against the scene they were computed
    // for. A newer request is on its way and calls judgeField again when it arrives.
    if (this.respRev !== this.sceneRev) return;
    if (c === 'zero-flux') {
      const surf = this.objects.find((o): o is SurfaceObj => o.kind === 'surface');
      const f = this.resp?.flux.find((x) => x.id === surf?.id);
      if (!surf || !f) return;
      const inside = this.src.charges.filter((q) => isInsideSurface(surf, q.pos)).length;
      const total = this.src.charges.reduce((a, q) => a + Math.abs(q.q), 0) / this.k.eps0;
      const rel = Math.abs(f.flux) / (total || 1);
      this.progress = `Flux ${fmt(rel * 100, 3)} % of Σ|q|/ε₀ with ${inside} charge${inside === 1 ? '' : 's'} inside${f.cut ? ' (a charge is cut by the surface)' : ''}.`;
      if (rel <= 1e-3 && inside >= 2 && !f.cut) this.pass('zero-flux');
    } else if (c === 'ampere') {
      const loop = this.objects.find((o): o is LoopObj => o.kind === 'loop');
      const r = this.resp?.circulation.find((x) => x.id === loop?.id);
      if (!loop || !r) return;
      const threading = this.src.wires.filter((w) => wireThreadsLoop(loop, w.point, w.dir)).length;
      const total = this.src.wires.reduce((a, w) => a + Math.abs(w.current), 0) * mu0(this.k);
      const rel = Math.abs(r.circulation) / (total || 1);
      this.progress = `Circulation ${fmt(rel * 100, 3)} % of μ₀·Σ|I| with ${threading} wire${threading === 1 ? '' : 's'} through the loop${r.cut ? ' (a wire touches the loop)' : ''}.`;
      if (rel <= 1e-3 && threading >= 2 && !r.cut) this.pass('ampere');
    }
  }

  // ------------------------------------------------------------------ persistence
  serialize(): unknown {
    return { v: 1, objects: this.objects, view: this.settings, constants: this.k, challenge: this.challenge, palette: this.palIds };
  }

  deserialize(state: unknown): void {
    const s = state as { v?: number; objects?: VObject[]; view?: Partial<ViewSettings>; constants?: Constants; challenge?: string | null; palette?: string[] | null };
    if (!s || s.v !== 1 || !Array.isArray(s.objects)) throw new Error('not a Vectors scene');
    const objects = structuredClone(s.objects).filter(validObject);
    this.k = { eps0: positive(s.constants?.eps0, 1), c: positive(s.constants?.c, 1) };
    this.challenge = s.challenge && CHALLENGES[s.challenge] ? s.challenge : null;
    this.palIds = this.challenge ? (s.palette ?? null) : null;
    this.progress = this.challenge ? 'Running…' : '';
    this.setObjects(objects, s.view ?? {});
  }

  onKey(e: KeyboardEvent): boolean {
    const o = this.find(this.selected);
    if (!o || o.locked) return false;
    // X flips the sign of the selected charge or current (Cmd/Ctrl+X is cut, not ours)
    if ((e.key === 'x' || e.key === 'X') && !e.metaKey && !e.ctrlKey && !e.altKey) {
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
/** GPU beam slots at simScale = 1 (side² = 16 384) and flow tracers (side² = 5184). */
const SWARM_SIDE = 128;
const TRACER_SIDE = 72;

const v3 = (p: Vec3): THREE.Vector3 => new THREE.Vector3(p[0], p[1], p[2]);
const clampB = (x: number): number => Math.max(-BOUNDS + 0.2, Math.min(BOUNDS - 0.2, x));
const clampSpeed = (v: number): number => Math.max(1e-4, Math.min(0.95, v));

/**
 * Lap timer of the cyclotron challenge. `angle` accumulates the turn of the velocity since `t0`, the
 * time of the first sample (or of the last completed lap); `period` is the last lap's duration.
 */
function newLapTimer(): { angle: number; lastAngle: number; t0: number; period: number; laps: number } {
  return { angle: 0, lastAngle: NaN, t0: NaN, period: NaN, laps: 0 };
}

function wrapAngle(a: number): number {
  return a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
}

function anchorOf(o: VObject): Vec3 {
  switch (o.kind) {
    case 'wire':
      return o.point;
    case 'surface':
    case 'loop':
    case 'gate':
      return o.center;
    default:
      return o.pos;
  }
}

function setAnchor(o: VObject, p: Vec3): void {
  switch (o.kind) {
    case 'wire':
      o.point = p;
      break;
    case 'surface':
    case 'loop':
    case 'gate':
      o.center = p;
      break;
    default:
      o.pos = p;
  }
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

/** Does the infinite wire cross the loop's plane strictly inside the loop curve? */
function wireThreadsLoop(l: LoopObj, point: Vec3, dir: Vec3): boolean {
  const n = normalize([...l.normal] as Vec3);
  const dn = dot(dir, n);
  if (Math.abs(dn) < 1e-9) return false;
  const t = dot(sub(l.center, point), n) / dn;
  const x: Vec3 = [point[0] + dir[0] * t, point[1] + dir[1] * t, point[2] + dir[2] * t];
  const [e1, e2] = planeBasis(n);
  const rel = sub(x, l.center);
  const a = dot(rel, e1) / l.stretch[0];
  const b = dot(rel, e2) / l.stretch[1];
  const ang = Math.atan2(b, a);
  let r = 1;
  for (const bp of l.bumps) {
    const d = wrapAngle(ang - bp.angle);
    r += bp.amplitude * Math.exp(-(d * d) / (2 * bp.width * bp.width));
  }
  return Math.hypot(a, b) < l.radius * r;
}

function positive(x: unknown, fallback: number): number {
  return typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : fallback;
}

function validObject(o: VObject): boolean {
  const kinds: VKind[] = ['charge', 'wire', 'uniformE', 'uniformB', 'particle', 'gun', 'surface', 'loop', 'gate', 'target'];
  return !!o && typeof o === 'object' && kinds.includes(o.kind) && typeof o.id === 'string';
}

