import * as THREE from 'three/webgpu';
import { fmt } from '../../physics/core/format';
import { norm, normalize, scale, sub, type Vec3 } from '../../physics/core/vec3';
import { applyPose, poseOf } from '../../render/cameraPose';
import type {
  ChallengeSpec, ChallengeStatus, Diagnostic, FormulaSpec, GuideStep, InfoContent, LegendSpec, PaletteItem, ParamGroup, PresetSpec, ProbeReading, TimeInfo, ToolSpec,
} from '../mode';
import { RUN_UNREADABLE } from '../mode';
import { SceneBase, texNum, type ModeScene, type SceneHost } from '../sceneBase';
import { localRay } from '../../render/regionRoot';
import { BODY_COLOR, CLOCK_COLOR, LIGHT_COLOR } from './colors';
import { GLYPHS } from './glyphs';
import { MASSES_CHALLENGE_HINT, MASSES_GUIDE, MASSES_INFO, MASSES_PRESET_TEXT, MASSES_TERMS } from './massesContent';
import { MassesSky } from './massesSky';
import { ARROW, MassesView, RATES_MAX } from './massesView';
import {
  FIELD, GM_ONE, KMS, MASSES_CHALLENGES, MASSES_CHALLENGE_ORDER, MASSES_DT, MASSES_ORDER, MASSES_SETTINGS, MASSES_STEPS_PER_SECOND, MAX_RADIUS, MAX_SPEED_KMS, MAX_SUNS, MIN_C_KMS, MIN_RADIUS,
  REAL_C_KMS, WEAK, type BodySpec, type MassesSetting,
} from './sim/massesModel';
import { MASSES_REGION, MassesSim, type Star } from './sim/massesSim';
import type { ActionResult } from './sim/flightSim';

const OPENING = 'ring';
const DEG = Math.PI / 180;
/** The picture a little to the left: the controls cover the right. */
const VIEW = { eye: [6.5, 7.5, 11] as Vec3, target: [1.2, 0, 0] as Vec3 };
const PLACING: Record<'star' | 'planet' | 'ship', Omit<BodySpec, 'x' | 'v'>> = {
  star: { suns: 1, radius: 0.3, kelvin: 5800 },
  planet: { suns: 3e-6, radius: 0.09, kelvin: 0 },
  ship: { suns: 0, radius: MIN_RADIUS, kelvin: 0 },
};
type Tool = 'look' | keyof typeof PLACING;
type Kind = keyof typeof PLACING;
const NAME: Record<Kind, string> = { star: 'Star', planet: 'Planet', ship: 'Ship' };
const kindOf = (b: { suns: number; kelvin: number }): Kind => (b.kelvin > 0 ? 'star' : b.suns > 0 ? 'planet' : 'ship');

interface Display {
  paths: boolean;
  rays: boolean;
  clocks: boolean;
  plane: boolean;
  rates: boolean;
  grid: boolean;
  bending: boolean;
}
const NORMAL: Display = { paths: true, rays: false, clocks: false, plane: true, rates: false, grid: false, bending: true };

/** The ring counts once the view has stood still for this long. */
const HOLD_MS = 700;
/** What is only rounding is shown as 0. */
const tidy = (x: number): number => (Math.abs(x) < 1e-12 ? 0 : x);

/** Many masses on screen: they move, bend the light of each other and of the sky, and slow down clocks. */
export class MassesScene extends SceneBase implements ModeScene {
  readonly sim: MassesSim;
  private readonly sky = new MassesSky();
  private readonly view: MassesView;
  private display: Display = { ...NORMAL };
  private current: Tool = 'look';
  private selected: number | null = null;
  private hot: number | null = null;
  private ghost: BodySpec | null = null;
  /** The plane a press works in: a point of it and its normal. */
  private work: { at: Vec3; normal: Vec3 } = { at: [0, 0, 0], normal: [0, 1, 0] };
  private moving: { id: number; v: Vec3; moved: boolean } | null = null;
  private dirty = true;
  /** The view as last drawn, and when it last moved. */
  private seen = '';
  private moved = 0;
  /** The preset or challenge this scene began with; it gives the first view. */
  private from = `preset:${OPENING}`;

  constructor(host: SceneHost) {
    super(host, VIEW.eye, VIEW.target);
    this.orbit.minDistance = 1.5;
    this.orbit.maxDistance = 60;
    this.sim = new MassesSim(MASSES_REGION, { passed: (id) => host.onPassed(id, MASSES_CHALLENGES[id]?.title ?? id) });
    for (const id of MASSES_CHALLENGE_ORDER) if (host.passed.has(id)) this.sim.passed.add(id);
    this.view = new MassesView(this.ctx.overlay, this.sim.region);
    this.scene.add(this.sky.mesh, this.view.root);
    this.track();
    this.loadPreset(OPENING);
  }

  dispose(): void {
    this.disposeBase();
    this.sky.dispose();
    this.view.dispose();
  }

  private bump(): void {
    this.dirty = true;
    this.host.bump();
  }

  private answer(r: ActionResult): boolean {
    if (!r.ok) this.ctx.toast(r.reason);
    return r.ok;
  }

  // ------------------------------------------------------------------ time
  time(): TimeInfo {
    return {
      dt: MASSES_DT, stepsPerSecond: MASSES_STEPS_PER_SECOND, reversible: false,
      reverseNote: 'bodies that have merged cannot be taken apart again. Press R to start again.',
      formatTime: (t) => `${t.toFixed(2)} years`,
    };
  }

  simTime(): number {
    return this.sim.time();
  }

  step(): void {
    const { merged, revision } = this.sim;
    this.sim.step();
    if (this.sim.revision === revision) return;
    // one has gone: into another one, or too far away
    this.ctx.toast(this.sim.merged > merged ? 'Two have become one' : 'One has left for good. R brings it back');
    if (!this.picked()) this.selected = null;
    this.bump();
  }

  reset(): void {
    this.sim.reset();
    this.dirty = true;
  }

  render(alpha: number): void {
    void alpha; // 240 steps a second: nothing moves by a pixel between two of them
    this.orbit.update();
    this.camera.updateMatrixWorld();
    const { position: p } = this.camera;
    const { center, worldPerUnit } = this.sim.region;
    this.sim.eye = [(p.x - center[0]) / worldPerUnit, (p.y - center[1]) / worldPerUnit, (p.z - center[2]) / worldPerUnit];
    const seen = [...this.camera.matrixWorld.elements].map((x) => x.toFixed(4)).join();
    const now = performance.now();
    if (seen !== this.seen) [this.seen, this.moved] = [seen, now];
    this.sim.still = now - this.moved > HOLD_MS;
    this.sim.judge();
    this.sky.sync(this.sim, this.display, this.camera);
    this.view.sync(this.sim, { ...this.display, selected: this.selected, hot: this.hot, ghost: this.ghost });
    this.view.updateLabels(this.camera);
    this.ctx.post.render(this.scene, this.camera);
    this.dirty = false;
  }

  resize(width: number, height: number): void {
    this.resizeCamera(width, height);
    this.view.resize(width, height);
  }

  settled(): boolean {
    return !this.dirty;
  }

  // ------------------------------------------------------------------ pointer
  private screen(e: PointerEvent): [number, number] {
    const r = this.ctx.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  /** The plane y = 0, or, seen almost from its edge, an upright one through the same point, facing the eye. */
  private planeThrough(at: Vec3): { at: Vec3; normal: Vec3 } {
    const f = this.camera.getWorldDirection(new THREE.Vector3());
    return Math.abs(f.y) > 0.2 ? { at, normal: [0, 1, 0] } : { at, normal: normalize([-f.x, 0, -f.z]) };
  }

  private pointIn(ray: THREE.Ray): Vec3 | null {
    const { at, normal } = this.work;
    const n = new THREE.Vector3(...normal);
    const p = localRay(this.view.root, ray).intersectPlane(new THREE.Plane(n, -n.dot(new THREE.Vector3(...at))), new THREE.Vector3());
    return p && p.length() <= 2 * FIELD ? [p.x, p.y, p.z] : null;
  }

  private cursor(): void {
    this.ctx.canvas.style.cursor = this.current === 'look' ? '' : 'crosshair';
  }

  /** Last place of the pointer on the canvas. */
  private pointer: [number, number] = [0, 0];
  private track(): void {
    const f = (e: PointerEvent): void => void (this.pointer = this.screen(e));
    window.addEventListener('pointermove', f, { capture: true });
    this.disposers.push(() => window.removeEventListener('pointermove', f, { capture: true }));
  }

  protected override onHover(ray: THREE.Ray | null): void {
    if (this.current !== 'look') return;
    const hit = ray ? this.view.pick(this.sim, this.camera, ...this.pointer) : null;
    if ((hit?.id ?? null) !== this.hot) {
      this.hot = hit?.id ?? null;
      this.dirty = true;
    }
    this.ctx.canvas.style.cursor = hit ? 'grab' : '';
  }

  protected onDown(ray: THREE.Ray, e: PointerEvent): boolean {
    if (this.current === 'look') {
      const hit = this.view.pick(this.sim, this.camera, ...this.screen(e));
      if (!hit) return false;
      this.select(hit.id);
      this.work = this.planeThrough([...hit.mass.x]);
      this.moving = { id: hit.id, v: [...hit.mass.v], moved: false };
      this.ctx.canvas.style.cursor = 'grabbing';
      return true;
    }
    this.work = this.planeThrough([0, 0, 0]);
    const p = this.pointIn(ray);
    if (!p) return false;
    this.ghost = { ...PLACING[this.current], x: p, v: this.first(p) };
    this.dirty = true;
    return true;
  }

  /** Speed of something that is put there without a drag: stars rest, the others start on a circle. */
  private first(x: Vec3): Vec3 {
    return (this.current !== 'star' && this.sim.circleAt(x, null, this.work.normal)) || [0, 0, 0];
  }

  protected onDrag(ray: THREE.Ray): void {
    const p = this.pointIn(ray);
    if (!p) return;
    this.dirty = true;
    if (this.moving) {
      this.moving.moved = true;
      this.sim.change(this.moving.id, { x: p, v: this.moving.v });
    } else if (this.ghost) {
      const d = sub(p, this.ghost.x);
      const l = norm(d);
      this.ghost = { ...this.ghost, v: l < 0.25 ? this.first(this.ghost.x) : scale(d, Math.min(MAX_SPEED_KMS, l / ARROW) / KMS / l) };
    }
  }

  protected onRelease(): void {
    if (this.moving) {
      const { moved } = this.moving;
      this.moving = null;
      this.cursor();
      if (moved) {
        this.bump();
        this.ctx.commit('Move');
      }
      return;
    }
    const g = this.ghost;
    this.ghost = null;
    this.dirty = true;
    if (!g) return;
    const r = this.sim.add(g);
    if (!this.answer(r)) return;
    this.selected = r.ok ? (r.id ?? null) : null;
    this.bump();
    const kind = kindOf(g);
    this.ctx.commit(`Add a ${kind}`);
    this.ctx.did(kind === 'star' ? 'drop' : 'launch');
  }

  private select(id: number | null): void {
    if (this.selected === id) return;
    this.selected = id;
    this.bump();
  }

  private picked(): Star | null {
    return this.sim.body(this.selected);
  }

  // ------------------------------------------------------------------ tools and keys
  tools(): ToolSpec[] {
    return [
      { id: 'look', label: 'Look', glyph: GLYPHS.look, hint: 'Turn the view; pick and move bodies' },
      { id: 'star', label: 'Star (S)', glyph: GLYPHS.star, hint: 'Press on the plane. Drag for a speed' },
      { id: 'planet', label: 'Planet (P)', glyph: GLYPHS.planet, hint: 'Press: starts on a circle. Drag for a speed of its own' },
      { id: 'ship', label: 'Ship with a clock (C)', glyph: GLYPHS.clock, hint: 'Like a planet, but it attracts nothing' },
      { id: 'rays', label: 'Light rays (L)', glyph: GLYPHS.ray, hint: 'Parallel light from the left', action: true },
    ];
  }

  tool(): string {
    return this.current;
  }

  setTool(id: string): void {
    if (id === 'rays') {
      this.display.rays = !this.display.rays;
      this.ctx.did('view');
      this.bump();
    } else if (id === 'look' || id in PLACING) {
      this.current = id as Tool;
      this.cursor();
      this.bump();
    }
  }

  onKey(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const id = { s: 'star', p: 'planet', c: 'ship', l: 'rays' }[e.key.toLowerCase()];
    if (!id) return false;
    if (!e.repeat) this.setTool(this.current === id ? 'look' : id);
    return true;
  }

  palette(): PaletteItem[] {
    return [];
  }

  place(): void {}

  edit(command: 'delete' | 'duplicate' | 'deselect'): void {
    const b = this.picked();
    if (command === 'deselect') {
      if (this.current !== 'look') this.setTool('look');
      else this.select(null);
    } else if (b && command === 'delete') {
      this.sim.remove(b.id);
      this.selected = null;
      this.bump();
      this.ctx.commit('Remove');
    } else if (b) {
      const { x, v, radius } = b.mass;
      const r = this.sim.add({ ...b.spec, x: [x[0] + 4 * radius, x[1], x[2] + 4 * radius], v: [...v] });
      if (!this.answer(r)) return;
      this.selected = r.ok ? (r.id ?? null) : null;
      this.bump();
      this.ctx.commit('Duplicate');
    }
  }

  // ------------------------------------------------------------------ controls
  controls(): ParamGroup[] {
    const { sim } = this;
    const toggle = (id: keyof Display, label: string, hint: string): { id: string; label: string; hint: string; get(): boolean; set(v: boolean): void } => ({
      id, label, hint, get: () => this.display[id], set: (v) => { this.display[id] = v; if (id === 'rays') this.ctx.did('view'); this.bump(); },
    });
    return [
      this.bodyControls(),
      {
        id: 'picture', title: 'Picture', params: [],
        toggles: [
          toggle('rays', 'Light rays', 'Parallel light from the left, in the plane'),
          toggle('grid', 'Grid on the sky', 'Lines 10° apart, far away. Shows how the light of the sky is bent'),
          toggle('rates', 'Clock rates in the plane', 'How slowly a clock runs that is held there'),
          toggle('clocks', 'Clocks of ships and planets', 'Their own time and how fast it runs'),
          toggle('paths', 'Paths', 'The way everything came'),
          toggle('plane', 'Plane', 'Lines 1 AU apart'),
          toggle('bending', 'Bending of light', 'Off: the picture without gravity acting on light'),
        ],
      },
      {
        id: 'rules', title: 'When two touch', params: [],
        toggles: [{ id: 'merge', label: 'They become one', get: () => sim.merge, set: (v) => { sim.setMerge(v); this.bump(); }, hint: 'Off: they pass through each other' }],
      },
      {
        id: 'constants', title: 'Speed of light', whatIf: true,
        note: 'The stars pull each other as before. Light and clocks change.',
        params: [{ id: 'c', label: 'Speed of light', symbol: 'c', unit: 'km/s', min: MIN_C_KMS, max: REAL_C_KMS, scale: 'log', digits: 3, ourValue: REAL_C_KMS, get: () => sim.c, set: (v) => { sim.setC(v); this.dirty = true; } }],
      },
    ];
  }

  private bodyControls(): ParamGroup {
    const { sim } = this;
    const b = this.picked();
    if (!b) {
      return {
        id: 'body', title: 'Bodies', params: [],
        note: sim.bodies.length > 0 ? 'Click one to change it, drag it to move it.' : 'Pick a star on the left and press on the plane.',
        ...(sim.bodies.length > 0 ? { actions: [{ id: 'clear', label: 'Remove all', run: () => { sim.clear(); this.selected = null; this.bump(); this.ctx.commit('Remove all'); } }] } : {}),
      };
    }
    const { id } = b;
    const kind = kindOf(b.spec);
    const now = (): Star => sim.body(id) ?? b;
    const change = (s: Partial<BodySpec>): void => {
      sim.change(id, s);
      this.dirty = true;
    };
    /** Speed and direction in the plane; a part across it stays. */
    const go = (kms: number, angle: number): void => {
      const { x, v } = now().mass;
      const u = kms / KMS;
      change({ x: [...x], v: [u * Math.cos(angle), v[1], -u * Math.sin(angle)] });
    };
    const speed = (): number => Math.hypot(now().mass.v[0], now().mass.v[2]) * KMS;
    const angle = (): number => (speed() > 0 ? Math.atan2(-now().mass.v[2], now().mass.v[0]) : 0);
    return {
      id: 'body', title: `${NAME[kind]} ${id}`,
      note: 'Drag it to move it. A new speed starts from where it is.',
      params: [
        ...(kind === 'star' ? [{ id: 'suns', label: 'Mass', symbol: 'M', unit: 'suns', min: 0, max: MAX_SUNS, step: 0.05, digits: 3, get: () => now().mass.m / GM_ONE, set: (v: number) => change({ suns: v }) }] : []),
        ...(kind === 'star' ? [{ id: 'kelvin', label: 'Temperature', symbol: 'T', unit: 'K', min: 2500, max: 20000, scale: 'log' as const, digits: 3, get: () => now().kelvin, set: (v: number) => change({ kelvin: v }) }] : []),
        { id: 'radius', label: 'Radius', symbol: 'R', unit: 'AU', min: MIN_RADIUS, max: MAX_RADIUS, scale: 'log', digits: 3, get: () => now().mass.radius, set: (v) => change({ radius: v }) },
        { id: 'speed', label: 'Speed', symbol: 'v', unit: 'km/s', min: 0, max: MAX_SPEED_KMS, step: 0.5, digits: 3, get: speed, set: (v) => go(v, angle()) },
        { id: 'angle', label: 'Direction', symbol: '\\alpha', unit: '°', min: -180, max: 180, step: 1, digits: 3, get: () => angle() / DEG, set: (v) => go(speed(), v * DEG) },
      ],
      actions: [
        {
          id: 'circle', label: 'Circular orbit',
          run: () => {
            const { x } = now().mass;
            const v = sim.circleAt(x, id);
            if (!v) return this.ctx.toast('There is nothing to circle around');
            change({ x: [...x], v });
            this.bump();
            this.ctx.commit('Circular orbit');
          },
        },
        { id: 'remove', label: 'Remove', run: () => this.edit('delete') },
      ],
    };
  }

  // ------------------------------------------------------------------ formulas and info
  formulas(): FormulaSpec[] {
    const { sim } = this;
    const terms = MASSES_TERMS;
    const c = (): string => String.raw`\htmlData{param=c}{${texNum(sim.c)}\,\tfrac{\text{km}}{\text{s}}}`;
    return [
      {
        id: 'ring', title: 'Radius of the Einstein ring', terms,
        tex: () => {
          const l = sim.lens();
          const f = String.raw`\htmlData{term=angle}{\theta_\text{E}} = \sqrt{\frac{4\,G\,\htmlData{term=mass}{M}}{\htmlData{term=light}{c}^2}\cdot\frac{\htmlData{term=source}{D_\text{S}}-\htmlData{term=lens}{D_\text{L}}}{D_\text{L}\,D_\text{S}}}`;
          return l ? String.raw`${f} \approx {${texNum(l.ring / DEG)}}^\circ` : f;
        },
      },
      {
        id: 'bend', title: 'Light that passes 1 AU beside one sun', terms,
        tex: () => String.raw`\alpha = \frac{4\,G\,M}{c^2\,b} \approx {${texNum(((4 * GM_ONE) / sim.speedOfLight() ** 2) / DEG)}}^\circ \quad\text{for } c = ${c()}`,
      },
      {
        id: 'rate', title: 'A clock near the masses', terms,
        tex: () => String.raw`\frac{\mathrm d\tau}{\mathrm dt} \approx \sqrt{1+\frac{2\,\Phi}{c^2}-\frac{v^2}{c^2}}`,
      },
    ];
  }

  highlight(): void {}

  info(): InfoContent {
    return MASSES_INFO;
  }

  guide(): GuideStep[] {
    return MASSES_GUIDE;
  }

  legends(): LegendSpec[] {
    const out: LegendSpec[] = [{
      id: 'things', title: 'Stars: colour of their temperature', kind: 'swatches',
      swatches: [
        { color: '#ffb46b', label: '3500 K' }, { color: '#fff1e6', label: '6000 K' }, { color: '#b9ccff', label: '12 000 K' },
        ...(this.display.paths ? [{ color: BODY_COLOR, label: 'path of a planet' }, { color: CLOCK_COLOR, label: 'path of a ship' }] : []),
        ...(this.display.rays ? [{ color: LIGHT_COLOR, label: 'light' }] : []),
      ],
    }];
    if (this.display.rates) out.push({ id: 'rates', title: 'A clock held in the plane runs slower by', kind: 'sequential', min: 0, max: 100 * RATES_MAX, unit: '%' });
    return out;
  }

  diagnostics(): Diagnostic[] {
    const { sim } = this;
    const e = sim.energyCheck();
    const p = sim.momentumCheck();
    const weak = sim.weakness();
    const l = sim.lens();
    const percent = (x: number): string => `${(100 * x).toFixed(sim.c > 5000 ? 7 : 2)} %`;
    const out: Diagnostic[] = [];
    if (l) {
      out.push({
        id: 'ring', label: 'Best lens: ring', value: `${fmt(l.ring / DEG)}°`,
        detail: `Star ${l.front.id} in front of ${l.back.id}, which is ${fmt(l.beside / DEG)}° beside the line. The closer that is to 0, the more the light closes to a ring. The star in front covers ${fmt(l.disc / DEG)}°.`,
      });
    }
    const b = this.picked();
    if (b) out.push({ id: 'clock', label: `Clock on ${NAME[kindOf(b.spec)].toLowerCase()} ${b.id}`, value: percent(sim.rateOf(sim.bodies.indexOf(b))), detail: `Against a clock far away. It shows ${b.tau.toFixed(4)} years since it was put there. Its own pull is not counted.` });
    out.push(
      { id: 'weak', label: 'Strength of gravity', value: fmt(weak, 2), drift: weak, limit: WEAK, driftKind: 'absolute', detail: `The largest |Φ|/c² or v²/c² here. What this scene leaves out is about the square of it: ${fmt(100 * weak * weak, 1)} %. Above ${WEAK} the picture is no longer a good one.` },
      { id: 'energy', label: 'Energy', value: `${fmt(tidy(e.value * KMS ** 2))} suns·km²/s²`, drift: e.drift, limit: e.limit, driftKind: 'relative', detail: 'Kinetic and potential energy since the last change, against the size of both. The limit follows from the method: fourth order in the angle that the closest pair turns in one step, and more while two bodies overlap.' },
      { id: 'momentum', label: 'Momentum, angular mom.', value: fmt(tidy(p.drift), 1), drift: p.drift, limit: p.limit, driftKind: 'relative', detail: 'The larger of the two changes. The method keeps both exactly, so only rounding is left.' },
    );
    if (sim.merged > 0) out.push({ id: 'merged', label: 'Merged', value: String(sim.merged) });
    return out;
  }

  probe(clientX: number, clientY: number): ProbeReading | null {
    if (this.dragging || this.hot !== null) return null;
    this.work = this.planeThrough([0, 0, 0]);
    if (this.work.normal[1] !== 1 || !(this.display.plane || this.display.rates)) return null;
    const p = this.pointIn(this.rayAt(clientX, clientY));
    if (!p || norm(p) > FIELD) return null;
    const depth = this.sim.depth(p);
    const v = this.sim.circleAt(p);
    return {
      title: 'Here',
      rows: [
        { label: 'clock held here', value: `${(100 * Math.sqrt(Math.max(0, 1 + 2 * depth))).toFixed(2)} %` },
        { label: 'Φ/c²', value: fmt(depth) },
        ...(v ? [{ label: 'circular orbit', value: `${fmt(norm(v) * KMS)} km/s` }] : []),
      ],
    };
  }

  // ------------------------------------------------------------------ presets and challenges
  presets(): PresetSpec[] {
    return MASSES_ORDER.map((id) => ({ id, title: MASSES_SETTINGS[id]!.title, description: MASSES_PRESET_TEXT[id] ?? '' }));
  }

  loadPreset(id: string): void {
    if (this.sim.loadPreset(id)) this.begin(`preset:${id}`);
  }

  private begin(from: string): void {
    const { view, rays, clocks } = settingOf(from)!;
    this.from = from;
    this.display = { ...NORMAL, rays: !!rays, clocks: !!clocks, plane: !view, paths: !view };
    this.selected = null;
    this.hot = null;
    this.ghost = null;
    this.current = 'look';
    const { eye, target } = view ?? VIEW;
    this.setCamera(eye, target);
    this.orbit.saveState();
    this.cursor();
    this.bump();
  }

  startFresh(): void {
    this.loadPreset(OPENING);
  }

  challenges(): ChallengeSpec[] {
    return MASSES_CHALLENGE_ORDER.map((id) => ({ id, title: MASSES_CHALLENGES[id]!.title, goal: MASSES_CHALLENGES[id]!.goal, hint: MASSES_CHALLENGE_HINT[id] ?? '' }));
  }

  challengeStatus(): ChallengeStatus {
    return { active: this.sim.challenge, passed: this.sim.passed, progress: this.sim.status().text };
  }

  startChallenge(id: string | null): void {
    if (!this.sim.startChallenge(id)) return;
    if (id) this.begin(`challenge:${id}`);
    else this.bump();
  }

  // ------------------------------------------------------------------ persistence
  serialize(): unknown {
    return { ...this.sim.serialize(), view: { ...this.display, from: this.from } };
  }

  capture(): Promise<unknown> {
    return Promise.resolve({ ...(this.serialize() as object), camera: poseOf(this.camera, this.orbit), run: this.sim.running() });
  }

  deserialize(state: unknown): void {
    const r = this.sim.deserialize(state);
    if (!r.ok) throw new Error(r.reason);
    const s = state as { view?: Record<string, unknown> | null; camera?: unknown; run?: unknown };
    const v = s.view ?? {};
    this.display = Object.fromEntries(Object.entries(NORMAL).map(([k, d]) => [k, typeof v[k] === 'boolean' ? v[k] : d])) as unknown as Display;
    const from = typeof v.from === 'string' && settingOf(v.from) ? v.from : this.from;
    if (from !== this.from) {
      // a link has no camera: it opens with the view of the preset it began with
      const { eye, target } = settingOf(from)!.view ?? VIEW;
      this.setCamera(eye, target);
      this.orbit.saveState();
      this.from = from;
    }
    applyPose(this.camera, this.orbit, s.camera);
    if (s.run !== undefined && !this.sim.resume(s.run)) {
      this.sim.reset();
      this.ctx.toast(RUN_UNREADABLE);
    }
    this.selected = this.selected === null ? null : (this.sim.renumbered.get(this.selected) ?? null);
    if (!this.picked()) this.selected = null;
    this.bump();
  }
}

/** The preset or challenge behind 'preset:…' or 'challenge:…'; null if there is none. */
function settingOf(from: string): MassesSetting | null {
  const [kind, id] = from.split(':') as [string, string | undefined];
  const all = kind === 'preset' ? MASSES_SETTINGS : kind === 'challenge' ? MASSES_CHALLENGES : {};
  return id !== undefined && Object.hasOwn(all, id) ? all[id]! : null;
}
