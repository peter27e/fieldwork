import type * as THREE from 'three/webgpu';
import { fmt } from '../../physics/core/format';
import type { Vec3 } from '../../physics/core/vec3';
import { GAMMA_E } from '../../physics/quantum/units';
import { applyPose, poseOf } from '../../render/cameraPose';
import type {
  ChallengeSpec, ChallengeStatus, Diagnostic, FormulaSpec, GuideStep, InfoContent, LegendSpec, PaletteItem, ParamGroup, PresetSpec, ProbeReading, TimeInfo, ToolSpec,
} from '../mode';
import { RUN_UNREADABLE } from '../mode';
import { AXIS_COLOR, DRIVE_COLOR, FELT_COLOR, FIELD_COLOR, SPIN_COLOR } from './colors';
import { GLYPHS } from './glyphs';
import { SceneBase, texNum, type QuantumScene, type SceneHost } from './sceneBase';
import {
  MAX_B0, MAX_B1, MAX_MHZ, MAX_PULSE, SPIN_CHALLENGES, SPIN_CHALLENGE_ORDER, SPIN_DT, SPIN_PRESETS, SPIN_PRESET_ORDER, SPIN_STEPS_PER_SECOND, larmorMHz,
} from './sim/spinModel';
import { SPIN_REGION, SpinSim } from './sim/spinSim';
import { SPIN_CHALLENGE_HINT, SPIN_GUIDE, SPIN_INFO, SPIN_PRESET_TEXT, SPIN_TERMS } from './spinContent';
import { SpinView, type SpinDisplay, type SpinHandle } from './spinView';

const OPENING = 'resonance';
/** ħ·(rad/ns) in neV. */
const NEV = 658.2119569;
const DEG = 180 / Math.PI;
/** A dragged direction this close to a coordinate axis becomes the axis. */
const SNAP = 4 / DEG;

const DIRECTIONS: Record<string, Vec3> = { z: [0, 0, 1], x: [1, 0, 0], y: [0, 1, 0] };

function snapped(v: Vec3): Vec3 {
  const l = Math.hypot(...v);
  for (const d of Object.values(DIRECTIONS)) {
    const c = (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / l;
    if (Math.abs(c) > Math.cos(SNAP)) return [Math.sign(c) * l * d[0], Math.sign(c) * l * d[1], Math.sign(c) * l * d[2]].map((x) => x + 0) as Vec3;
  }
  return v;
}

/** Angles of a vector: from z, and around z from x. */
const polar = (v: Vec3): [number, number] => [Math.atan2(Math.hypot(v[0], v[1]), v[2]) * DEG, Math.atan2(v[1], v[0]) * DEG];

function fromPolar(size: number, theta: number, phi: number): Vec3 {
  // whole right angles exactly: a field "along z" must have no 1e-17 across it
  const cos = (a: number): number => ([90, 270].includes(((a % 360) + 360) % 360) ? 0 : Math.cos(a / DEG));
  const sin = (a: number): number => (((a % 180) + 180) % 180 === 0 ? 0 : Math.sin(a / DEG));
  return [size * sin(theta) * cos(phi), size * sin(theta) * sin(phi), size * cos(theta)];
}

/** The spin on screen: adapts `SpinSim` to pointer and shared interface. */
export class SpinScene extends SceneBase implements QuantumScene {
  readonly sim: SpinSim;
  private readonly view: SpinView;
  private display: SpinDisplay = { turning: false, emphasis: null };
  private grabbed: SpinHandle | null = null;
  private dirty = true;

  constructor(host: SceneHost) {
    super(host, [7, 5.6, 15]);
    this.sim = new SpinSim(SPIN_REGION, crypto.getRandomValues(new Uint32Array(1))[0]!, {
      passed: (id) => host.onPassed(id, SPIN_CHALLENGES[id]?.title ?? id),
    });
    for (const id of SPIN_CHALLENGE_ORDER) if (host.passed.has(id)) this.sim.passed.add(id);
    this.view = new SpinView({ overlay: host.ctx.overlay }, this.sim.region);
    this.scene.add(this.view.root);
    this.loadPreset(OPENING);
  }

  dispose(): void {
    this.disposeBase();
    this.view.dispose();
  }

  private bump(): void {
    this.dirty = true;
    this.host.bump();
  }

  // ------------------------------------------------------------------ time
  time(): TimeInfo {
    return { dt: SPIN_DT, stepsPerSecond: SPIN_STEPS_PER_SECOND, reversible: true, reverseNote: '', formatTime: (t) => `t = ${t.toFixed(1)} ns` };
  }

  simTime(): number {
    return this.sim.time();
  }

  step(dt: number): void {
    this.sim.step(dt >= 0 ? 1 : -1);
  }

  reset(): void {
    this.sim.reset();
    this.dirty = true;
  }

  render(alpha: number): void {
    void alpha; // a step turns the spin by less than 3°
    this.view.sync(this.sim, this.display);
    this.dirty = false;
    this.orbit.update();
    this.camera.updateMatrixWorld();
    this.view.updateLabels(this.camera);
    this.ctx.post.render(this.scene, this.camera);
  }

  resize(width: number, height: number): void {
    this.resizeCamera(width, height);
    this.view.resize(width, height);
  }

  settled(): boolean {
    return !this.dirty && this.view.syncedWith(this.sim);
  }

  // ------------------------------------------------------------------ pointer and tools
  protected override onHover(ray: THREE.Ray | null): void {
    const hot = ray && !this.display.turning ? this.view.pick(ray) : null;
    if (hot !== this.view.hot) this.ctx.canvas.style.cursor = hot ? 'grab' : '';
    this.view.hot = hot;
  }

  protected onDown(ray: THREE.Ray): boolean {
    // in the turning frame every arrow would run away from the pointer
    this.grabbed = this.display.turning ? null : this.view.pick(ray);
    if (this.grabbed) this.ctx.canvas.style.cursor = 'grabbing';
    return this.grabbed !== null;
  }

  protected onDrag(ray: THREE.Ray, e: PointerEvent): void {
    const { grabbed, view, sim } = this;
    if (!grabbed) return;
    const free = e.shiftKey ? (v: Vec3): Vec3 => v : snapped;
    if (grabbed === 'field') {
      const b = view.fieldAt(ray, this.camera.position.clone().sub(this.orbit.target));
      if (b && Math.hypot(...b) > 0.01) sim.setField(free(b));
    } else {
      const v = free(view.onSphere(ray, grabbed));
      if (grabbed === 'spin') sim.setStart(v);
      else sim.setAxis(grabbed === 'axis' ? v : [-v[0] + 0, -v[1] + 0, -v[2] + 0]);
    }
    this.dirty = true;
  }

  protected onRelease(): void {
    const what = this.grabbed;
    this.grabbed = null;
    this.ctx.canvas.style.cursor = '';
    if (!what) return;
    this.bump();
    this.ctx.commit(what === 'field' ? 'Turn the field' : what === 'spin' ? 'Turn the spin' : 'Turn the axis');
    if (what === 'field') this.ctx.did('move');
  }

  tools(): ToolSpec[] {
    return [
      { id: 'pulse', label: 'Pulse (T)', glyph: GLYPHS.pulse, hint: 'Switch the turning field on for the set time', action: true },
      { id: 'measure', label: 'Measure (X)', glyph: GLYPHS.measure, hint: 'Along the white axis: + or −', action: true },
      { id: 'repeat', label: '100 spins (N)', glyph: GLYPHS.repeat, hint: 'Measure a hundred spins in this state', action: true },
    ];
  }

  tool(): string {
    return '';
  }

  setTool(id: string): void {
    if (id === 'pulse') this.pulse();
    else if (id === 'measure') this.measure();
    else if (id === 'repeat') this.repeat(100);
  }

  onKey(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const id = { x: 'measure', n: 'repeat', t: 'pulse' }[e.key.toLowerCase()];
    if (id) this.setTool(id);
    return id !== undefined;
  }

  private pulse(): void {
    if (this.ctx.backwards()) return this.ctx.toast('Time is running backwards. Turn it round with B to send a pulse.');
    if (this.sim.drive.always) {
      this.sim.setDrive({ always: false });
      this.ctx.commit('Drive in pulses');
      this.bump();
    }
    const r = this.sim.pulse();
    this.dirty = true;
    if (!r.ok) return this.ctx.toast(r.reason);
    this.ctx.did('launch');
  }

  private measure(): void {
    const chance = this.sim.chance();
    const up = this.sim.measure() === 1;
    this.ctx.toast(`Answer: ${up ? '+' : '−'} (its chance was ${(100 * (up ? chance : 1 - chance)).toFixed(0)} %)`);
    this.ctx.did('measure');
    this.dirty = true;
  }

  private repeat(count: number): void {
    const { sim } = this;
    const before = sim.tallyFits() ? sim.tally.up : 0;
    sim.repeat(count);
    const up = sim.tally.up - before;
    this.ctx.toast(`${count.toLocaleString('en')} spins: ${up.toLocaleString('en')} × +, ${(count - up).toLocaleString('en')} × −`);
    this.ctx.did('repeat');
    this.dirty = true;
  }

  palette(): PaletteItem[] {
    return [];
  }

  place(): void {}

  edit(): void {}

  // ------------------------------------------------------------------ controls
  controls(): ParamGroup[] {
    const { sim } = this;
    const drive = (id: 'b1' | 'mhz' | 'length') => ({ get: () => sim.drive[id], set: (v: number) => { sim.setDrive({ [id]: v }); this.dirty = true; } });
    const size = (): number => Math.hypot(...sim.b0);
    const field = (s: number, theta: number, phi: number): void => {
      sim.setField(fromPolar(s, theta, phi));
      this.dirty = true;
    };
    // a field of size 0 has no direction, so the sliders keep the last one
    const lean = (): [number, number] => (size() > 0 ? (this.lastLean = polar(sim.b0)) : this.lastLean);
    const start = (theta: number, phi: number): void => {
      sim.setStart(fromPolar(1, theta, phi));
      this.dirty = true;
    };
    const axisName = (): string => Object.entries(DIRECTIONS).find(([, d]) => d.every((x, k) => x === sim.axis[k]))?.[0] ?? '';
    return [
      {
        id: 'field', title: 'Static field B₀',
        note: 'Drag the tip of the orange arrow to turn it.',
        params: [
          { id: 'b0', label: 'Size', symbol: 'B_0', unit: 'mT', min: 0, max: MAX_B0, step: 0.01, digits: 3, get: size, set: (v) => field(v, ...lean()) },
          { id: 'b0-theta', label: 'Angle to z', symbol: '\\vartheta_B', unit: '°', min: 0, max: 180, step: 1, digits: 3, get: () => lean()[0], set: (v) => { this.lastLean = [v, lean()[1]]; field(size(), v, this.lastLean[1]); } },
        ],
      },
      {
        id: 'drive', title: 'Turning field B₁',
        note: 'It turns about z. The checks show the frequency at which it is in step with the spin.',
        choices: [{
          id: 'mode', label: 'Switched on', options: [{ value: 'pulse', label: 'In pulses' }, { value: 'always', label: 'Always' }],
          get: () => (sim.drive.always ? 'always' : 'pulse'),
          set: (v) => {
            sim.setDrive({ always: v === 'always' });
            this.bump();
          },
        }],
        actions: sim.drive.always ? [] : [{ id: 'pulse', label: 'Send a pulse (T)', run: () => this.pulse() }],
        params: [
          { id: 'b1', label: 'Size', symbol: 'B_1', unit: 'mT', min: 0, max: MAX_B1, step: 0.005, digits: 3, ...drive('b1') },
          { id: 'mhz', label: 'Frequency', symbol: 'f', unit: 'MHz', min: 0, max: MAX_MHZ, step: 0.05, digits: 4, ...drive('mhz') },
          ...(sim.drive.always ? [] : [{ id: 'length', label: 'Length of a pulse', symbol: 't_p', unit: 'ns', min: 1, max: MAX_PULSE, scale: 'log' as const, digits: 4, ...drive('length') }]),
        ],
      },
      {
        id: 'measure', title: 'Measuring',
        note: 'Along the white axis. Drag one of its ends to turn it.',
        choices: [{
          id: 'axis', label: 'Axis', options: ['x', 'y', 'z'].map((v) => ({ value: v, label: v })), get: axisName,
          set: (v) => {
            sim.setAxis(DIRECTIONS[v]!);
            this.dirty = true;
          },
        }],
        params: [],
        actions: [
          { id: 'measure', label: 'Measure (X)', run: () => this.measure() },
          { id: 'repeat-100', label: '100 spins (N)', run: () => this.repeat(100) },
          { id: 'repeat-1000', label: '1000 spins', run: () => this.repeat(1000) },
        ],
      },
      {
        id: 'start', title: 'Start of the spin',
        note: 'Drag the tip of the purple arrow, or set it here. The spin then starts anew.',
        params: [
          { id: 'start-theta', label: 'Angle to z', symbol: '\\vartheta', unit: '°', min: 0, max: 180, step: 1, digits: 3, get: () => polar(sim.start)[0], set: (v) => start(v, polar(sim.start)[1]) },
          { id: 'start-phi', label: 'Angle around z', symbol: '\\varphi', unit: '°', min: -180, max: 180, step: 1, digits: 3, get: () => polar(sim.start)[1], set: (v) => start(polar(sim.start)[0], v) },
        ],
      },
      {
        id: 'picture', title: 'Picture', params: [],
        toggles: [{
          id: 'turning', label: 'Turn with the pink field', get: () => this.display.turning,
          set: (v) => {
            this.display.turning = v;
            this.bump();
          },
          hint: 'The view turns about z with B₁, which then stands still. The arrow "felt here" is the field the spin circles around in this view.',
        }],
      },
    ];
  }

  private lastLean: [number, number] = [0, 0];

  // ------------------------------------------------------------------ formulas and info
  formulas(): FormulaSpec[] {
    const { sim } = this;
    const terms = SPIN_TERMS;
    return [
      { id: 'turn', title: 'How the spin turns', terms, tex: () => String.raw`\frac{\mathrm d\htmlData{term=spin}{\vec s}}{\mathrm dt} = \htmlData{term=gamma}{\gamma}\,(\htmlData{term=field}{\vec B_0} + \htmlData{term=drive}{\vec B_1})\times\htmlData{term=spin}{\vec s}` },
      {
        id: 'larmor', title: 'Turns per second in the static field', terms,
        tex: () => {
          const b = Math.hypot(...sim.b0);
          return String.raw`f_0 = \frac{\htmlData{term=gamma}{\gamma}\,\htmlData{term=field}{B_0}}{2\pi} = 28.02\,\tfrac{\text{MHz}}{\text{mT}}\cdot\htmlData{param=b0}{${texNum(b)}}\,\text{mT} \approx ${texNum(larmorMHz(b), 4)}\,\text{MHz}`;
        },
      },
      {
        id: 'chance', title: 'Chance of the answer +', terms,
        tex: () => {
          const p = sim.chance();
          return String.raw`\htmlData{term=chance}{P(+)} = \cos^2\frac\theta2 = \cos^2\frac{${Math.round(2 * Math.acos(Math.sqrt(Math.min(1, p))) * DEG)}^\circ}{2} \approx ${(100 * p).toFixed(0)}\,\%`;
        },
      },
    ];
  }

  highlight(termId: string | null): void {
    this.display.emphasis = termId === 'spin' || termId === 'field' || termId === 'drive' ? termId : null;
    this.dirty = true;
  }

  info(): InfoContent {
    return SPIN_INFO;
  }

  guide(): GuideStep[] {
    return SPIN_GUIDE;
  }

  legends(): LegendSpec[] {
    const swatches = [
      { color: SPIN_COLOR, label: 'spin, with its path' },
      { color: FIELD_COLOR, label: 'static field B₀' },
      { color: DRIVE_COLOR, label: 'turning field B₁, while it is on' },
      { color: AXIS_COLOR, label: 'axis of the measurement' },
    ];
    if (this.display.turning) swatches.push({ color: FELT_COLOR, label: 'field felt in the turning view' });
    return [{ id: 'marks', title: 'Arrows', kind: 'swatches', swatches }];
  }

  diagnostics(): Diagnostic[] {
    const { sim } = this;
    const percent = (x: number): string => `${(100 * x).toFixed(1)} %`;
    const n = sim.norm();
    const out: Diagnostic[] = [
      { id: 'norm', label: 'Length of the state', value: fmt(n, 6), drift: n - 1, limit: sim.normLimit(), driftKind: 'absolute', detail: '|a|² + |b|². Every step is a rotation, so only rounding is left. It adds up, so the limit grows with the number of steps.' },
    ];
    const drift = sim.energyDrift();
    out.push({
      id: 'energy', label: 'Energy in B₀', value: `${fmt(sim.energy() * NEV, 4)} neV`,
      ...(drift !== null ? { drift, limit: 1e-9, driftKind: 'relative' as const } : {}),
      detail: drift !== null ? 'Constant in a static field, relative to its largest value ½γħB₀. Starts anew when the field changes.' : sim.driven() ? 'The turning field works on the spin, so its energy changes.' : 'No field, no energy.',
    });
    const down = 1 - sim.chance([0, 0, 1]);
    const formula = sim.formula();
    out.push({
      id: 'down', label: 'Chance of ↓ along z', value: percent(down),
      ...(formula !== null ? { drift: down - formula, limit: 1e-4, driftKind: 'absolute' as const } : {}),
      detail: formula !== null ? 'Compared with Rabi’s formula. The difference is the error of the time step.' : 'Rabi’s formula applies from ↑ with a field along z and a drive that has been on, unchanged, since t = 0.',
    });
    const [bx, by, bz] = sim.b0;
    const alongZ = bx === 0 && by === 0 && bz > 0;
    if (sim.drive.b1 > 0) out.push({
      id: 'instep', label: 'Turning field in step at', value: alongZ ? `${fmt(larmorMHz(bz), 4)} MHz` : '–',
      detail: alongZ ? 'γB₀/2π: as often as the spin circles around the static field.' : 'The turning field turns about +z. It can be in step only with a spin that circles about +z too, so with a static field that points up.',
    });
    if (sim.drive.b1 > 0) out.push({ id: 'flip', label: 'Time for half a turn about B₁', value: `${fmt(Math.PI / (GAMMA_E * sim.drive.b1), 4)} ns`, detail: 'π/(γB₁): in step, this pulse length turns the spin over.' });
    const { up, down: against } = sim.tally;
    if (up + against > 0) out.push({ id: 'tally', label: 'Many spins: + / −', value: `${up.toLocaleString('en')} / ${against.toLocaleString('en')}`, detail: `Measured along the axis at the time of the last run. ${percent(up / (up + against))} gave +.` });
    if (sim.results.length > 0) out.push({ id: 'results', label: 'Answers in this run', value: sim.results.slice(-12).map((x) => (x === 1 ? '+' : '−')).join(' ') });
    return out;
  }

  probe(): ProbeReading | null {
    return null;
  }

  // ------------------------------------------------------------------ presets and challenges
  presets(): PresetSpec[] {
    return SPIN_PRESET_ORDER.map((id) => ({ id, title: SPIN_PRESETS[id]!.title, description: SPIN_PRESET_TEXT[id] ?? '' }));
  }

  loadPreset(id: string): void {
    if (!this.sim.loadPreset(id)) return;
    this.display.turning = false;
    this.bump();
  }

  startFresh(): void {
    this.loadPreset(OPENING);
    this.orbit.reset();
  }

  challenges(): ChallengeSpec[] {
    return SPIN_CHALLENGE_ORDER.map((id) => ({ id, title: SPIN_CHALLENGES[id]!.title, goal: SPIN_CHALLENGES[id]!.goal, hint: SPIN_CHALLENGE_HINT[id] ?? '' }));
  }

  challengeStatus(): ChallengeStatus {
    return { active: this.sim.challenge, passed: this.sim.passed, progress: this.sim.status().text };
  }

  startChallenge(id: string | null): void {
    if (!this.sim.startChallenge(id)) return;
    if (id) this.display.turning = false;
    this.bump();
  }

  // ------------------------------------------------------------------ persistence
  serialize(): unknown {
    return { ...this.sim.serialize(), view: { turning: this.display.turning } };
  }

  capture(): Promise<unknown> {
    return Promise.resolve({ ...(this.serialize() as object), camera: poseOf(this.camera, this.orbit), run: this.sim.running() });
  }

  deserialize(state: unknown): void {
    const r = this.sim.deserialize(state);
    if (!r.ok) throw new Error(r.reason);
    const s = state as { view?: { turning?: unknown } | null; camera?: unknown; run?: unknown };
    this.display.turning = s.view?.turning === true;
    applyPose(this.camera, this.orbit, s.camera);
    if (s.run !== undefined && !this.sim.resume(s.run)) {
      this.sim.reset();
      this.ctx.toast(RUN_UNREADABLE);
    }
    this.bump();
  }
}
