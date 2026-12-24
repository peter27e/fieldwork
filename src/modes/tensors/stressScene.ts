import type * as THREE from 'three/webgpu';
import { fmt } from '../../physics/core/format';
import { identity3 } from '../../physics/matrices/mat3';
import { invariants, matToSym, symToMat } from '../../physics/tensors/symmetric';
import { distance, normalize, type Vec3 } from '../../physics/core/vec3';
import { applyPose, poseOf } from '../../render/cameraPose';
import type {
  ChallengeSpec, ChallengeStatus, Diagnostic, FormulaSpec, GuideStep, InfoContent, LegendSpec, PaletteItem, ParamGroup, ParamSpec, PresetSpec, ProbeReading, TimeInfo, ToolSpec,
} from '../mode';
import { RUN_UNREADABLE } from '../mode';
import { SceneBase, texNum, type ModeScene, type SceneHost } from '../sceneBase';
import { AXIS_NAMES, snapped } from './axesHandle';
import { AXIS_COLORS, MAIN_COLOR, OBJECT_COLOR, PULL_COLOR, PUSH_COLOR, SHEAR_COLOR } from './colors';
import { GLYPHS } from './glyphs';
import { MohrPanel } from './mohrPanel';
import { axisOf } from './sim/common';
import {
  MATERIALS, MATERIAL_ORDER, MAX_TURN, STRESS_CHALLENGES, STRESS_CHALLENGE_ORDER, STRESS_DT, STRESS_PRESETS, STRESS_PRESET_ORDER, STRESS_STEPS_PER_SECOND, type Turning,
} from './sim/stressModel';
import { STRESS_REGION, StressSim } from './sim/stressSim';
import { STRESS_CHALLENGE_HINT, STRESS_GUIDE, STRESS_INFO, STRESS_PRESET_TEXT, STRESS_TERMS } from './stressContent';
import { StressView, type StressDisplay, type StressHandle } from './stressView';

const OPENING = 'pull';

/** The block under stress on screen: adapts `StressSim` to pointer and shared interface. */
/** Fine step of the cells: a tenth of a round number near 2 % of what the material bears, so that a hand's width of dragging goes from nothing to the limit. */
const cellStep = (limit: number): number => {
  const x = Math.log10(limit / 50);
  const round = [1, 2, 5, 10].reduce((a, b) => (Math.abs(Math.log10(b) - (x - Math.floor(x))) < Math.abs(Math.log10(a) - (x - Math.floor(x))) ? b : a));
  return Number((round * 10 ** (Math.floor(x) - 1)).toPrecision(3));
};

export class StressScene extends SceneBase implements ModeScene {
  readonly sim: StressSim;
  private readonly view: StressView;
  private readonly panel: MohrPanel;
  private display: StressDisplay = { zoom: 150, main: false, parts: true, emphasis: null };
  private mohr = true;
  private grabbed: StressHandle | null = null;
  private dirty = true;

  protected override readonly aside = 0.07;

  constructor(host: SceneHost) {
    super(host, [8.5, 6.2, 14]);
    this.sim = new StressSim(STRESS_REGION, { passed: (id) => host.onPassed(id, STRESS_CHALLENGES[id]?.title ?? id) });
    for (const id of STRESS_CHALLENGE_ORDER) if (host.passed.has(id)) this.sim.passed.add(id);
    this.view = new StressView(host.ctx.overlay, this.sim.region);
    this.panel = new MohrPanel(host.ctx.overlay);
    this.scene.add(this.view.root);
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

  // ------------------------------------------------------------------ time
  time(): TimeInfo {
    return { dt: STRESS_DT, stepsPerSecond: STRESS_STEPS_PER_SECOND, reversible: true, reverseNote: '', formatTime: (t) => `t = ${t.toFixed(1)} s` };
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

  render(): void {
    this.view.sync(this.sim, this.display);
    this.panel.visible = this.mohr;
    if (this.mohr) this.panel.draw(this.sim);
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
    const hot = ray ? this.view.pick(ray) : null;
    if (hot !== this.view.hot) this.ctx.canvas.style.cursor = hot ? 'grab' : '';
    this.view.hot = hot;
  }

  protected onDown(ray: THREE.Ray): boolean {
    const { sim, view } = this;
    this.grabbed = view.pick(ray);
    if (!this.grabbed) return false;
    this.ctx.canvas.style.cursor = 'grabbing';
    if (this.grabbed.startsWith('face')) view.take(Number(this.grabbed.slice(5)), sim);
    // what is taken by hand stops turning by itself
    if ((this.grabbed === 'cut' && sim.turning === 'cut') || (this.grabbed.startsWith('axis') && sim.turning === 'axes')) {
      sim.setTurning('still');
      this.host.bump();
    }
    return true;
  }

  protected onDrag(ray: THREE.Ray, e: PointerEvent): void {
    const { grabbed, view, sim } = this;
    if (!grabbed) return;
    if (grabbed.startsWith('face')) {
      const t = view.load(ray, Number(grabbed.slice(5)), this.camera.position.clone().sub(this.orbit.target), sim.material.limit);
      if (t) sim.setFace(Number(grabbed.slice(5)), t);
    } else {
      const v = view.direction(ray, grabbed);
      const to = e.shiftKey ? v : snapped(v);
      if (grabbed === 'cut') sim.setCut(to);
      else sim.aimAxis(Number(grabbed.slice(5)), to);
    }
    this.dirty = true;
  }

  protected onRelease(): void {
    const what = this.grabbed;
    this.grabbed = null;
    this.view.release();
    this.ctx.canvas.style.cursor = '';
    if (!what) return;
    this.bump();
    this.ctx.commit(what === 'cut' ? 'Turn the cut' : what.startsWith('face') ? 'Change the load' : 'Turn the axes');
    this.ctx.did(what === 'cut' ? 'cut' : what.startsWith('face') ? 'move' : 'axes');
  }

  /** Another setup came in the middle of a drag: what was held is gone. */
  private letGo(): void {
    this.grabbed = null;
    this.view.release();
  }

  tools(): ToolSpec[] {
    const hidden = this.sim.challenge === 'noshear';
    return [
      { id: 'main', label: 'Main axes (E)', glyph: GLYPHS.main, hint: 'Turn your axes into the main directions: no shear is left in the numbers', action: true },
      { id: 'straight', label: 'Axes of the block', glyph: GLYPHS.axes, hint: 'Turn your axes back along the edges of the block', action: true },
      ...(hidden ? [] : [
        { id: 'cut-pull', label: 'Cut across σ₁ (X)', glyph: GLYPHS.cutPull, hint: 'The cut with the largest pull, without shear', action: true },
        { id: 'cut-shear', label: 'Cut of most shear (N)', glyph: GLYPHS.cutShear, hint: 'Half way between the first and the third main direction', action: true },
      ]),
      { id: 'turn', label: 'Turn the cut (T)', glyph: GLYPHS.turn, hint: 'Let the cut turn about your z′ axis, or stop it', action: true },
    ];
  }

  tool(): string {
    return '';
  }

  setTool(id: string): void {
    const { sim } = this;
    if (sim.challenge === 'noshear' && ['main', 'cut-pull', 'cut-shear'].includes(id)) return this.ctx.toast('Not in this challenge: find the direction yourself.');
    const { axes } = sim.principal();
    if (id === 'main') {
      sim.setTurning('still');
      sim.setAxes(axes);
      this.ctx.did('view');
    } else if (id === 'straight') {
      sim.setTurning('still');
      sim.setAxes(identity3());
      this.ctx.did('axes');
    } else if (id === 'cut-pull' || id === 'cut-shear') {
      const [a, c] = [axisOf(axes, 0), axisOf(axes, 2)];
      sim.setTurning(sim.turning === 'cut' ? 'still' : sim.turning);
      sim.setCut(id === 'cut-pull' ? a : normalize([a[0] + c[0], a[1] + c[1], a[2] + c[2]]));
      this.ctx.did('cut');
    } else if (id === 'turn') sim.setTurning(sim.turning === 'cut' ? 'still' : 'cut');
    else return;
    this.bump();
    this.ctx.commit({ main: 'Main axes', straight: 'Axes of the block', 'cut-pull': 'Cut across σ₁', 'cut-shear': 'Cut of most shear', turn: 'Turn the cut' }[id]!);
  }

  onKey(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const id = { e: 'main', x: 'cut-pull', n: 'cut-shear', t: 'turn' }[e.key.toLowerCase()];
    if (id && !e.repeat) this.setTool(id);
    return id !== undefined;
  }

  palette(): PaletteItem[] {
    return [];
  }

  place(): void {}

  edit(): void {}

  // ------------------------------------------------------------------ controls
  /** A stress as it is written: what is left of a zero after rounding is 0. */
  private shown(x: number): number {
    return Math.abs(x) < 1e-9 * this.sim.material.limit ? 0 : x;
  }

  /** One cell of the matrix; the mirrored cell follows. */
  private entry(i: number, j: number): ParamSpec {
    const { sim } = this;
    return {
      id: `s-${i}-${j}`, label: `σ′ row ${i + 1}, column ${j + 1}`, symbol: `\\sigma'_{${'xyz'[i]}${'xyz'[j]}}`, unit: 'MPa',
      min: -sim.maxLoad(), max: sim.maxLoad(), step: cellStep(sim.material.limit), digits: 3,
      get: () => this.shown(symToMat(sim.components())[3 * i + j]!),
      set: (v) => {
        const r = sim.setComponent(i, j, v);
        if (!r.ok) this.ctx.toast(r.reason);
        this.dirty = true;
      },
    };
  }

  controls(): ParamGroup[] {
    const { sim, display } = this;
    const show = (id: 'main' | 'parts', label: string, hint: string): { id: string; label: string; hint: string; get(): boolean; set(v: boolean): void } => ({
      id, label, hint, get: () => display[id], set: (v) => { display[id] = v; this.bump(); },
    });
    return [
      {
        id: 'load', title: 'The stress in your axes',
        note: 'In MPa. Drag a number, or drag an arrow on a face. The matrix is symmetric.',
        matrices: [{
          id: 'sigma', label: 'σ′', columns: AXIS_NAMES.map((label, i) => ({ label, color: AXIS_COLORS[i]! })),
          entries: [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => this.entry(i, j))),
        }],
        params: [],
        actions: [
          { id: 'main', label: 'Main axes (E)', hint: 'Turn your axes, not the block', run: () => this.setTool('main') },
          { id: 'straight', label: 'Axes of the block', run: () => this.setTool('straight') },
        ],
      },
      {
        id: 'material', title: 'Material',
        choices: [{
          id: 'material', label: 'Block of', options: MATERIAL_ORDER.map((value) => ({ value, label: MATERIALS[value]!.name })), get: () => sim.materialId,
          set: (v) => {
            sim.setMaterial(v);
            display.zoom = sim.material.zoom;
            this.bump();
          },
          hint: 'The load keeps its share of the strength.',
        }],
        params: [],
      },
      {
        id: 'turning', title: 'Turning',
        note: 'About your z′ axis.',
        choices: [{
          id: 'turning', label: 'What turns', options: [{ value: 'still', label: 'Nothing' }, { value: 'cut', label: 'The cut' }, { value: 'axes', label: 'Your axes' }], get: () => sim.turning,
          set: (v) => {
            sim.setTurning(v as Turning);
            this.bump();
          },
        }],
        params: sim.turning === 'still' ? [] : [
          { id: 'turn-speed', label: 'Speed', symbol: '\\omega', unit: '°/s', min: -MAX_TURN, max: MAX_TURN, step: 1, digits: 3, get: () => sim.speed, set: (v) => { sim.setSpeed(v); this.dirty = true; } },
        ],
      },
      {
        id: 'picture', title: 'Picture',
        toggles: [
          show('parts', 'Split the force', 'The part straight out of the cut (warm: a pull, cold: a push) and the shear along it'),
          ...(sim.challenge === 'noshear' ? [] : [show('main', 'Main directions', 'The three directions without shear, with the principal stresses')]),
          { id: 'mohr', label: 'Mohr’s circles', get: () => this.mohr, set: (v) => { this.mohr = v; this.bump(); } },
        ],
        params: [
          { id: 'zoom', label: 'Deformation drawn', symbol: 'k', unit: '×', min: 1, max: 1000, scale: 'log', digits: 3, get: () => display.zoom, set: (v) => { display.zoom = v; this.dirty = true; }, hint: 'Changes only the picture. 1 is true to scale.' },
        ],
      },
    ];
  }

  // ------------------------------------------------------------------ formulas and info
  formulas(): FormulaSpec[] {
    const { sim } = this;
    const terms = STRESS_TERMS;
    const round = (x: number): number => this.shown(x);
    const column = (v: Vec3, digits = 3): string => `\\begin{pmatrix}${v.map((x) => texNum(round(x), digits)).join(' \\\\ ')}\\end{pmatrix}`;
    return [
      {
        id: 'cauchy', title: 'The force on the cut, in your axes', terms,
        tex: () => {
          const R = sim.axes();
          const n = sim.cut();
          const own = (v: Vec3): Vec3 => [0, 1, 2].map((i) => R[3 * i]! * v[0] + R[3 * i + 1]! * v[1] + R[3 * i + 2]! * v[2]) as Vec3;
          const S = symToMat(sim.components());
          const rows = [0, 1, 2].map((i) => [0, 1, 2].map((j) => texNum(round(S[3 * i + j]!))).join(' & ')).join(' \\\\ ');
          return String.raw`\htmlData{term=force}{${column(own(sim.traction(n).t))}} = \htmlData{term=load}{\begin{pmatrix}${rows}\end{pmatrix}}\cdot\htmlData{term=cut}{${column(own(n), 2)}}\ \text{MPa}`;
        },
      },
      { id: 'turn', title: 'In other axes', terms, tex: () => String.raw`\sigma' = \htmlData{term=axes}{R}\cdot\htmlData{term=load}{\sigma}\cdot \htmlData{term=axes}{R}^{\mathsf T}` },
      {
        id: 'split', title: 'Pull and shear', terms,
        tex: () => {
          const t = sim.traction();
          return String.raw`\htmlData{term=normal}{\sigma_n} = \vec n\cdot\vec t = ${texNum(round(t.normal))}\,\text{MPa},\quad \htmlData{term=shear}{\tau} = |\vec t-\sigma_n\,\vec n| = ${texNum(round(t.tau))}\,\text{MPa}`;
        },
      },
    ];
  }

  highlight(termId: string | null): void {
    this.display.emphasis = termId && ['force', 'load', 'cut', 'normal', 'shear'].includes(termId) ? termId : null;
    this.dirty = true;
  }

  info(): InfoContent {
    return STRESS_INFO;
  }

  guide(): GuideStep[] {
    return STRESS_GUIDE;
  }

  legends(): LegendSpec[] {
    const { limit } = this.sim.material;
    const swatches = [{ color: OBJECT_COLOR, label: 'force per area on a face or cut' }];
    if (this.display.parts) swatches.push({ color: PULL_COLOR, label: 'its pull' }, { color: PUSH_COLOR, label: 'its push' }, { color: SHEAR_COLOR, label: 'its shear' });
    if (this.display.main && this.sim.challenge !== 'noshear') swatches.push({ color: MAIN_COLOR, label: 'main directions' });
    return [
      { id: 'normal', title: 'Push (−) and pull (+) on a face', kind: 'diverging', min: -limit, max: limit, unit: 'MPa' },
      { id: 'marks', title: 'Arrows', kind: 'swatches', swatches },
    ];
  }

  diagnostics(): Diagnostic[] {
    const { sim } = this;
    // from the nine numbers in the player's axes, compared with those in the axes of the block
    const mine = invariants(matToSym(symToMat(sim.components())));
    const own = invariants(sim.sigma);
    const size = Math.max(...sim.sigma.map(Math.abs), 1e-9 * sim.material.limit);
    const p = sim.principal().values;
    const hidden = sim.challenge === 'noshear';
    // a change of axes is about 50 products and sums, each with at most ε = 2.2e-16; 1e-13 leaves room for the powers
    const same = (id: string, label: string, a: number, b: number, scale: number, unit: string): Diagnostic => ({
      id, label, value: `${fmt(Math.abs(a) < 1e-12 * scale ? 0 : a, 4)} ${unit}`, drift: (a - b) / scale, limit: 1e-13, driftKind: 'relative',
      detail: 'Computed from the nine numbers in your axes, compared with those in the axes of the block. It must not depend on the axes.',
    });
    return [
      same('trace', 'Sum of the diagonal', mine.I1, own.I1, size, 'MPa'),
      same('second', 'Second invariant', mine.I2, own.I2, size ** 2, 'MPa²'),
      same('det', 'Determinant', mine.I3, own.I3, size ** 3, 'MPa³'),
      ...(hidden ? [] : [{ id: 'main', label: 'Principal stresses', value: `${p.map((x) => fmt(Math.abs(x) < 1e-9 * size ? 0 : x, 3)).join(' / ')} MPa`, detail: 'Pull or push on the three cuts without shear.' }]),
      { id: 'shear', label: 'Largest shear on any cut', value: `${fmt((p[0] - p[2]) / 2, 3)} MPa` },
      {
        id: 'mises', label: sim.material.word === 'yield' ? 'Von Mises stress' : 'Von Mises stress (limit of Hooke’s law)', value: `${fmt(sim.vonMises(), 3)} of ${sim.material.limit} MPa`,
        detail: sim.share() < 1 ? `${(100 * sim.share()).toFixed(0)} % of what ${sim.material.name.toLowerCase()} bears.` : sim.material.word === 'yield' ? 'More than it bears. The deformation shown is that of Hooke’s law, a real block would now stay bent.' : 'Beyond this Hooke’s law no longer fits: the real block stretches differently from what is shown.',
      },
      { id: 'volume', label: 'Change of volume', value: `${fmt(100 * (sim.strain()[0] + sim.strain()[1] + sim.strain()[2]), 3)} %`, detail: 'tr ε = (1 − 2ν)/E·tr σ, true to scale.' },
    ];
  }

  probe(clientX: number, clientY: number): ProbeReading | null {
    if (this.grabbed !== null) return null;
    const n = this.view.surfaceAt(this.rayAt(clientX, clientY), this.sim, this.display.zoom);
    if (!n) return null;
    const { normal, tau } = this.sim.traction(n);
    const cut = distance(n, this.sim.cut()) < 1e-9;
    return { title: cut ? 'On the cut' : 'On this face', rows: [{ label: normal < 0 ? 'Push' : 'Pull', value: `${fmt(Math.abs(normal) < 1e-9 ? 0 : Math.abs(normal), 3)} MPa` }, { label: 'Shear', value: `${fmt(tau < 1e-9 ? 0 : tau, 3)} MPa` }] };
  }

  // ------------------------------------------------------------------ presets and challenges
  presets(): PresetSpec[] {
    return STRESS_PRESET_ORDER.map((id) => ({ id, title: STRESS_PRESETS[id]!.title, description: STRESS_PRESET_TEXT[id] ?? '' }));
  }

  private fresh(): void {
    this.letGo();
    this.display = { zoom: this.sim.material.zoom, main: false, parts: true, emphasis: null };
    this.mohr = true;
    this.bump();
  }

  loadPreset(id: string): void {
    if (this.sim.loadPreset(id)) this.fresh();
  }

  startFresh(): void {
    this.loadPreset(OPENING);
    this.orbit.reset();
  }

  challenges(): ChallengeSpec[] {
    return STRESS_CHALLENGE_ORDER.map((id) => ({ id, title: STRESS_CHALLENGES[id]!.title, goal: STRESS_CHALLENGES[id]!.goal, hint: STRESS_CHALLENGE_HINT[id] ?? '' }));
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
    const { zoom, main, parts } = this.display;
    return { ...this.sim.serialize(), view: { zoom, main, parts, mohr: this.mohr } };
  }

  capture(): Promise<unknown> {
    return Promise.resolve({ ...(this.serialize() as object), camera: poseOf(this.camera, this.orbit), run: this.sim.running() });
  }

  deserialize(state: unknown): void {
    const r = this.sim.deserialize(state);
    if (!r.ok) throw new Error(r.reason);
    const s = state as { view?: { zoom?: unknown; main?: unknown; parts?: unknown; mohr?: unknown } | null; camera?: unknown; run?: unknown };
    const zoom = s.view?.zoom;
    this.letGo();
    this.display.zoom = typeof zoom === 'number' && zoom >= 1 && zoom <= 1000 ? zoom : this.sim.material.zoom;
    this.display.main = s.view?.main === true;
    this.display.parts = s.view?.parts !== false;
    this.mohr = s.view?.mohr !== false;
    applyPose(this.camera, this.orbit, s.camera);
    if (s.run !== undefined && !this.sim.resume(s.run)) {
      this.sim.reset();
      this.ctx.toast(RUN_UNREADABLE);
    }
    this.bump();
  }
}
