import type * as THREE from 'three/webgpu';
import type { QualityState } from '../../app/quality';
import { fmt } from '../../physics/core/format';
import { hydrogenEnergy, type Component } from '../../physics/quantum/hydrogen';
import { ATOMIC_TIME_FS, BOHR_NM, HARTREE_EV, wavelengthNm } from '../../physics/quantum/units';
import { applyPose, poseOf } from '../../render/cameraPose';
import type {
  ActionSpec, ChallengeSpec, ChallengeStatus, Diagnostic, FormulaSpec, GuideStep, InfoContent, LegendSpec, PaletteItem, ParamGroup, PresetSpec, ProbeReading, TimeInfo,
  ToolSpec,
} from '../mode';
import { RUN_UNREADABLE } from '../mode';
import { ATOM_CHALLENGE_HINT, ATOM_GUIDE, ATOM_INFO, ATOM_PRESET_TEXT, ATOM_TERMS } from './atomContent';
import { AtomView, type AtomDetail, type AtomDisplay } from './atomView';
import { HIT_COLOR, LAUNCH_COLOR } from './colors';
import { GLYPHS } from './glyphs';
import { SceneBase, texNum, type QuantumScene, type SceneHost } from './sceneBase';
import {
  ATOM_CHALLENGES, ATOM_CHALLENGE_ORDER, ATOM_PRESETS, ATOM_PRESET_ORDER, ATOM_STEPS_PER_SECOND, LETTERS, MAX_COMPONENTS, stateName,
} from './sim/atomModel';
import { ATOM_REGION, AtomSim } from './sim/atomSim';
import type { ActionResult } from './sim/waveSim';

const OPENING = 'beat';

const DEFAULTS: AtomDisplay = { gamma: 0.5, glow: 5, phase: true, mean: true, cut: null };

function displayFrom(x: unknown): AtomDisplay {
  const s = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const within = (v: unknown, lo: number, hi: number, otherwise: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : otherwise);
  const c = s.cut as { angle?: unknown; offset?: unknown } | null | undefined;
  return {
    gamma: within(s.gamma, 0.2, 1, DEFAULTS.gamma),
    glow: within(s.glow, 0.5, 20, DEFAULTS.glow),
    phase: typeof s.phase === 'boolean' ? s.phase : true,
    mean: typeof s.mean === 'boolean' ? s.mean : true,
    cut: c && typeof c === 'object' ? { angle: within(c.angle, -10, 10, 0), offset: within(c.offset, -1, 1, 0) } : null,
  };
}

/** Points per line of sight and resolution of the cloud. Only the grain of the picture depends on them. */
export const atomDetail = (q: QualityState): AtomDetail => ({ steps: q.simScale <= 0.5 ? 40 : q.simScale < 1 ? 64 : q.simScale < 2 ? 96 : 128, fraction: 0.5 });

/** ψ as a sum: two terms to a line, or the panel would cut it off. */
const lines = (terms: string[]): string => {
  if (terms.length <= 2) return String.raw`\psi = ` + terms.join(' + ');
  const rows: string[] = [];
  for (let i = 0; i < terms.length; i += 2) rows.push((i === 0 ? String.raw`\psi ={}&` : String.raw`&{}+`) + terms.slice(i, i + 2).join(' + '));
  return String.raw`\begin{aligned}${rows.join(String.raw`\\`)}\end{aligned}`;
};

/** The atoms on screen: adapts `AtomSim` to the shared interface. */
export class AtomScene extends SceneBase implements QuantumScene {
  readonly sim: AtomSim;
  private readonly view: AtomView;
  private display: AtomDisplay = { ...DEFAULTS };
  private dirty = true;
  private ahead = 0;
  private lastFrame = performance.now();
  private check: { at: number; revision: number; step: number; norm: number; off: number } | null = null;

  constructor(host: SceneHost) {
    super(host, [9.5, 14, 20.5], [0, -0.6, 0]);
    this.orbit.minDistance = 0.5;
    this.sim = new AtomSim(ATOM_REGION, crypto.getRandomValues(new Uint32Array(1))[0]!, {
      passed: (id) => host.onPassed(id, ATOM_CHALLENGES[id]?.title ?? id),
    });
    for (const id of ATOM_CHALLENGE_ORDER) if (host.passed.has(id)) this.sim.passed.add(id);
    this.view = new AtomView({ overlay: host.ctx.overlay }, this.sim.region);
    this.scene.add(this.view.root);
    const { quality } = host.ctx;
    const detail = (): void => this.view.setDetail(atomDetail(quality.peek()));
    detail();
    this.disposers.push(quality.subscribe(detail));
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

  /** Report a refused change; true if it was accepted. */
  private done(r: ActionResult): boolean {
    this.dirty = true;
    if (!r.ok) this.ctx.toast(r.reason);
    return r.ok;
  }

  // ------------------------------------------------------------------ time
  time(): TimeInfo {
    return {
      dt: 1,
      stepsPerSecond: ATOM_STEPS_PER_SECOND,
      reversible: true,
      reverseNote: '',
      formatTime: (t) => `t = ${(t * this.sim.dt * ATOMIC_TIME_FS).toFixed(3)} fs`,
    };
  }

  /** In steps: how long a step is depends on the mixture. */
  simTime(): number {
    return this.sim.stepIndex;
  }

  step(dt: number): void {
    this.sim.step(dt >= 0 ? 1 : -1);
  }

  reset(): void {
    this.sim.reset();
    this.dirty = true;
  }

  render(alpha: number): void {
    const now = performance.now();
    this.ahead = alpha === 1 ? 0 : alpha;
    this.view.sync(this.sim, this.display, this.ahead, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.dirty = false;
    this.orbit.update();
    this.camera.updateMatrixWorld();
    this.view.updateLabels(this.camera);
    const { post, renderer } = this.ctx;
    this.view.prerender(renderer, this.camera, post.redirect ?? post.size);
    post.render(this.scene, this.camera);
  }

  resize(width: number, height: number): void {
    this.resizeCamera(width, height);
    this.view.resize(width, height);
  }

  settled(): boolean {
    return !this.dirty && this.view.settled(this.sim);
  }

  // ------------------------------------------------------------------ tools and pointer
  protected onDown(): boolean {
    return false; // the pointer only turns the view
  }

  protected onDrag(): void {}

  protected onRelease(): void {}

  tools(): ToolSpec[] {
    return [
      { id: 'cut', label: 'Cut open (C)', glyph: GLYPHS.cut, hint: 'Take away the side facing you' },
      { id: 'measure', label: 'Measure energy (X)', glyph: GLYPHS.measure, hint: 'One level comes out, by chance', action: true },
      { id: 'repeat', label: '100 looks (N)', glyph: GLYPHS.repeat, hint: 'A hundred atoms prepared alike, one dot each', action: true },
    ];
  }

  tool(): string {
    return this.display.cut ? 'cut' : '';
  }

  setTool(id: string): void {
    if (id === 'cut') this.toggleCut();
    else if (id === 'measure') this.measure();
    else if (id === 'repeat') this.repeat(100);
  }

  onKey(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const id = { x: 'measure', n: 'repeat', c: 'cut' }[e.key.toLowerCase()];
    if (id) this.setTool(id);
    return id !== undefined;
  }

  private toggleCut(): void {
    const d = this.camera.position.clone().sub(this.orbit.target);
    this.display.cut = this.display.cut ? null : { angle: Math.atan2(-d.z, d.x), offset: 0 };
    this.bump();
    this.ctx.commit(this.display.cut ? 'Cut open' : 'Close the cut');
    this.ctx.did('object');
  }

  private measure(): void {
    const n = this.sim.measureEnergy();
    this.ctx.toast(`Energy found: ${fmt(hydrogenEnergy(n) * HARTREE_EV, 4)} eV (n = ${n})`);
    this.ctx.did('measure');
    this.bump();
  }

  private repeat(count: number): void {
    if (!this.done(this.sim.repeat(count))) return;
    this.ctx.did('repeat');
  }

  palette(): PaletteItem[] {
    return [];
  }

  place(): void {}

  edit(): void {}

  // ------------------------------------------------------------------ controls
  controls(): ParamGroup[] {
    const { sim } = this;
    const add: ActionSpec[] = sim.components.length < MAX_COMPONENTS
      ? [{
          id: 'add-state', label: 'Add a state',
          run: () => {
            if (!this.done(sim.addState())) return;
            this.bump();
            this.ctx.commit('Add a state');
          },
        }]
      : [];
    return [...sim.components.map((_, i) => this.stateGroup(i, i === sim.components.length - 1 ? add : [])), this.detectorGroup(), this.pictureGroup()];
  }

  private stateGroup(i: number, extra: ActionSpec[]): ParamGroup {
    const { sim } = this;
    const c = (): Component => sim.components[i] ?? { n: 1, l: 0, m: 0, re: 1, im: 0 };
    const many = sim.components.length > 1;
    const set = (r: ActionResult): void => {
      if (this.done(r)) this.ctx.did('number');
    };
    /** The ranges of l and m follow from n and l, so the panel is built anew. */
    const quantum = (q: Parameters<AtomSim['setState']>[1]): void => {
      const before = JSON.stringify(sim.components[i]);
      set(sim.setState(i, q));
      if (JSON.stringify(sim.components[i]) !== before) this.bump();
    };
    const { n, l } = c();
    const energy = hydrogenEnergy(n) * HARTREE_EV;
    return {
      id: `state-${i}`,
      title: many ? `State ${i + 1}` : 'State',
      note: `${stateName(c())}: energy ${fmt(energy, 4)} eV`, // titles are set in capitals, and 2P is not 2p
      choices: [
        { id: `n-${i}`, label: 'n', options: [1, 2, 3, 4, 5, 6, 7].map((v) => ({ value: String(v), label: String(v) })), get: () => String(c().n), set: (v) => quantum({ n: Number(v) }) },
        ...(n > 1
          ? [{ id: `l-${i}`, label: 'l', options: LETTERS.slice(0, n).map((s, v) => ({ value: String(v), label: s })), get: () => String(c().l), set: (v: string) => quantum({ l: Number(v) }) }]
          : []),
      ],
      actions: [
        ...(many
          ? [{
              id: `remove-${i}`, label: 'Remove',
              run: () => {
                if (!this.done(sim.removeState(i))) return;
                this.bump();
                this.ctx.commit('Remove a state');
              },
            }]
          : []),
        ...extra,
      ],
      params: [
        ...(l > 0
          ? [{ id: `m-${i}`, label: 'Turning about z', symbol: 'm', unit: '', min: -l, max: l, step: 1, digits: 1, get: () => c().m, set: (v: number) => { if (Math.round(v) !== c().m) set(sim.setState(i, { m: Math.round(v) })); } }] // nothing in the panel depends on m, and building it anew would end the drag
          : []),
        ...(many
          ? [
              { id: `share-${i}`, label: 'Share', symbol: `|c_${i + 1}|^2`, unit: '%', min: 1, max: 99, step: 1, digits: 3, get: () => 100 * (c().re ** 2 + c().im ** 2), set: (v: number) => set(sim.setShare(i, v / 100)) },
              { id: `phase-${i}`, label: 'Phase at the start', symbol: '\\varphi', unit: '°', min: -180, max: 180, step: 1, digits: 3, get: () => (Math.atan2(c().im, c().re) * 180) / Math.PI, set: (v: number) => set(sim.setPhase(i, v)) },
            ]
          : []),
      ],
    };
  }

  private detectorGroup(): ParamGroup {
    return {
      id: 'detector',
      title: 'Measuring',
      note: 'Every dot is a new atom, prepared in the same way and looked at once after the same time.',
      params: [],
      actions: [
        { id: 'measure', label: 'Measure energy (X)', run: () => this.measure() },
        { id: 'repeat-100', label: '100 looks (N)', run: () => this.repeat(100) },
        { id: 'repeat-1000', label: '1000 looks', run: () => this.repeat(1000) },
        {
          id: 'clear-hits', label: 'Clear the dots',
          run: () => {
            this.sim.clearHits();
            this.dirty = true;
          },
        },
      ],
    };
  }

  private pictureGroup(): ParamGroup {
    const d = this.display;
    const number = (v: 'gamma' | 'glow') => ({ get: () => this.display[v], set: (x: number) => { this.display[v] = x; this.dirty = true; } });
    const flag = (v: 'phase' | 'mean') => ({ get: () => this.display[v], set: (x: boolean) => { this.display[v] = x; this.bump(); } });
    return {
      id: 'picture',
      title: 'Picture',
      toggles: [
        { id: 'cut', label: 'Cut open (C)', get: () => this.display.cut !== null, set: () => this.toggleCut() },
        { id: 'phase', label: 'Show the phase as colour', ...flag('phase') },
        { id: 'mean', label: 'Show the mean position', ...flag('mean') },
      ],
      params: [
        ...(d.cut
          ? [{ id: 'cut-offset', label: 'Place of the cut', symbol: 'd', unit: 'R', min: -1, max: 1, step: 0.01, digits: 2, get: () => this.display.cut?.offset ?? 0, set: (v: number) => { if (this.display.cut) this.display.cut.offset = v; this.dirty = true; }, hint: '0 goes through the nucleus, 1 is the border of the picture' }]
          : []),
        { id: 'glow', label: 'Density of the cloud', symbol: 'g', unit: '', min: 0.5, max: 20, scale: 'log' as const, digits: 3, ...number('glow') },
        { id: 'gamma', label: 'Brightness curve', symbol: '\\gamma', unit: '', min: 0.2, max: 1, step: 0.05, digits: 3, ...number('gamma'), hint: 'Brightness is |ψ|² to this power. 1: in proportion; smaller: thin parts show.' },
      ],
    };
  }

  // ------------------------------------------------------------------ formulas, info
  formulas(): FormulaSpec[] {
    const { sim } = this;
    const terms = ATOM_TERMS;
    const cs = sim.components;
    const name = (c: Component): string => `\\psi_{${c.n}${c.l}${c.m}}`;
    const out: FormulaSpec[] = [
      {
        id: 'mixture', title: cs.length > 1 ? 'The mixture' : 'The state', terms,
        tex: () => (sim.components.length > 1
          ? lines(sim.components.map((c) => String.raw`\htmlData{term=share}{${texNum(Math.hypot(c.re, c.im), 2)}}\,\htmlData{term=turn}{e^{-\mathrm iE_${c.n}t/\hbar${phaseTex(c)}}}\,\htmlData{term=state}{${name(c)}}`))
          : String.raw`\psi = \htmlData{term=turn}{e^{-\mathrm iE_${cs[0]!.n}t/\hbar}}\,\htmlData{term=state}{${name(cs[0]!)}}`),
      },
      {
        id: 'levels', title: 'Energy', terms,
        tex: () => String.raw`\htmlData{term=level}{E_n = -\frac{13.6\,\text{eV}}{n^2}}` + (sim.components.length === 1 ? String.raw` = ${texNum(hydrogenEnergy(sim.components[0]!.n) * HARTREE_EV)}\,\text{eV}` : ''),
      },
    ];
    const main = this.mainBeat();
    if (main) {
      const eV = (hydrogenEnergy(main.high) - hydrogenEnergy(main.low)) * HARTREE_EV;
      out.push({
        id: 'beat', title: `The beat of n = ${main.low} with n = ${main.high}`, terms,
        tex: () => String.raw`\htmlData{term=beat}{T} = \frac{2\pi\hbar}{E_{${main.high}}-E_{${main.low}}} = \frac{h}{${texNum(eV)}\,\text{eV}} \approx ${texNum(main.period * ATOMIC_TIME_FS)}\,\text{fs}`,
      });
    }
    return out;
  }

  /** The beat that swings most, or the fastest one if none does. */
  private mainBeat(): ReturnType<AtomSim['beats']>[number] | null {
    return [...this.sim.beats()].sort((a, b) => b.swing - a.swing || a.period - b.period)[0] ?? null;
  }

  highlight(): void {}

  info(): InfoContent {
    return ATOM_INFO;
  }

  guide(): GuideStep[] {
    return ATOM_GUIDE;
  }

  legends(): LegendSpec[] {
    const out: LegendSpec[] = [];
    if (this.display.phase) out.push({ id: 'phase', title: 'Colour: phase of ψ', kind: 'cyclic', min: 0, max: 360, unit: '°' });
    const swatches: { color: string; label: string }[] = [];
    if (this.display.mean) swatches.push({ color: LAUNCH_COLOR, label: 'mean position and its path' });
    if (this.sim.hits.length) swatches.push({ color: HIT_COLOR, label: 'found here (one dot per atom)' });
    if (swatches.length) out.push({ id: 'marks', title: 'In the atom', kind: 'swatches', swatches });
    return out;
  }

  diagnostics(): Diagnostic[] {
    const { sim } = this;
    const now = performance.now();
    // the sums over space take 1 to 3 ms: four times a second is plenty
    if (!this.check || this.check.revision !== sim.revision || (this.check.step !== sim.stepIndex && now - this.check.at > 250)) {
      const { norm, mean } = sim.integrate();
      const want = sim.mean();
      this.check = { at: now, revision: sim.revision, step: sim.stepIndex, norm, off: Math.hypot(mean[0] - want[0], mean[1] - want[1], mean[2] - want[2]) };
    }
    const mean = sim.mean();
    const size = Math.hypot(...mean);
    const levels = sim.levels();
    const out: Diagnostic[] = [
      { id: 'probability', label: 'Total probability', value: fmt(this.check.norm, 6), drift: this.check.norm - 1, limit: 1e-9, driftKind: 'absolute', detail: '|ψ|² added up over 37 000 points of space right now, minus 1. The limit is the error of the sum.' },
      { id: 'energy', label: levels.length > 1 ? 'Mean energy' : 'Energy', value: `${fmt(sim.energy() * HARTREE_EV, 4)} eV`, detail: levels.map((l) => `n = ${l.n}: ${(100 * l.share).toFixed(1)} %`).join(', ') },
      { id: 'mean', label: 'Mean position |⟨r⟩|', value: `${fmt(size * BOHR_NM, 3)} nm`, drift: this.check.off / sim.extent(), limit: 1e-9, driftKind: 'relative', detail: 'From the formula for the dipole. Checked against r·|ψ|² added up over space; the difference is relative to the size of the picture.' },
    ];
    for (const b of sim.level === null ? sim.beats() : []) {
      const nm = wavelengthNm(hydrogenEnergy(b.high) - hydrogenEnergy(b.low));
      out.push({
        id: `beat-${b.low}-${b.high}`,
        label: `Beat ${b.low} ↔ ${b.high}`,
        value: `${fmt(b.period * ATOMIC_TIME_FS, 3)} fs · ${b.swing > 1e-6 ? `light of ${nm < 1000 ? nm.toFixed(1) : nm.toFixed(0)} nm` : 'no light'}`,
        detail: b.swing > 1e-6 ? `The mean position swings by ${fmt(b.swing * BOHR_NM, 3)} nm at this beat.` : 'The cloud changes, but its mean position does not swing at this beat (the selection rules forbid it).',
      });
    }
    if (sim.level !== null) out.push({ id: 'level', label: 'Energy measured', value: `n = ${sim.level}`, detail: 'Only the states of this level are left. R prepares the mixture again.' });
    out.push({ id: 'hits', label: 'Dots', value: sim.hits.length.toLocaleString('en') });
    out.push({ id: 'full', label: 'Full brightness from', value: `${fmt(sim.exposure() / BOHR_NM ** 3, 3)} /nm³`, detail: 'The value of |ψ|² that is drawn at full brightness.' });
    return out;
  }

  /** A line of sight crosses the whole cloud, so there is no single value to show under the pointer. */
  probe(): ProbeReading | null {
    return null;
  }

  // ------------------------------------------------------------------ presets and challenges
  presets(): PresetSpec[] {
    return ATOM_PRESET_ORDER.map((id) => ({ id, title: ATOM_PRESETS[id]!.title, description: ATOM_PRESET_TEXT[id] ?? '' }));
  }

  loadPreset(id: string): void {
    if (!this.sim.loadPreset(id)) return;
    this.display = { ...DEFAULTS };
    this.bump();
  }

  startFresh(): void {
    this.loadPreset(OPENING);
    this.orbit.reset();
  }

  challenges(): ChallengeSpec[] {
    return ATOM_CHALLENGE_ORDER.map((id) => ({ id, title: ATOM_CHALLENGES[id]!.title, goal: ATOM_CHALLENGES[id]!.goal, hint: ATOM_CHALLENGE_HINT[id] ?? '' }));
  }

  challengeStatus(): ChallengeStatus {
    return { active: this.sim.challenge, passed: this.sim.passed, progress: this.sim.status().text };
  }

  startChallenge(id: string | null): void {
    if (this.sim.startChallenge(id)) this.bump();
  }

  // ------------------------------------------------------------------ persistence
  serialize(): unknown {
    return structuredClone({ ...this.sim.serialize(), view: this.display });
  }

  capture(): Promise<unknown> {
    return Promise.resolve({ ...(this.serialize() as object), camera: poseOf(this.camera, this.orbit), run: this.sim.running() });
  }

  deserialize(state: unknown): void {
    const r = this.sim.deserialize(state);
    if (!r.ok) throw new Error(r.reason);
    const s = state as { view?: unknown; camera?: unknown; run?: unknown };
    this.display = displayFrom(s.view);
    applyPose(this.camera, this.orbit, s.camera);
    if (s.run !== undefined && !this.sim.resume(s.run)) {
      this.sim.reset();
      this.ctx.toast(RUN_UNREADABLE);
    }
    this.bump();
  }

  protected override onHover(ray: THREE.Ray | null): void {
    void ray;
  }
}

/** The phase a state starts with, as a part of the exponent. */
function phaseTex(c: Component): string {
  const deg = Math.round((Math.atan2(c.im, c.re) * 180) / Math.PI);
  return deg === 0 ? '' : `${deg > 0 ? '+' : '-'}\\mathrm i\\,${Math.abs(deg)}^\\circ`;
}
