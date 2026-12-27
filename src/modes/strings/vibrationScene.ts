import type * as THREE from 'three/webgpu';
import { applyPose, poseOf } from '../../render/cameraPose';
import type {
  ChallengeSpec, ChallengeStatus, CounterSpec, Diagnostic, FormulaSpec, GuideStep, InfoContent, LegendSpec, PaletteItem, ParamGroup, PresetSpec, ProbeReading, TimeInfo, ToolSpec,
} from '../mode';
import { RUN_UNREADABLE } from '../mode';
import { SceneBase, texNum, type ModeScene, type SceneHost } from '../sceneBase';
import { HIDDEN_COLORS, LEFT_COLOR, PLAIN_COLOR, RIGHT_COLOR, SPIN_COLOR, VEIL_COLOR } from './colors';
import { GLYPHS } from './glyphs';
import { LadderPanel, many, neat, signed } from './ladderPanel';
import type { ActionResult } from './sim/common';
import { CRITICAL, DIMENSIONS, OVERTONES, SIDES, TURNS, VIBRATION_CHALLENGE_ORDER, VIBRATION_PRESET_ORDER } from './sim/vibrationModel';
import { PERIOD_STEPS, VIBRATION_REGION, VibrationSim } from './sim/vibrationSim';
import { PARTICLES, VIBRATION_CHALLENGE_TEXT, VIBRATION_GUIDE, VIBRATION_INFO, VIBRATION_PRESET_TEXT, VIBRATION_TERMS } from './vibrationContent';
import { VibrationView, type VibrationDisplay } from './vibrationView';

const OPENING = 'propeller';
/** The lowest overtone takes 5 s. */
const STEPS_PER_SECOND = PERIOD_STEPS / 5;
/** Length of the past in the picture, in periods. */
const TALL: [number, number] = [0.1, 1.5];
const WAYS = ['↺', '↻', '⇅'];
/** The pointer reads the string within so many CSS pixels. */
const REACH = 14;

const shown = (): Pick<VibrationDisplay, 'trail' | 'tall' | 'up' | 'spin'> => ({ trail: true, tall: 0.5, up: true, spin: true });

/** A vibrating string as a particle: adapts `VibrationSim` to pointer and shared interface. */
export class VibrationScene extends SceneBase implements ModeScene {
  readonly sim: VibrationSim;
  private readonly view: VibrationView;
  private readonly panel: LadderPanel;
  private readonly display: VibrationDisplay = { ...shown(), name: '', valid: true };
  private showLadder = true;
  private dirty = true;

  protected override readonly aside = 0.07;

  constructor(host: SceneHost) {
    super(host, [3.8, 11.5, 9.9], [0, 0.9, 0]);
    this.sim = new VibrationSim(VIBRATION_REGION, { passed: (id) => host.onPassed(id, VIBRATION_CHALLENGE_TEXT[id]?.title ?? id) });
    for (const id of VIBRATION_CHALLENGE_ORDER) if (host.passed.has(id)) this.sim.passed.add(id);
    this.view = new VibrationView(host.ctx.overlay, this.sim.region);
    this.panel = new LadderPanel(host.ctx.overlay, { pick: (level, spin) => this.pick(level, spin) });
    this.scene.add(this.view.sky.object, this.view.dust.object, this.view.root);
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

  /** After something the user did: a message if it was refused, else the judge looks at it. */
  private after(r: ActionResult): boolean {
    if (!r.ok) this.ctx.toast(r.reason, 'strings');
    else this.sim.judge();
    this.dirty = true;
    return r.ok;
  }

  private pick(level: number, spin: number): void {
    if (!this.after(this.sim.build(level, spin))) return;
    this.bump();
    this.ctx.commit(`Build level ${level}, spin ${signed(spin)}`);
    this.ctx.did('object');
  }

  // ------------------------------------------------------------------ time
  time(): TimeInfo {
    return { dt: 1 / PERIOD_STEPS, stepsPerSecond: STEPS_PER_SECOND, reversible: true, reverseNote: '', formatTime: (t) => `t = ${t.toFixed(2)} T₁` };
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
    const { sim, view, display, camera } = this;
    this.orbit.update();
    camera.updateMatrixWorld();
    const kind = sim.kind();
    const { name, about } = PARTICLES[kind];
    const more = kind === 'misfit' ? [`its ${sim.setup.dimensions - 2} directions only fit something without mass`] : [about || `mass² ${neat(sim.mass2()!)}/α′`, ...(sim.matched() ? [`spin ${signed(sim.spin())}`] : [])];
    display.name = `<b>${name}</b>${more.join(' · ')}`;
    display.valid = kind !== 'unmatched' && kind !== 'misfit';
    view.sync(sim, display, (this.ctx.backwards() ? 1 : -1) * (1 - alpha), camera);
    this.panel.visible = this.showLadder;
    if (this.showLadder) this.panel.draw(sim);
    view.updateLabels(camera);
    this.dirty = false;
    this.ctx.post.render(this.scene, camera);
  }

  resize(width: number, height: number): void {
    this.resizeCamera(width, height);
    this.view.resize(width, height);
  }

  settled(): boolean {
    return !this.dirty && this.view.settled(this.sim, this.display) && (!this.showLadder || this.panel.settled);
  }

  // ------------------------------------------------------------------ pointer: the string itself is not touched here
  protected onDown(_ray: THREE.Ray): boolean {
    return false;
  }
  protected onDrag(): void {}
  protected onRelease(): void {}

  tools(): ToolSpec[] {
    return [
      { id: 'open', label: 'Open or closed (O)', glyph: GLYPHS.close, hint: 'Cut the closed string open, or join the ends of an open one', action: true },
      { id: 'up', label: 'Time up (U)', glyph: GLYPHS.up, hint: 'The height is time, or the hidden direction', action: true },
      { id: 'clear', label: 'Silence (X)', glyph: GLYPHS.clear, hint: 'Take all vibrations away', action: true },
    ];
  }

  tool(): string {
    return '';
  }

  setTool(id: string): void {
    if (id === 'up') {
      this.display.up = !this.display.up;
      this.ctx.did('view');
    } else if (id === 'open') {
      this.after(this.sim.setOpen(!this.sim.setup.open));
      this.ctx.commit(this.sim.setup.open ? 'Open string' : 'Closed string');
      this.ctx.did('open');
    } else if (id === 'clear') {
      this.sim.clear();
      this.sim.judge();
      this.ctx.commit('Silence');
    } else return;
    this.bump();
  }

  onKey(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const id = { o: 'open', u: 'up', x: 'clear' }[e.key.toLowerCase()];
    if (id && !e.repeat) this.setTool(id);
    return id !== undefined;
  }

  palette(): PaletteItem[] {
    return [];
  }

  place(): void {}
  edit(): void {}

  // ------------------------------------------------------------------ controls
  /** The pad: overtones downwards, the ways to vibrate to the side. */
  private pad(): CounterSpec {
    const { sim } = this;
    const sides = sim.setup.open ? SIDES.slice(0, 1) : SIDES;
    const at = (column: number): { side: (typeof SIDES)[number]; turn: (typeof TURNS)[number] } => ({ side: sides[Math.floor(column / 3)]!, turn: TURNS[column % 3]! });
    const heading = { left: sim.setup.open ? 'its wave' : 'running left', right: 'running right' };
    return {
      id: 'vibrations', label: 'Quanta of each vibration',
      rows: Array.from({ length: OVERTONES }, (_, i) => `n = ${i + 1}`),
      columns: sides.flatMap((side) => WAYS.map((label) => ({ label, group: heading[side], color: side === 'left' ? LEFT_COLOR : RIGHT_COLOR }))),
      describe: (row, column) => {
        const { side, turn } = at(column);
        return `overtone ${row + 1}${sim.setup.open ? '' : `, running ${side}`}, ${turn === 0 ? 'swinging in a hidden direction' : `turning ${turn === 1 ? 'one' : 'the other'} way`}`;
      },
      get: (row, column) => {
        const { side, turn } = at(column);
        return turn === 0 && sim.setup.dimensions === 4 ? null : sim.count(side, row + 1, turn);
      },
      add: (row, column, by) => {
        const { side, turn } = at(column);
        if (!this.after(sim.add(side, row + 1, turn, by))) return false;
        if (by > 0) this.ctx.did('build');
        return true;
      },
    };
  }

  controls(): ParamGroup[] {
    const { sim, display } = this;
    const show = (id: 'trail' | 'up' | 'spin', label: string, hint?: string): { id: string; label: string; hint?: string; get(): boolean; set(v: boolean): void } => ({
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
            this.after(sim.setOpen(v === 'open'));
            this.ctx.did('open');
            this.bump();
          },
          hint: 'An open string has one wave, which its ends throw back. Closed, it has two.',
        }],
        params: [],
      },
      { id: 'vibrations', title: 'Vibrations', note: 'Press a field: one quantum more. ↺ ↻ turning, ⇅ hidden.', counters: [this.pad()], params: [] },
      {
        id: 'dimensions', title: 'Space and time',
        params: [{
          id: 'dimensions', label: 'Dimensions', symbol: 'D', unit: '', min: DIMENSIONS[0], max: DIMENSIONS[1], step: 1, digits: 2, get: () => sim.setup.dimensions,
          set: (v) => {
            const four = sim.setup.dimensions === 4;
            this.after(sim.setDimensions(v));
            if (four !== (sim.setup.dimensions === 4)) this.bump();
          },
          hint: `Of space and time together. Only with ${CRITICAL} does this theory hold together; superstrings need 10.`,
        }],
      },
      {
        id: 'picture', title: 'Picture',
        toggles: [
          show('trail', 'Veil', 'The surface the string has swept'),
          show('up', 'Time points up (U)', 'Otherwise the height is the hidden direction'),
          show('spin', 'Spin'),
          { id: 'ladder', label: 'Ladder of masses', get: () => this.showLadder, set: (v) => { this.showLadder = v; this.bump(); } },
        ],
        params: [{ id: 'tall', label: 'Length of the veil', symbol: '\\tau', unit: 'T₁', min: TALL[0], max: TALL[1], step: 0.01, digits: 2, get: () => display.tall, set: (v) => { display.tall = v; this.dirty = true; } }],
      },
    ];
  }

  // ------------------------------------------------------------------ formulas and info
  formulas(): FormulaSpec[] {
    const { sim } = this;
    const terms = VIBRATION_TERMS;
    const D = (): string => `\\htmlData{param=dimensions}{${sim.setup.dimensions}}`;
    const sum = (side: 'left' | 'right'): string => {
      const parts = sim.setup.vibrations.filter((v) => v.side === side);
      const by = Array.from({ length: OVERTONES }, (_, i) => [i + 1, parts.filter((v) => v.n === i + 1).reduce((s, v) => s + v.count, 0)] as const).filter(([, n]) => n > 0);
      return by.length === 0 ? '0' : by.map(([n, count]) => `${n}\\cdot ${count}`).join('+') + (by.length > 1 || by[0]![0] !== 1 ? `=${sim.levels()[side === 'left' ? 0 : 1]}` : `=${by[0]![1]}`);
    };
    return [
      {
        id: 'mass', title: 'Mass', terms,
        tex: () => {
          const m = sim.mass2();
          const M = String.raw`\alpha'\,\htmlData{term=M}{M^2}`;
          if (sim.setup.open) return String.raw`${M} = \htmlData{term=N}{N} - \tfrac{${D()}-2}{24} = ${texNum(m!)}`;
          const right = m === null ? String.raw`\quad \htmlData{term=N}{${sim.levels()[0]}}\ne\htmlData{term=Nt}{${sim.levels()[1]}}` : `= ${texNum(m)}`;
          return String.raw`${M} = 2\,(\htmlData{term=N}{N}+\htmlData{term=Nt}{\tilde N}) - \tfrac{${D()}-2}{6} ${right}`;
        },
      },
      {
        id: 'level', title: 'Level', terms,
        tex: () => String.raw`\htmlData{term=N}{N}=\sum n\cdot N_n = ${sum('left')}${sim.setup.open ? '' : String.raw`,\quad \htmlData{term=Nt}{\tilde N} = ${sum('right')}`}`,
      },
      {
        id: 'spin', title: 'Spin', terms,
        tex: () => {
          const of = (turn: 1 | -1): number => sim.setup.vibrations.filter((v) => v.turn === turn).reduce((s, v) => s + v.count, 0);
          return String.raw`\htmlData{term=J}{J} = N_{↺} - N_{↻} = ${of(1)} - ${of(-1)} = ${sim.spin()}`;
        },
      },
    ];
  }

  highlight(): void {}

  info(): InfoContent {
    return VIBRATION_INFO;
  }

  guide(): GuideStep[] {
    return VIBRATION_GUIDE;
  }

  legends(): LegendSpec[] {
    const { open, dimensions } = this.sim.setup;
    return [{
      id: 'marks', title: 'String and veil', kind: 'swatches',
      swatches: [
        { color: PLAIN_COLOR, label: 'the string now' },
        ...(dimensions > 4 ? [{ color: HIDDEN_COLORS[0], label: 'out in the hidden direction' }, { color: HIDDEN_COLORS[1], label: 'out the other way' }] : []),
        ...(this.display.trail ? [{ color: VEIL_COLOR, label: 'where it has been' }] : []),
        { color: LEFT_COLOR, label: open ? 'its wave' : 'wave running left' },
        { color: RIGHT_COLOR, label: open ? 'the wave thrown back' : 'wave running right' },
        ...(this.display.spin ? [{ color: SPIN_COLOR, label: 'spin' }] : []),
      ],
    }];
  }

  diagnostics(): Diagnostic[] {
    const { sim } = this;
    const [N, Nt] = sim.levels();
    const c = sim.checks();
    const m = sim.mass2();
    return [
      { id: 'mass', label: 'α′ · mass²', value: m === null ? 'no particle' : neat(m, 3), detail: 'Exact, for a string that is left alone.' },
      { id: 'levels', label: sim.setup.open ? 'Level' : 'Levels left and right', value: sim.setup.open ? String(N) : `${N} and ${Nt}`, drift: c.levels, limit: 1e-12, driftKind: 'relative', detail: 'The level of each wave, added up along the moving string, against the sum over its quanta.' },
      { id: 'spin', label: 'Spin', value: signed(sim.spin()), drift: c.spin, limit: 1e-12, driftKind: 'relative', detail: 'The angular momentum of the moving string, added up along it, against its quanta that turn.' },
      { id: 'states', label: 'States with this mass', value: m === null ? '–' : many(sim.states()!) },
    ];
  }

  probe(clientX: number, clientY: number): ProbeReading | null {
    const { sim } = this;
    const at = this.view.under(this.camera, clientX, clientY, REACH);
    if (at === null) return null;
    const [x, y, h] = sim.place(at * sim.length());
    const far = (d: number): string => `${neat(d)} √α′`;
    return { title: 'String', rows: [{ label: 'From the middle', value: far(Math.hypot(x, y)) }, { label: 'Hidden direction', value: `${h > 5e-3 ? '+' : ''}${far(Math.abs(h) < 5e-3 ? 0 : h)}` }] };
  }

  // ------------------------------------------------------------------ presets and challenges
  presets(): PresetSpec[] {
    return VIBRATION_PRESET_ORDER.map((id) => ({ id, title: VIBRATION_PRESET_TEXT[id]?.[0] ?? id, description: VIBRATION_PRESET_TEXT[id]?.[1] ?? '' }));
  }

  loadPreset(id: string): void {
    if (this.sim.loadPreset(id)) this.bump();
  }

  startFresh(): void {
    Object.assign(this.display, shown());
    this.showLadder = true;
    this.loadPreset(OPENING);
    this.orbit.reset();
  }

  challenges(): ChallengeSpec[] {
    return VIBRATION_CHALLENGE_ORDER.map((id) => ({ id, ...VIBRATION_CHALLENGE_TEXT[id]! }));
  }

  challengeStatus(): ChallengeStatus {
    return { active: this.sim.challenge, passed: this.sim.passed, progress: this.sim.status().text };
  }

  startChallenge(id: string | null): void {
    if (this.sim.startChallenge(id)) this.bump();
  }

  // ------------------------------------------------------------------ persistence
  serialize(): unknown {
    const { trail, tall, up, spin } = this.display;
    return { ...this.sim.serialize(), view: { trail, tall, up, spin, ladder: this.showLadder } };
  }

  capture(): Promise<unknown> {
    return Promise.resolve({ ...(this.serialize() as object), camera: poseOf(this.camera, this.orbit), run: this.sim.running() });
  }

  deserialize(state: unknown): void {
    const r = this.sim.deserialize(state);
    if (!r.ok) throw new Error(r.reason);
    const s = state as { view?: Record<string, unknown> | null; camera?: unknown; run?: unknown };
    const v = s.view ?? {};
    const plain = shown();
    Object.assign(this.display, {
      trail: v.trail !== false, up: v.up !== false, spin: v.spin !== false, tall: typeof v.tall === 'number' && v.tall >= TALL[0] && v.tall <= TALL[1] ? v.tall : plain.tall,
    });
    this.showLadder = v.ladder !== false;
    if (s.run !== undefined && !this.sim.resume(s.run)) {
      this.sim.reset();
      this.ctx.toast(RUN_UNREADABLE);
    }
    applyPose(this.camera, this.orbit, s.camera);
    this.bump();
  }
}
