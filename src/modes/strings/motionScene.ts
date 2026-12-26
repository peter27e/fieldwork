import * as THREE from 'three/webgpu';
import { fmt, fmtSI } from '../../physics/core/format';
import { norm, type Vec3 } from '../../physics/core/vec3';
import { lengthOf, nextAt, periodOf } from '../../physics/strings/strand';
import { applyPose, poseOf } from '../../render/cameraPose';
import { onFacingPlane } from '../../render/dragging';
import { localRay } from '../../render/regionRoot';
import type {
  ChallengeSpec, ChallengeStatus, Diagnostic, FormulaSpec, GuideStep, InfoContent, LegendSpec, PaletteItem, ParamGroup, ParamSpec, PresetSpec, ProbeReading, TimeInfo, ToolSpec,
} from '../mode';
import { RUN_UNREADABLE } from '../mode';
import { SceneBase, texNum, type ModeScene, type SceneHost } from '../sceneBase';
import { BallPanel } from './ballPanel';
import { CUSP_COLOR, LEFT_COLOR, PUSH_COLOR, RIGHT_COLOR, SPEED_FROM, VEIL_COLOR } from './colors';
import { GLYPHS } from './glyphs';
import { MOTION_CHALLENGE_TEXT, MOTION_GUIDE, MOTION_INFO, MOTION_PRESET_TEXT, MOTION_TERMS } from './motionContent';
import { MotionView, type MotionDisplay } from './motionView';
import type { ActionResult } from './sim/common';
import { DT } from './sim/film';
import { C, MOTION_CHALLENGE_ORDER, MOTION_PRESET_ORDER, SLIDERS, type Curve } from './sim/motionModel';
import { MOTION_REGION, MotionSim } from './sim/motionSim';

const OPENING = 'circles';
/** 2 m of light per second. */
const STEPS_PER_SECOND = 2 / DT;
/** The pointer is on the string within so many CSS pixels. */
const REACH = 14;
/** When the centre of the strings jumps by less than this (m), the camera follows softly. */
const SOFT = 2;
/** Pulled by less than this (m), a press on the string is a click. */
const LEAST_PULL = 0.12;
const NS = 1e9 / C;
/** Length of the veil, in units of L/c; half of it is a period of a closed string. */
const REACHES: [number, number] = [0.02, 0.5];

type Which = 'left' | 'right';

/** Strings that move freely, on screen: adapts `MotionSim` to pointer and shared interface. */
export class MotionScene extends SceneBase implements ModeScene {
  readonly sim: MotionSim;
  private readonly view: MotionView;
  private readonly panel: BallPanel;
  private display: MotionDisplay = { trail: true, reach: 0.15, tall: 0.4, up: false, arrow: true, ball: null, hover: null, aim: null, stroke: null };
  private showBall = true;
  private follow = true;
  private active: Which = 'left';
  private width = 1.2;
  /** A press on the string: the spot and where it was, in local units. */
  private grabbed: { string: number; sigma: number; at: THREE.Vector3 } | null = null;
  private pointer: { x: number; y: number } | null = null;
  /** Centre of the strings in the last picture, and which strings they were: the camera goes along with it. */
  private anchor = new THREE.Vector3();
  private shown = '';
  /** What the camera still has to make up for. */
  private readonly slip = new THREE.Vector3();
  private clock = 0;
  /** A cusp has been there to see, for the guide. */
  private seen = false;
  private dirty = true;
  private size: [number, number] = [1, 1];

  protected override readonly aside = 0.07;

  constructor(host: SceneHost) {
    super(host, [4.8, 3.9, 11.4]);
    this.sim = new MotionSim(MOTION_REGION, { passed: (id) => host.onPassed(id, MOTION_CHALLENGE_TEXT[id]?.title ?? id) });
    for (const id of MOTION_CHALLENGE_ORDER) if (host.passed.has(id)) this.sim.passed.add(id);
    this.view = new MotionView(host.ctx.overlay, this.sim.region);
    this.panel = new BallPanel(host.ctx.overlay, { begin: (q) => this.startStroke(q), draw: (q) => this.goOn(q), end: (kept) => this.endStroke(kept) });
    this.scene.add(this.view.sky.object, this.view.dust.object, this.view.root, this.view.ball.object);
    const move = (e: PointerEvent): void => {
      this.pointer = e.target === this.ctx.canvas ? { x: e.clientX, y: e.clientY } : null;
    };
    window.addEventListener('pointermove', move);
    this.disposers.push(() => window.removeEventListener('pointermove', move));
    this.loadPreset(OPENING);
  }

  dispose(): void {
    this.disposeBase();
    this.panel.dispose();
    this.view.dispose();
  }

  private bump(): void {
    this.dirty = true;
    this.host.bump();
  }

  private say(r: ActionResult): boolean {
    if (!r.ok) this.ctx.toast(r.reason, 'strings');
    return r.ok;
  }

  // ------------------------------------------------------------------ time
  time(): TimeInfo {
    return { dt: DT, stepsPerSecond: STEPS_PER_SECOND, reversible: true, reverseNote: '', formatTime: (t) => `t = ${(t * NS).toFixed(2)} ns` };
  }

  simTime(): number {
    return this.sim.time();
  }

  step(dt: number): void {
    if (this.grabbed) return; // time stands still while a knock is aimed
    this.sim.step(dt >= 0 ? 1 : -1);
    if (!this.seen && this.cuspNow()) {
      this.seen = true;
      this.ctx.did('reading');
    }
  }

  /** Whether a cusp forms in this step. One that comes right with the start is over before anyone looks. */
  private cuspNow(): boolean {
    const { sim } = this;
    return sim.stepIndex > STEPS_PER_SECOND / 2 && sim.strings().some((l) => {
      const t = sim.film.own(l, sim.stepIndex);
      return sim.cuspsOf(l).flashes.some((c) => nextAt(l.strand, c, t - DT).t <= t);
    });
  }

  reset(): void {
    this.sim.reset();
    this.dirty = true;
  }

  render(alpha: number): void {
    const { sim, view, display, camera } = this;
    const part = this.grabbed ? 0 : (this.ctx.backwards() ? 1 : -1) * (1 - alpha);
    this.goAlong(part);
    this.orbit.update();
    camera.updateMatrixWorld();
    if (!this.grabbed) display.hover = this.pointer && !display.stroke ? this.under(this.pointer.x, this.pointer.y) : null;
    this.ctx.canvas.style.cursor = this.grabbed ? 'grabbing' : display.hover ? 'grab' : '';
    this.panel.visible = this.showBall;
    display.ball = this.showBall ? this.panel.place(this.ctx.canvas) : null;
    view.dust.sync(camera.position);
    view.sync(sim, display, part, camera);
    if (this.showBall) this.numbers();
    view.updateLabels(camera);
    this.dirty = false;
    this.ctx.post.render(this.scene, camera);
  }

  /** The camera keeps its place beside the strings, wherever they fly. A knock puts its energy in at one spot, so the centre of energy jumps a little: the camera follows that softly. */
  private goAlong(part: number): void {
    const { sim, slip } = this;
    const time = performance.now();
    const seconds = Math.min(0.05, (time - this.clock) / 1000);
    this.clock = time;
    const now = this.centre(part);
    const shown = sim.strings().map((l) => l.id).join();
    if (this.follow) {
      const by = now.clone().sub(this.anchor);
      if (shown !== this.shown && by.length() < SOFT * sim.region.worldPerUnit) {
        slip.add(by);
        by.set(0, 0, 0);
      }
      const share = slip.length() < 1e-4 * sim.region.worldPerUnit ? 1 : 1 - Math.exp(-5 * seconds);
      by.addScaledVector(slip, share);
      slip.multiplyScalar(1 - share);
      this.shift(by);
    } else slip.set(0, 0, 0);
    this.anchor.copy(now);
    this.shown = shown;
  }

  /** The centre of the strings in the world. */
  private centre(part = 0): THREE.Vector3 {
    const { center, worldPerUnit } = this.sim.region;
    return new THREE.Vector3(...center).addScaledVector(new THREE.Vector3(...this.sim.centre(part)), worldPerUnit);
  }

  private shift(by: THREE.Vector3): void {
    this.camera.position.add(by);
    this.orbit.target.add(by);
  }

  private numbers(): void {
    const lives = this.sim.strings();
    const { flashes, lasting } = this.sim.cuspsOf(lives[0]!);
    this.panel.numbers(lasting ? 'a part at c for longer' : `${flashes.length === 1 ? '1 cusp' : `${flashes.length} cusps`} per period`, `${fmt(periodOf(lives[0]!.strand) * NS, 3)} ns`);
  }

  resize(width: number, height: number): void {
    this.size = [width, height];
    this.resizeCamera(width, height);
    this.view.resize(width, height);
  }

  settled(): boolean {
    return !this.dirty && this.slip.length() === 0 && this.view.settled(this.sim, this.display);
  }

  // ------------------------------------------------------------------ the string under the pointer
  /** The spot of a string at this place of the screen, or null. */
  private under(clientX: number, clientY: number): { string: number; sigma: number } | null {
    // with time pointing up the picture is not where the string is
    if (this.view.raised || this.display.up) return null;
    const ray = this.rayAt(clientX, clientY);
    const hit = this.sim.nearestToRay(ray.origin.toArray(), ray.direction.toArray());
    if (!hit || hit.along <= 0) return null;
    const perPixel = (2 * Math.tan((this.camera.fov * Math.PI) / 360) * hit.along) / this.size[1];
    return hit.distance <= REACH * perPixel ? { string: hit.string, sigma: hit.sigma } : null;
  }

  protected onDown(_ray: THREE.Ray, e: PointerEvent): boolean {
    const hit = this.under(e.clientX, e.clientY);
    const life = hit && this.sim.strings().find((l) => l.id === hit.string);
    if (!hit || !life) return false;
    this.grabbed = { ...hit, at: new THREE.Vector3(...this.sim.place(life, hit.sigma)) };
    this.display.hover = null;
    this.display.aim = { ...hit, width: this.width, pull: [0, 0, 0] };
    this.dirty = true;
    return true;
  }

  protected onDrag(ray: THREE.Ray): void {
    const { grabbed, display } = this;
    if (!grabbed || !display.aim) return;
    const p = onFacingPlane(localRay(this.view.root, ray), this.camera.position.clone().sub(this.orbit.target), grabbed.at);
    if (p) display.aim.pull = p.sub(grabbed.at).toArray();
    this.dirty = true;
  }

  protected onRelease(e: PointerEvent): void {
    const { grabbed, display, sim } = this;
    const pull = display.aim?.pull ?? [0, 0, 0];
    this.grabbed = null;
    display.aim = null;
    this.dirty = true;
    if (!grabbed || e.type === 'pointercancel' || norm(pull) < LEAST_PULL) return;
    if (this.say(sim.knock(grabbed.string, grabbed.sigma, pull, this.width))) this.ctx.did('poke');
    this.bump();
  }

  // ------------------------------------------------------------------ drawing on the ball
  /** The direction at a place of the ball's picture, on its near side; beside the ball its rim. */
  private direction(q: THREE.Vector2): Vec3 {
    const r = q.length();
    const v = r < 1 ? new THREE.Vector3(q.x, q.y, Math.sqrt(1 - r * r)) : new THREE.Vector3(q.x / r, q.y / r, 0);
    return v.transformDirection(this.camera.matrixWorld).toArray();
  }

  private startStroke(q: THREE.Vector2): void {
    this.display.stroke = { points: [this.direction(q)], left: this.active === 'left' || this.sim.setup.open };
  }

  private goOn(q: THREE.Vector2): void {
    const s = this.display.stroke;
    if (!s) return;
    const d = this.direction(q);
    const last = s.points.at(-1)!;
    if (Math.hypot(d[0] - last[0], d[1] - last[1], d[2] - last[2]) > 0.01) s.points.push(d);
    this.dirty = true;
  }

  private endStroke(kept: boolean): void {
    const s = this.display.stroke;
    this.display.stroke = null;
    this.dirty = true;
    if (!s || !kept || !this.say(this.sim.draw(s.left ? 'left' : 'right', s.points))) return;
    this.sim.judge();
    this.bump();
    this.ctx.commit('Draw a curve');
    this.ctx.did('paint');
  }

  // ------------------------------------------------------------------ tools
  tools(): ToolSpec[] {
    const both = !this.sim.setup.open;
    return [
      { id: 'left', label: 'Draw the wave running left (A)', glyph: GLYPHS.left, hint: both ? 'Draw a closed line on the ball: the directions of the waves that run to the left' : 'Draw a closed line on the ball: an open string has only this one wave' },
      ...(both ? [{ id: 'right', label: 'Draw the wave running right (D)', glyph: GLYPHS.right, hint: 'Draw a closed line on the ball: the directions of the waves that run to the right' }] : []),
      { id: 'up', label: 'Time up (U)', glyph: GLYPHS.up, hint: 'The past below the present, instead of the height', action: true },
      { id: 'follow', label: 'Fly along (C)', glyph: GLYPHS.follow, hint: 'The camera goes with the string, or stays where it is', action: true },
    ];
  }

  tool(): string {
    return this.sim.setup.open ? 'left' : this.active;
  }

  setTool(id: string): void {
    if (id === 'left' || id === 'right') this.active = id;
    else if (id === 'up') {
      this.display.up = !this.display.up;
      this.ctx.did('view');
    } else if (id === 'follow') this.setFollow(!this.follow);
    else return;
    this.bump();
  }

  /** Going along again starts at the strings, wherever they are by now. */
  private setFollow(on: boolean): void {
    if (on && !this.follow) this.shift(this.anchor.clone().sub(this.orbit.target));
    this.follow = on;
    this.ctx.toast(on ? 'The camera flies along' : 'The camera stays where it is', 'strings');
  }

  onKey(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const id = { a: 'left', d: 'right', u: 'up', c: 'follow' }[e.key.toLowerCase()];
    if (id && !e.repeat) this.setTool(id);
    return id !== undefined;
  }

  palette(): PaletteItem[] {
    return [];
  }

  place(): void {}

  /** Escape drops what the pointer is about to do. */
  edit(command: 'delete' | 'duplicate' | 'deselect'): void {
    if (command !== 'deselect') return;
    this.panel.cancel();
    if (!this.grabbed) return;
    this.grabbed = null;
    this.display.aim = null;
    this.dirty = true;
  }

  // ------------------------------------------------------------------ controls
  controls(): ParamGroup[] {
    const { sim, display } = this;
    const { setup } = sim;
    const changed = (r: ActionResult): void => {
      if (!this.say(r)) return;
      sim.judge();
      this.dirty = true;
    };
    const wave = (which: Which, title: string): ParamGroup => {
      const one = (id: 'turns' | 'waves' | 'height' | 'tilt', label: string, symbol: string, unit: string, hint?: string): ParamSpec => ({
        id: `${which}-${id}`, label, symbol, unit, min: SLIDERS[id][0], max: SLIDERS[id][1], step: 1, digits: 3, ...(hint ? { hint } : {}),
        get: () => sim.setup[which][id], set: (v) => changed(sim.setCurve(which, { [id]: v } as Partial<Curve>)),
      });
      return {
        id: which, title,
        ...(setup[which].drawn ? { note: setup[which].corners ? 'Jumps from corner to corner. A slider brings back a curve from a formula.' : 'Drawn by hand. A slider brings back a curve from a formula.' } : {}),
        params: [
          one('turns', 'Times round', 'k', ''),
          one('waves', 'Waves', 'm', '', 'How often the curve swings up and down on its way round'),
          one('height', 'Their height', 'h', '°'),
          one('tilt', 'Tilted by', '\\alpha', '°'),
        ],
      };
    };
    const show = (id: 'trail' | 'arrow' | 'up', label: string, hint?: string): { id: string; label: string; hint?: string; get(): boolean; set(v: boolean): void } => ({
      id, label, ...(hint ? { hint } : {}), get: () => display[id], set: (v) => {
        display[id] = v;
        if (id === 'up') this.ctx.did('view');
        this.bump();
      },
    });
    return [
      {
        id: 'string', title: 'String',
        choices: [{
          id: 'open', label: 'Its ends', options: [{ value: 'closed', label: 'closed' }, { value: 'open', label: 'free' }], get: () => (sim.setup.open ? 'open' : 'closed'),
          set: (v) => {
            changed(sim.setOpen(v === 'open'));
            this.bump();
          },
          hint: 'An open string has only one wave: its free ends throw it back.',
        }],
        params: [
          { id: 'length', label: 'Length at rest', symbol: 'L', unit: 'm', min: SLIDERS.length[0], max: SLIDERS.length[1], step: 0.1, digits: 3, get: () => sim.setup.length, set: (v) => changed(sim.setLength(v)) },
          { id: 'tension', label: 'Tension', symbol: 'T_0', unit: 'N', min: SLIDERS.tension[0], max: SLIDERS.tension[1], scale: 'log', digits: 2, get: () => sim.setup.tension, set: (v) => changed(sim.setTension(v)), hint: 'How much energy a metre holds. The motion does not depend on it.' },
          { id: 'speed', label: 'Flies at', symbol: 'v', unit: 'c', min: SLIDERS.speed[0], max: SLIDERS.speed[1], step: 0.01, digits: 2, get: () => sim.setup.speed, set: (v) => changed(sim.setSpeed(v)), hint: 'The string as a whole. It starts anew.' },
        ],
      },
      wave('left', setup.open ? 'Its wave' : 'Wave running left'),
      ...(setup.open ? [] : [wave('right', 'Wave running right')]),
      {
        id: 'knock', title: 'Knock',
        note: `Drag on the string and let go.${sim.knocks.length > 0 ? ' [R] takes all knocks back.' : ''}`,
        params: [{ id: 'width', label: 'Spread to each side', symbol: 'w', unit: 'm', min: 0.1, max: 5, scale: 'log', digits: 2, get: () => this.width, set: (v) => { this.width = v; } }],
      },
      {
        id: 'picture', title: 'Picture',
        toggles: [
          show('trail', 'Veil', 'The surface the string has swept'),
          show('up', 'Time points up (U)', 'The past below the present. To knock the string, switch back to space.'),
          show('arrow', 'Momentum'),
          { id: 'ball', label: 'Ball of velocities', get: () => this.showBall, set: (v) => { this.showBall = v; this.bump(); } },
          { id: 'follow', label: 'Fly along (C)', get: () => this.follow, set: (v) => { this.setFollow(v); this.bump(); } },
        ],
        params: [{ id: 'reach', label: 'Length of the veil', symbol: '\\tau', unit: 'L/c', min: REACHES[0], max: REACHES[1], step: 0.01, digits: 2, get: () => (display.up ? display.tall : display.reach), set: (v) => { display[display.up ? 'tall' : 'reach'] = v; this.dirty = true; } }],
      },
    ];
  }

  // ------------------------------------------------------------------ formulas and info
  formulas(): FormulaSpec[] {
    const { sim } = this;
    const terms = MOTION_TERMS;
    return [
      { id: 'place', title: 'Where the string is', terms, tex: () => String.raw`\htmlData{term=X}{\vec X}(t,\sigma) = \tfrac12\Big[\int^{\sigma+t}\htmlData{term=l}{\vec l}\,\mathrm du - \int^{\sigma-t}\htmlData{term=r}{\vec r}\,\mathrm dv\Big]` },
      {
        id: 'velocity', title: 'How fast a spot of it is', terms,
        tex: () => {
          const h = this.display.hover ?? this.display.aim;
          const life = h && sim.strings().find((l) => l.id === h.string);
          const v = life ? ` = ${texNum(norm(sim.velocityOf(life, h!.sigma)))}\\,c` : String.raw`\le c`;
          return String.raw`\big|\htmlData{term=v}{\dot{\vec X}}\big| = \tfrac12\,\big|\htmlData{term=l}{\vec l}+\htmlData{term=r}{\vec r}\big|${v}`;
        },
      },
      {
        id: 'energy', title: 'Energy and momentum', terms,
        tex: () => {
          const { energy, momentum } = this.totals();
          return String.raw`\htmlData{term=E}{E} = T_0\,L = ${texNum(energy)}\,\text{J},\quad \htmlData{term=p}{|\vec p|} = ${texNum(norm(momentum) * 1e9)}\,\text{nN}\cdot\text{s}`;
        },
      },
    ];
  }

  /** Of the simulation, but what is only rounding is shown as 0. */
  private totals(): ReturnType<MotionSim['totals']> {
    const t = this.sim.totals();
    // against energy · length / c, the most that a string of this length could come near
    const turns = norm(t.angular) > (1e-12 * t.energy ** 2) / (this.sim.setup.tension * C);
    return { ...t, ...(t.speed < 1e-12 && { momentum: [0, 0, 0], speed: 0 }), ...(!turns && { angular: [0, 0, 0] }) };
  }

  highlight(): void {}

  info(): InfoContent {
    return MOTION_INFO;
  }

  guide(): GuideStep[] {
    return MOTION_GUIDE;
  }

  legends(): LegendSpec[] {
    const { display, sim } = this;
    return [
      { id: 'speed', title: 'Speed of the string', kind: 'sequential', min: 0, max: 1, unit: 'c', from: SPEED_FROM },
      {
        id: 'marks', title: 'Ball and string', kind: 'swatches',
        swatches: [
          { color: LEFT_COLOR, label: sim.setup.open ? 'directions of its wave' : 'directions of the wave running left' },
          ...(sim.setup.open ? [] : [{ color: RIGHT_COLOR, label: 'directions of the wave running right' }]),
          { color: CUSP_COLOR, label: 'cusp: a point at c' },
          ...(display.trail ? [{ color: VEIL_COLOR, label: 'where the string has been' }] : []),
          ...(display.arrow ? [{ color: PUSH_COLOR, label: 'momentum' }] : []),
        ],
      },
    ];
  }

  diagnostics(): Diagnostic[] {
    const { sim } = this;
    const { energy, momentum, angular, speed } = this.totals();
    const c = sim.checks();
    return [
      { id: 'rules', label: 'Ẋ² + X′² = 1 and Ẋ·X′ = 0', value: 'at 64 spots', drift: c.rules, limit: 1e-13, driftKind: 'absolute', detail: 'The two rules of a relativistic string, taken from its places and velocities now.' },
      { id: 'energy', label: 'Energy', value: `${fmt(energy, 4)} J`, detail: 'Tension times length at rest. A knock brings some in.' },
      { id: 'momentum', label: 'Momentum', value: fmtSI(norm(momentum), 'N·s', 3), drift: c.momentum, limit: 1e-12, driftKind: 'relative', detail: 'Added up along the string, against what it had at the start and every knock has given. Relative to E/c.' },
      { id: 'angular', label: 'Angular momentum', value: fmtSI(norm(angular), 'J·s', 3), drift: c.angular, limit: 1e-11, driftKind: 'relative', detail: 'About the centre of energy. Added up along the string, against the formula.' },
      { id: 'speed', label: 'Flies at', value: `${fmt(speed, 3)} c` },
    ];
  }

  probe(clientX: number, clientY: number): ProbeReading | null {
    const aim = this.display.aim;
    const hit = aim ?? this.under(clientX, clientY);
    const life = hit && this.sim.strings().find((l) => l.id === hit.string);
    if (!hit || !life) return null;
    if (aim) return { title: 'Knock', rows: [{ label: 'Momentum', value: fmtSI((norm(aim.pull) * this.sim.setup.tension) / C, 'N·s', 3) }, { label: 'over', value: `±${fmt(this.width, 2)} m` }] };
    return {
      title: 'String',
      rows: [{ label: 'Speed', value: `${fmt(norm(this.sim.velocityOf(life, hit.sigma)), 3)} c` }, { label: 'Spot', value: `${fmt(hit.sigma, 3)} of ${fmt(lengthOf(life.strand), 3)} m` }],
    };
  }

  // ------------------------------------------------------------------ presets and challenges
  presets(): PresetSpec[] {
    return MOTION_PRESET_ORDER.map((id) => ({ id, title: MOTION_PRESET_TEXT[id]?.[0] ?? id, description: MOTION_PRESET_TEXT[id]?.[1] ?? '' }));
  }

  private fresh(): void {
    this.grabbed = null;
    Object.assign(this.display, { hover: null, aim: null, stroke: null });
    this.bump();
  }

  loadPreset(id: string): void {
    if (this.sim.loadPreset(id)) this.fresh();
  }

  startFresh(): void {
    Object.assign(this.display, { trail: true, reach: 0.15, tall: 0.4, up: false, arrow: true });
    this.showBall = this.follow = true;
    this.active = 'left';
    this.width = 1.2;
    this.loadPreset(OPENING);
    this.orbit.reset();
    this.anchor.set(...this.sim.region.center);
    this.slip.set(0, 0, 0);
  }

  challenges(): ChallengeSpec[] {
    return MOTION_CHALLENGE_ORDER.map((id) => ({ id, ...MOTION_CHALLENGE_TEXT[id]! }));
  }

  challengeStatus(): ChallengeStatus {
    return { active: this.sim.challenge, passed: this.sim.passed, progress: this.sim.status().text };
  }

  startChallenge(id: string | null): void {
    if (!this.sim.startChallenge(id)) return;
    if (id) this.fresh();
    else this.bump();
  }

  // ------------------------------------------------------------------ persistence
  serialize(): unknown {
    const { trail, reach, tall, up, arrow } = this.display;
    return { ...this.sim.serialize(), view: { trail, reach, tall, up, arrow, ball: this.showBall, follow: this.follow, tool: this.active, width: this.width } };
  }

  capture(): Promise<unknown> {
    const { position, target } = poseOf(this.camera, this.orbit);
    const there = (p: Vec3): Vec3 => new THREE.Vector3(...p).add(this.slip).toArray();
    return Promise.resolve({ ...(this.serialize() as object), camera: { position: there(position), target: there(target) }, run: this.sim.running() });
  }

  deserialize(state: unknown): void {
    const r = this.sim.deserialize(state);
    if (!r.ok) throw new Error(r.reason);
    const s = state as { view?: Record<string, unknown> | null; camera?: unknown; run?: unknown };
    const v = s.view ?? {};
    const within = (x: unknown, lo: number, hi: number, or: number): number => (typeof x === 'number' && x >= lo && x <= hi ? x : or);
    Object.assign(this.display, { trail: v.trail !== false, reach: within(v.reach, ...REACHES, 0.15), tall: within(v.tall, ...REACHES, 0.4), up: v.up === true, arrow: v.arrow !== false, hover: null, aim: null, stroke: null });
    this.grabbed = null;
    this.showBall = v.ball !== false;
    this.follow = v.follow !== false;
    this.active = v.tool === 'right' ? 'right' : 'left';
    this.width = within(v.width, 0.1, 5, 1.2);
    if (s.run !== undefined && !this.sim.resume(s.run)) {
      this.sim.reset();
      this.ctx.toast(RUN_UNREADABLE);
    }
    applyPose(this.camera, this.orbit, s.camera);
    // a saved camera already stands beside the strings
    if (s.camera) this.anchor.copy(this.centre());
    this.slip.set(0, 0, 0);
    this.bump();
  }
}

