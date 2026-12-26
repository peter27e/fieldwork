import type * as THREE from 'three/webgpu';
import type { Wound } from '../../physics/strings/circle';
import { applyPose, poseOf } from '../../render/cameraPose';
import type {
  ChallengeSpec, ChallengeStatus, Diagnostic, FormulaSpec, GuideStep, InfoContent, LegendSpec, PaletteItem, ParamGroup, PresetSpec, ProbeReading, TimeInfo, ToolSpec,
} from '../mode';
import { RUN_UNREADABLE } from '../mode';
import { SceneBase, texNum, type ModeScene, type SceneHost } from '../sceneBase';
import { CIRCLE_CHALLENGE_TEXT, CIRCLE_GUIDE, CIRCLE_INFO, CIRCLE_PRESET_TEXT, CIRCLE_TERMS } from './circleContent';
import { CircleView, type CircleDisplay } from './circleView';
import { MASSLESS_COLOR, PLAIN_COLOR, PUSH_COLOR, WINDING_COLOR } from './colors';
import { GLYPHS } from './glyphs';
import { neat } from './ladderPanel';
import { MassPanel } from './massPanel';
import { CIRCLE_CHALLENGE_ORDER, CIRCLE_PRESET_ORDER, MORE, RHO, WHOLE } from './sim/circleModel';
import { CIRCLE_REGION, CircleSim, STEP, type Which } from './sim/circleSim';
import type { ActionResult } from './sim/common';

const OPENING = 'spiral';
/** Four √α′/c in a second. */
const STEPS_PER_SECOND = 4 / STEP;
/** The pointer takes a rung within so many CSS pixels. */
const REACH = 7;
/** Dragging a tube this far (CSS pixels) makes it wider by the factor e. */
const DRAG = 170;
/** A drag stays at R = √α′ within this distance of ln ρ. */
const SNAP = 0.03;
/** States of a rung named in the reading. */
const NAMED = 4;

const shown = (): Pick<CircleDisplay, 'rungs' | 'parts'> => ({ rungs: true, parts: true });

/** A string round a hidden circle and round its partner: adapts `CircleSim` to pointer and shared interface. */
export class CircleScene extends SceneBase implements ModeScene {
  readonly sim: CircleSim;
  private readonly view: CircleView;
  private readonly panel: MassPanel;
  private readonly display: CircleDisplay = { ...shown(), hover: null };
  private showPanel = true;
  private dirty = true;
  /** The tube that is held: where the drag began, and ln ρ then. */
  private grab: { side: Which; x: number; ln: number } | null = null;

  protected override readonly aside = 0.05;

  constructor(host: SceneHost) {
    super(host, [0, 4.1, 13.2], [0, 0.1, 0]);
    this.sim = new CircleSim(CIRCLE_REGION, { passed: (id) => host.onPassed(id, CIRCLE_CHALLENGE_TEXT[id]?.title ?? id) });
    for (const id of CIRCLE_CHALLENGE_ORDER) if (host.passed.has(id)) this.sim.passed.add(id);
    this.view = new CircleView(host.ctx.overlay, this.sim.region);
    this.panel = new MassPanel(host.ctx.overlay, {
      drag: (rho) => this.radius(rho),
      end: () => this.changed(),
    });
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

  private radius(rho: number): void {
    if (rho !== this.sim.setup.rho) this.after(this.sim.set({ rho }));
  }

  /** The radius has been dragged to where it is. */
  private changed(): void {
    this.ctx.commit('Change the circle');
    this.ctx.did('move');
    if (this.sim.setup.rho === 1) this.ctx.did('tip');
  }

  // ------------------------------------------------------------------ time
  time(): TimeInfo {
    return { dt: STEP, stepsPerSecond: STEPS_PER_SECOND, reversible: true, reverseNote: '', formatTime: (t) => `t = ${t.toFixed(1)} √α′/c` };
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
    view.sync(sim, display, (this.ctx.backwards() ? 1 : -1) * (1 - alpha), camera);
    this.panel.visible = this.showPanel;
    if (this.showPanel) this.panel.draw(sim);
    view.updateLabels(camera);
    this.dirty = false;
    this.ctx.post.render(this.scene, camera);
  }

  resize(width: number, height: number): void {
    this.resizeCamera(width, height);
    this.view.resize(width, height);
  }

  settled(): boolean {
    return !this.dirty && this.view.settled;
  }

  // ------------------------------------------------------------------ pointer: a press on a rung takes its state, a tube is dragged wider or narrower
  private rungUnder(ray: THREE.Ray): number | null {
    return this.display.rungs ? this.view.rungAt(this.sim, this.camera, ray, REACH) : null;
  }

  protected onDown(ray: THREE.Ray, e: PointerEvent): boolean {
    const rung = this.rungUnder(ray);
    if (rung !== null) {
      if (this.after(this.sim.pick(rung))) {
        this.bump();
        this.ctx.commit('Take a state of the ladder');
        this.ctx.did('object');
      }
      return true;
    }
    const side = this.view.tubeAt(ray);
    if (side === null) return false;
    this.grab = { side, x: e.clientX, ln: Math.log(this.sim.setup.rho) };
    this.ctx.canvas.style.cursor = 'ew-resize';
    return true;
  }

  protected onDrag(_ray: THREE.Ray, e: PointerEvent): void {
    if (!this.grab) return;
    const { side, x, ln } = this.grab;
    // to the right makes the held tube wider, and its partner narrower
    const next = ln + ((side === 0 ? 1 : -1) * (e.clientX - x)) / DRAG;
    this.radius(Math.abs(next) < SNAP ? 1 : Number(Math.exp(next).toPrecision(3)));
  }

  protected onRelease(): void {
    if (this.grab && Math.log(this.sim.setup.rho) !== this.grab.ln) this.changed();
    this.grab = null;
    this.ctx.canvas.style.cursor = '';
  }

  protected override onHover(ray: THREE.Ray | null): void {
    const rung = ray && this.rungUnder(ray);
    if (rung !== this.display.hover) {
      this.display.hover = rung;
      this.dirty = true;
    }
    this.ctx.canvas.style.cursor = rung !== null ? 'pointer' : ray && this.view.tubeAt(ray) !== null ? 'ew-resize' : '';
  }

  tools(): ToolSpec[] {
    return [{ id: 'swap', label: 'Change sides (T)', glyph: GLYPHS.swap, hint: 'The partner becomes the circle: R → α′/R, momentum and winding change places', action: true }];
  }

  tool(): string {
    return '';
  }

  setTool(id: string): void {
    if (id !== 'swap') return;
    this.sim.swap();
    this.sim.judge();
    this.ctx.commit('Change sides');
    this.ctx.did('view');
    this.bump();
  }

  onKey(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== 't') return false;
    if (!e.repeat) this.setTool('swap');
    return true;
  }

  palette(): PaletteItem[] {
    return [];
  }

  place(): void {}
  edit(): void {}

  // ------------------------------------------------------------------ controls
  controls(): ParamGroup[] {
    const { sim, display } = this;
    const whole = (id: 'n' | 'w' | 'more', label: string, symbol: string, min: number, max: number, hint: string): ParamGroup['params'][number] => ({
      id, label, symbol, unit: '', min, max, step: 1, digits: 1, get: () => sim.setup[id], hint,
      set: (v) => {
        this.after(sim.set({ [id]: v }));
        this.ctx.did('build');
      },
    });
    const show = (id: 'rungs' | 'parts', label: string, hint: string): { id: string; label: string; hint: string; get(): boolean; set(v: boolean): void } => ({
      id, label, hint, get: () => display[id], set: (v) => {
        display[id] = v;
        this.bump();
      },
    });
    return [
      {
        id: 'circle', title: 'Hidden circle',
        params: [{
          id: 'rho', label: 'Radius', symbol: 'R', unit: '√α′', min: RHO[0], max: RHO[1], scale: 'log', digits: 3, get: () => sim.setup.rho,
          set: (v) => {
            this.radius(v);
            if (v === 1) this.ctx.did('tip');
          },
          hint: 'In lengths of a string. The partner has the radius α′/R.',
        }],
      },
      {
        id: 'state', title: 'String',
        params: [
          whole('n', 'Momentum', 'n', -WHOLE, WHOLE, 'Round the circle, in whole steps of 1/R, because the wave has to fit onto the circle.'),
          whole('w', 'Winding', 'w', -WHOLE, WHOLE, 'How often the string goes round the circle, one way or the other.'),
          whole('more', 'Further vibrations', 'k', 0, MORE, 'Pairs of quanta, one on each wave. What momentum and winding ask for comes on top.'),
        ],
      },
      {
        id: 'picture', title: 'Picture',
        toggles: [
          show('rungs', 'Ladder of masses', 'A rung for every mass there is with this circle'),
          show('parts', 'What the mass is made of', 'The columns in the tubes'),
          { id: 'panel', label: 'Masses at every radius', get: () => this.showPanel, set: (v) => { this.showPanel = v; this.bump(); } },
        ],
        params: [],
      },
    ];
  }

  // ------------------------------------------------------------------ formulas and info
  formulas(): FormulaSpec[] {
    const { sim } = this;
    const terms = CIRCLE_TERMS;
    const rho = (): string => `\\htmlData{param=rho}{${texNum(sim.setup.rho)}}`;
    const live = (id: 'n' | 'w'): string => `\\htmlData{param=${id}}{${sim.setup[id]}}`;
    return [
      {
        id: 'mass', title: 'Mass', terms,
        tex: () => {
          const { N, Nt } = sim.state(0);
          const term = (id: string, x: string): string => `\\htmlData{term=${id}}{${x}}`;
          return String.raw`\alpha' ${term('M', 'M^2')} = ${term('momentum', String.raw`\left(\tfrac{${live('n')}}{${rho()}}\right)^2`)} + ${term('winding', String.raw`(${live('w')}\cdot ${rho()})^2`)} + ${term('vibration', String.raw`2\,(${N}+${Nt}-2)`)} = ${texNum(sim.mass2())}`;
        },
      },
      {
        id: 'condition', title: 'It must not slide along itself', terms,
        tex: () => {
          const { n, w, N, Nt } = sim.state(0);
          return String.raw`\htmlData{term=N}{N}-\htmlData{term=Nt}{\tilde N} = n\cdot w:\quad ${N}-${Nt} = ${n}\cdot ${w < 0 ? `(${w})` : w}`;
        },
      },
      {
        id: 'partner', title: 'The partner', terms,
        tex: () => {
          const { n, w } = sim.state(1);
          return String.raw`\tilde R=\frac{\alpha'}{R} = ${texNum(sim.radius(1))}\,\sqrt{\alpha'},\quad \tilde n=w=${n},\quad \tilde w=n=${w}`;
        },
      },
    ];
  }

  highlight(): void {}

  info(): InfoContent {
    return CIRCLE_INFO;
  }

  guide(): GuideStep[] {
    return CIRCLE_GUIDE;
  }

  legends(): LegendSpec[] {
    return [{
      id: 'marks', title: 'Energy of the string', kind: 'swatches',
      swatches: [
        { color: PUSH_COLOR, label: 'momentum round the circle' },
        { color: WINDING_COLOR, label: 'winding' },
        { color: PLAIN_COLOR, label: 'vibration' },
        ...(this.display.rungs || this.showPanel ? [{ color: MASSLESS_COLOR, label: 'no mass' }] : []),
      ],
    }];
  }

  diagnostics(): Diagnostic[] {
    const { sim } = this;
    const c = sim.checks();
    const [a, b] = [sim.speed(0), sim.speed(1)];
    return [
      { id: 'mass', label: 'α′ · mass²', value: neat(sim.mass2(), 3), detail: 'Exact, for a string that is left alone.' },
      { id: 'ladders', label: 'Masses on both sides', value: `${sim.rungs().length} rungs`, drift: c.ladders, limit: 1e-12, driftKind: 'relative', detail: 'The largest difference between the masses with the circle and with its partner, over all states of the ladder.' },
      { id: 'energy', label: 'Energy', value: `${neat(sim.energy(), 3)} /√α′`, drift: c.energy, limit: 1e-12, driftKind: 'relative', detail: 'Added up along the moving string, against the sum of its parts. Without the −4 that only the quantum theory knows.' },
      { id: 'slide', label: 'Sliding along itself', value: 'none', drift: c.slide, limit: 1e-12, driftKind: 'relative', detail: 'Added up along the moving string. It has to be zero, and that is what N − Ñ = n·w says.' },
      { id: 'speed', label: 'Speed round the tubes', value: `${neat(a)} c and ${neat(b)} c` },
    ];
  }

  probe(clientX: number, clientY: number): ProbeReading | null {
    const { sim } = this;
    const ray = this.rayAt(clientX, clientY);
    const rung = this.rungUnder(ray);
    if (rung !== null) {
      const { mass2, states } = sim.rungs()[rung]!;
      const name = (s: Wound): string => `n = ${neat(s.n)}, w = ${neat(s.w)}`;
      const own = [...new Set(states.map(name))];
      return { title: `α′M² = ${neat(mass2, 3)}`, rows: [...own.slice(0, NAMED).map((value, i) => ({ label: i === 0 ? 'A string with' : 'or', value })), ...(own.length > NAMED ? [{ label: 'and', value: `${own.length - NAMED} more` }] : [])] };
    }
    const side = this.view.tubeAt(ray);
    if (side === null) return null;
    const R = sim.radius(side);
    return { title: side === 0 ? 'Circle' : 'Partner', rows: [{ label: 'Radius', value: `${neat(R)} √α′` }, { label: 'Once round', value: `${neat(2 * Math.PI * R)} √α′` }] };
  }

  // ------------------------------------------------------------------ presets and challenges
  presets(): PresetSpec[] {
    return CIRCLE_PRESET_ORDER.map((id) => ({ id, title: CIRCLE_PRESET_TEXT[id]?.[0] ?? id, description: CIRCLE_PRESET_TEXT[id]?.[1] ?? '' }));
  }

  loadPreset(id: string): void {
    if (this.sim.loadPreset(id)) this.bump();
  }

  startFresh(): void {
    Object.assign(this.display, shown());
    this.showPanel = true;
    this.loadPreset(OPENING);
    this.orbit.reset();
  }

  challenges(): ChallengeSpec[] {
    return CIRCLE_CHALLENGE_ORDER.map((id) => ({ id, ...CIRCLE_CHALLENGE_TEXT[id]! }));
  }

  challengeStatus(): ChallengeStatus {
    return { active: this.sim.challenge, passed: this.sim.passed, progress: this.sim.status().text };
  }

  startChallenge(id: string | null): void {
    if (this.sim.startChallenge(id)) this.bump();
  }

  // ------------------------------------------------------------------ persistence
  serialize(): unknown {
    const { rungs, parts } = this.display;
    return { ...this.sim.serialize(), view: { rungs, parts, panel: this.showPanel } };
  }

  capture(): Promise<unknown> {
    return Promise.resolve({ ...(this.serialize() as object), camera: poseOf(this.camera, this.orbit), run: this.sim.running() });
  }

  deserialize(state: unknown): void {
    const r = this.sim.deserialize(state);
    if (!r.ok) throw new Error(r.reason);
    const s = state as { view?: Record<string, unknown> | null; camera?: unknown; run?: unknown };
    const v = s.view ?? {};
    Object.assign(this.display, { rungs: v.rungs !== false, parts: v.parts !== false });
    this.showPanel = v.panel !== false;
    if (s.run !== undefined && !this.sim.resume(s.run)) {
      this.sim.reset();
      this.ctx.toast(RUN_UNREADABLE);
    }
    applyPose(this.camera, this.orbit, s.camera);
    this.bump();
  }
}
