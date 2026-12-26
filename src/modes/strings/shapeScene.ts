import type * as THREE from 'three/webgpu';
import { applyPose, poseOf } from '../../render/cameraPose';
import type {
  ChallengeSpec, ChallengeStatus, Diagnostic, FormulaSpec, GuideStep, InfoContent, LegendSpec, PaletteItem, ParamGroup, PresetSpec, ProbeReading, TimeInfo, ToolSpec,
} from '../mode';
import { RUN_UNREADABLE } from '../mode';
import { SceneBase, type ModeScene, type SceneHost } from '../sceneBase';
import { HIDDEN_COLORS, NEAR_COLOR } from './colors';
import { GLYPHS } from './glyphs';
import { neat } from './ladderPanel';
import { SHAPE_GUIDE, SHAPE_INFO, SHAPE_PRESET_TEXT, SHAPE_TERMS } from './shapeContent';
import { ShapeView, type ShapeDisplay } from './shapeView';
import { PIECES, SHAPE_PRESET_ORDER } from './sim/shapeModel';
import { SHAPE_REGION, ShapeSim, STEP } from './sim/shapeSim';
import { complex, SlicePanel } from './slicePanel';

const OPENING = 'whole';
/** Once round in 30 s. */
const STEPS_PER_SECOND = 12 / STEP;

const shown = (): Pick<ShapeDisplay, 'lines' | 'axes'> => ({ lines: true, axes: false });

/** The slice of a Calabi–Yau space: adapts `ShapeSim` to pointer and shared interface. */
export class ShapeScene extends SceneBase implements ModeScene {
  readonly sim = new ShapeSim(SHAPE_REGION);
  private readonly view: ShapeView;
  private readonly panel: SlicePanel;
  private readonly display: ShapeDisplay = { ...shown(), hover: null };
  private showPanel = true;
  private dirty = true;
  /** Where the pointer is, for the shape turns under it. */
  private pointer: THREE.Ray | null = null;

  protected override readonly aside = 0.05;

  constructor(host: SceneHost) {
    super(host, [6.7, 4.1, 9.1], [0, 0.1, 0]);
    this.view = new ShapeView(host.ctx.overlay, this.sim.region);
    this.panel = new SlicePanel(host.ctx.overlay, {
      drag: (alpha) => {
        this.sim.set({ alpha });
        this.dirty = true;
      },
      end: () => {
        this.ctx.commit('Turn the shape');
        this.ctx.did('move');
      },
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

  // ------------------------------------------------------------------ time
  time(): TimeInfo {
    return { dt: STEP, stepsPerSecond: STEPS_PER_SECOND, reversible: true, reverseNote: '', formatTime: (t) => `turned by ${neat(t, 0)}°` };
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
    const part = (this.ctx.backwards() ? 1 : -1) * (1 - alpha);
    display.hover = this.pointer && view.at(sim, this.pointer, part);
    view.sync(sim, display, part, camera);
    this.panel.visible = this.showPanel;
    if (this.showPanel) this.panel.draw(sim, display.hover, part);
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

  // ------------------------------------------------------------------ pointer: it only reads
  protected onDown(): boolean {
    this.pointer = null;
    return false;
  }
  protected onDrag(): void {}
  protected onRelease(): void {}

  protected override onHover(ray: THREE.Ray | null): void {
    this.pointer = ray;
  }

  tools(): ToolSpec[] {
    return [{ id: 'everywhere', label: 'Everywhere (E)', glyph: GLYPHS.everywhere, hint: 'A small copy at every point of space', action: true }];
  }

  tool(): string {
    return '';
  }

  setTool(id: string): void {
    if (id !== 'everywhere') return;
    this.sim.set({ everywhere: !this.sim.setup.everywhere });
    this.ctx.commit(this.sim.setup.everywhere ? 'At every point of space' : 'One shape');
    this.ctx.did('view');
    this.bump();
  }

  onKey(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== 'e') return false;
    if (!e.repeat) this.setTool('everywhere');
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
    const show = (id: 'lines' | 'axes', label: string, hint: string): { id: string; label: string; hint: string; get(): boolean; set(v: boolean): void } => ({
      id, label, hint, get: () => display[id], set: (v) => {
        display[id] = v;
        this.bump();
      },
    });
    return [
      {
        id: 'shape', title: 'Slice',
        params: [
          {
            id: 'pieces', label: 'Pieces', symbol: '', unit: '', min: 1, max: PIECES, step: 1, digits: (v) => (v < 10 ? 1 : 2), get: () => sim.setup.pieces,
            set: (v) => {
              sim.set({ pieces: v });
              this.dirty = true;
              this.ctx.did('build');
            },
            hint: 'Each is the same patch, turned by fifths of a circle.',
          },
          {
            id: 'alpha', label: 'Angle of the shadow', symbol: '\\alpha', unit: '°', min: 0, max: 359.9, step: 1, digits: 3, get: () => sim.angle(),
            set: (v) => {
              sim.set({ alpha: v });
              this.dirty = true;
              this.ctx.did('slider');
            },
            hint: 'Which mixture of the two imaginary directions one sees. The clock turns it.',
          },
        ],
        toggles: [{
          id: 'everywhere', label: 'At every point of space (E)', get: () => sim.setup.everywhere, set: (v) => {
            sim.set({ everywhere: v });
            this.ctx.did('view');
            this.bump();
          },
        }],
      },
      {
        id: 'picture', title: 'Picture', params: [],
        toggles: [
          show('lines', 'Lines on the pieces', 'Lines of equal x and equal y, and the seams'),
          show('axes', 'Axes', 'What the three directions of the picture are'),
          { id: 'panel', label: 'Both complex planes', hint: 'Where the pieces and the point under the pointer come from', get: () => this.showPanel, set: (v) => { this.showPanel = v; this.bump(); } },
        ],
      },
    ];
  }

  // ------------------------------------------------------------------ formulas and info
  formulas(): FormulaSpec[] {
    const { sim } = this;
    const terms = SHAPE_TERMS;
    return [
      { id: 'slice', title: 'The slice', terms, tex: () => String.raw`\htmlData{term=z1}{z_1}^5+\htmlData{term=z2}{z_2}^5=1` },
      {
        id: 'pieces', title: 'Its pieces', terms,
        tex: () => String.raw`\begin{aligned}z_1&=e^{2\pi i\,\htmlData{term=k}{k_1}/5}\,(\cosh\htmlData{term=zeta}{\zeta})^{2/5}\\ z_2&=e^{2\pi i\,\htmlData{term=k}{k_2}/5}\,(-i\sinh\htmlData{term=zeta}{\zeta})^{2/5}\end{aligned}`,
      },
      {
        id: 'shadow', title: 'Third direction of the picture', terms,
        tex: () => {
          const a = `\\htmlData{param=alpha}{${Math.round(sim.angle()) % 360}°}`;
          return String.raw`\cos ${a}\cdot\operatorname{Im}z_1+\sin ${a}\cdot\operatorname{Im}z_2`;
        },
      },
    ];
  }

  highlight(): void {}

  info(): InfoContent {
    return SHAPE_INFO;
  }

  guide(): GuideStep[] {
    return SHAPE_GUIDE;
  }

  legends(): LegendSpec[] {
    return [{
      id: 'marks', title: 'Place in the fourth direction', kind: 'swatches',
      swatches: [{ color: HIDDEN_COLORS[0], label: 'out one way' }, { color: NEAR_COLOR, label: 'in the picture' }, { color: HIDDEN_COLORS[1], label: 'out the other way' }],
    }];
  }

  diagnostics(): Diagnostic[] {
    const { sim } = this;
    const { holes, ends } = sim.count();
    return [
      { id: 'slice', label: 'z₁⁵ + z₂⁵ = 1', value: 'holds', drift: sim.error(), limit: 1e-12, driftKind: 'absolute', detail: 'The largest error over all points that are drawn.' },
      { id: 'holes', label: 'Holes', value: String(holes), detail: 'Counted from the pieces and the edges where they meet: corners − edges + pieces = 2 − 2 · holes − open ends.' },
      { id: 'ends', label: 'Open ends', value: String(ends), detail: 'Where the picture is cut off; the surface goes on there.' },
    ];
  }

  probe(clientX: number, clientY: number): ProbeReading | null {
    const { sim } = this;
    const at = this.view.at(sim, this.rayAt(clientX, clientY));
    if (!at) return null;
    this.ctx.did('reading');
    const out = sim.leftOut(at.z);
    return {
      title: `Piece ${at.piece + 1}`,
      rows: [
        { label: 'z₁', value: complex([at.z[0], at.z[1]]) }, { label: 'z₂', value: complex([at.z[2], at.z[3]]) },
        { label: 'Fourth direction', value: `${out > 0.005 ? '+' : ''}${neat(Math.abs(out) < 0.005 ? 0 : out)}` },
      ],
    };
  }

  // ------------------------------------------------------------------ presets; nothing to solve here
  presets(): PresetSpec[] {
    return SHAPE_PRESET_ORDER.map((id) => ({ id, title: SHAPE_PRESET_TEXT[id]?.[0] ?? id, description: SHAPE_PRESET_TEXT[id]?.[1] ?? '' }));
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
    return [];
  }

  challengeStatus(): ChallengeStatus {
    return { active: null, passed: this.host.passed, progress: '' };
  }

  startChallenge(): void {}

  // ------------------------------------------------------------------ persistence
  serialize(): unknown {
    const { lines, axes } = this.display;
    return { ...this.sim.serialize(), view: { lines, axes, panel: this.showPanel } };
  }

  capture(): Promise<unknown> {
    return Promise.resolve({ ...(this.serialize() as object), camera: poseOf(this.camera, this.orbit), run: this.sim.running() });
  }

  deserialize(state: unknown): void {
    const r = this.sim.deserialize(state);
    if (!r.ok) throw new Error(r.reason);
    const s = state as { view?: Record<string, unknown> | null; camera?: unknown; run?: unknown };
    const v = s.view ?? {};
    Object.assign(this.display, { lines: v.lines !== false, axes: v.axes === true });
    this.showPanel = v.panel !== false;
    if (s.run !== undefined && !this.sim.resume(s.run)) {
      this.sim.reset();
      this.ctx.toast(RUN_UNREADABLE);
    }
    applyPose(this.camera, this.orbit, s.camera);
    this.bump();
  }
}
