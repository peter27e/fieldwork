import type * as THREE from 'three/webgpu';
import { GpuWave } from '../../gpu/waveSolver';
import { fmt } from '../../physics/core/format';
import { WAVE_ENERGY_EV, WAVE_TIME_FS } from '../../physics/quantum/units';
import type { Packet } from '../../physics/quantum/wave2d';
import { applyPose, poseOf } from '../../render/cameraPose';
import type {
  ActionSpec, ChallengeSpec, ChallengeStatus, Diagnostic, FormulaSpec, GuideStep, InfoContent, LegendSpec, PaletteItem, ParamGroup, ParamSpec,
  PresetSpec, ProbeReading, TimeInfo, ToolSpec,
} from '../mode';
import { RUN_UNREADABLE } from '../mode';
import type { QualityState } from '../../app/quality';
import { EDGE_COLOR, HIT_COLOR, LOW_WALL_COLOR, WALL_COLOR, WELL_COLOR } from './colors';
import { SceneBase, texNum, type QuantumScene, type SceneHost } from './sceneBase';
import {
  CELL, DT, GRID, MAX_K, MAX_PACKETS, RESOLUTION_RANGE, SHEET, SIGMA_RANGE, STEPS_PER_SECOND, WAVE_CHALLENGES, WAVE_CHALLENGE_ORDER, WAVE_PRESETS,
  WAVE_PRESET_ORDER, eV,
} from './sim/waveModel';
import { WAVE_REGION, WaveSim, tidyPacket } from './sim/waveSim';
import { WAVE_CHALLENGE_HINT, WAVE_GUIDE, WAVE_INFO, WAVE_PRESET_TEXT, WAVE_TERMS } from './waveContent';
import { WaveView, type WaveDetail } from './waveView';

const OPENING = 'slits';
/**
 * Most steps in one frame: 60 of them cost about 12 ms on an M3. Above that (×8 and more) the wave runs slower than asked for, instead of
 * the picture.
 */
const MAX_STEPS_PER_FRAME = 60;

type Tool = 'look' | 'launch' | 'wall' | 'well' | 'erase';
const TOOLS: Tool[] = ['look', 'launch', 'wall', 'well', 'erase'];

const line = (d: string, extra = ''): string => `<svg viewBox="0 0 24 24"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>${extra}</svg>`;
const GLYPHS: Record<Tool | 'measure' | 'repeat', string> = {
  look: line('M3 12c3-5 6-7 9-7s6 2 9 7c-3 5-6 7-9 7s-6-2-9-7z', '<circle cx="12" cy="12" r="2.6" fill="none" stroke="currentColor" stroke-width="1.5"/>'),
  launch: line('M3 12c1.5 0 1.5-5 3-5s1.5 10 3 10 1.5-5 3-5h8M17 9l3 3-3 3'),
  wall: line('M4 19V8h16v11zM4 12h16M4 15.500h16M9 8v4M15 8v4M12 12v3.500M9 15.500V19M15 15.500V19'),
  well: line('M3 7h4c1 0 1.500 1 2 4s1 6 3 6 2.500-3 3-6 1-4 2-4h4'),
  erase: line('M8 19l-4-4 10-10 6 6-8 8zM9 10l6 6M12 19h8'),
  measure: line('M12 3v5M12 16v5M3 12h5M16 12h5', '<circle cx="12" cy="12" r="2" fill="currentColor"/>'),
  repeat: '<svg viewBox="0 0 24 24"><g fill="currentColor"><circle cx="6" cy="6" r="1.4"/><circle cx="7" cy="12" r="1.400"/><circle cx="5.500" cy="17.500" r="1.400"/><circle cx="12" cy="4.500" r="1.400"/><circle cx="12.500" cy="10" r="1.400"/><circle cx="11.500" cy="15" r="1.400"/><circle cx="13" cy="19.500" r="1.400"/><circle cx="18" cy="7" r="1.400"/><circle cx="18.500" cy="13" r="1.400"/><circle cx="17.500" cy="18" r="1.400"/></g></svg>',
};

interface WaveSettings {
  /** Height of painted walls and depth of painted wells, eV. */
  wall: number;
  well: number;
  /** Radius of the brush, nm. */
  brush: number;
  /** Width of the next launched packet, nm. */
  sigma: number;
  /** Factors on the height and the brightness exponent of the picture. */
  height: number;
  gamma: number;
  phase: boolean;
}

const DEFAULTS: WaveSettings = { wall: 5, well: 3, brush: 0.6, sigma: 1.5, height: 1, gamma: 0.5, phase: true };
const RANGES: Record<Exclude<keyof WaveSettings, 'phase'>, [number, number]> = {
  wall: [0.05, 9], well: [0.05, 9], brush: [0.3, 3], sigma: SIGMA_RANGE, height: [0, 2], gamma: [0.25, 1],
};

function settingsFrom(x: unknown): WaveSettings {
  const s = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const out = { ...DEFAULTS };
  for (const k of Object.keys(RANGES) as (keyof typeof RANGES)[]) {
    const v = s[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.min(RANGES[k][1], Math.max(RANGES[k][0], v));
  }
  if (typeof s.phase === 'boolean') out.phase = s.phase;
  return out;
}

/** Squares along a side of the drawn surface. The grid of the wave itself is the same at every quality, so results do not depend on it. */
export const waveDetail = (q: QualityState): WaveDetail => ({ mesh: q.simScale <= 0.5 ? 192 : q.simScale < 1 ? 256 : q.simScale < 2 ? 384 : 512 });

/** The wave lab on screen: adapts `WaveSim` with the GPU solver to the pointer and the shared interface. */
export class WaveScene extends SceneBase implements QuantumScene {
  readonly sim: WaveSim;
  private readonly wave: GpuWave;
  private readonly view: WaveView;
  private settings: WaveSettings = { ...DEFAULTS };
  private current: Tool = 'look';
  private selected = 0;
  private hover: { x: number; y: number } | null = null;
  private aim: Packet | null = null;
  private add = false;
  private painting = false;
  private emphasis: string | null = null;
  private dirty = true;
  private stepsThisFrame = 0;
  private frames = 0;
  private lastFrame = performance.now();
  private probed: { x: number; y: number; revision: number; density: number; phase: number } | null = null;
  private probing = false;
  private disposed = false;

  constructor(host: SceneHost) {
    super(host, [1.5, 20, 23], [0, 0, 1.5]);
    this.wave = new GpuWave(host.ctx.renderer, GRID, SHEET, DT);
    this.sim = new WaveSim(this.wave, WAVE_REGION, crypto.getRandomValues(new Uint32Array(1))[0]!, {
      passed: (id) => host.onPassed(id, WAVE_CHALLENGES[id]?.title ?? id),
    });
    for (const id of WAVE_CHALLENGE_ORDER) if (host.passed.has(id)) this.sim.passed.add(id);
    this.view = new WaveView({ overlay: host.ctx.overlay }, this.wave, this.sim.region);
    this.scene.add(this.view.root);
    const { quality } = host.ctx;
    const detail = (): void => this.view.setDetail(waveDetail(quality.peek()));
    detail();
    this.disposers.push(quality.subscribe(detail));
    this.loadPreset(OPENING);
  }

  dispose(): void {
    this.disposed = true;
    this.disposeBase();
    this.view.dispose();
    this.sim.dispose();
  }

  private bump(): void {
    this.dirty = true;
    this.host.bump();
  }

  // ------------------------------------------------------------------ time
  time(): TimeInfo {
    return {
      dt: DT,
      stepsPerSecond: STEPS_PER_SECOND,
      maxStepsPerFrame: MAX_STEPS_PER_FRAME,
      reversible: this.sim.reversible,
      reverseNote: 'the absorbing edge swallows the wave for good. Switch it off under "Sheet".',
      formatTime: (t) => `t = ${(t * WAVE_TIME_FS).toFixed(1)} fs`,
    };
  }

  simTime(): number {
    return this.sim.time();
  }

  step(dt: number): void {
    if (this.sim.step(dt >= 0 ? 1 : -1)) this.stepsThisFrame++;
  }

  reset(): void {
    this.sim.reset();
    this.dirty = true;
  }

  render(alpha: number): void {
    void alpha; // a step is far shorter than what the eye can tell apart
    const now = performance.now();
    this.sim.flush();
    // the sums cost a copy from the GPU: every third frame while it runs, at once when it stands still
    if (this.stepsThisFrame === 0 || this.frames++ % 3 === 0) this.sim.refresh();
    this.stepsThisFrame = 0;
    const s = this.settings;
    const brush = this.hover && this.brushValue() !== null ? { ...this.hover, radius: s.brush, color: this.brushColor() } : null;
    this.view.sync(this.sim, { height: s.height, gamma: s.gamma, phase: s.phase, brush, aim: this.aim, emphasis: this.emphasis }, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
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
    return !this.dirty && this.sim.settled() && this.view.syncedWith(this.sim);
  }

  // ------------------------------------------------------------------ tools and pointer
  tools(): ToolSpec[] {
    return [
      { id: 'look', label: 'Look', glyph: GLYPHS.look, hint: 'Drag to turn the view' },
      { id: 'launch', label: 'Launch', glyph: GLYPHS.launch, hint: 'Drag on the sheet: start and speed (Shift: add to the wave)' },
      { id: 'wall', label: 'Wall', glyph: GLYPHS.wall, hint: 'Paint a wall, also while the wave is running' },
      { id: 'well', label: 'Well', glyph: GLYPHS.well, hint: 'Paint a hollow that pulls the electron in' },
      { id: 'erase', label: 'Erase', glyph: GLYPHS.erase, hint: 'Take walls and wells away' },
      { id: 'measure', label: 'Measure (X)', glyph: GLYPHS.measure, hint: 'Find the electron: one place, by chance', action: true },
      { id: 'repeat', label: '100 runs (N)', glyph: GLYPHS.repeat, hint: 'Repeat the experiment up to this moment, one dot per run', action: true },
    ];
  }

  tool(): string {
    return this.current;
  }

  setTool(id: string): void {
    if (id === 'measure') return void this.measure();
    if (id === 'repeat') return void this.repeat(100);
    if (!TOOLS.includes(id as Tool)) return;
    this.current = id as Tool;
    this.ctx.canvas.style.cursor = this.current === 'look' ? '' : 'crosshair';
    this.bump();
  }

  onKey(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    if (e.key === 'x' || e.key === 'X') this.setTool('measure');
    else if (e.key === 'n' || e.key === 'N') this.setTool('repeat');
    else return false;
    return true;
  }

  private brushValue(): number | null {
    const t = this.current;
    return t === 'wall' ? eV(this.settings.wall) : t === 'well' ? -eV(this.settings.well) : t === 'erase' ? 0 : null;
  }

  private brushColor(): string {
    return this.current === 'wall' ? WALL_COLOR : this.current === 'well' ? WELL_COLOR : '#dfe6ee';
  }

  protected override onHover(ray: THREE.Ray | null): void {
    this.hover = ray && this.brushValue() !== null ? this.view.pick(ray) : null;
  }

  protected onDown(ray: THREE.Ray, e: PointerEvent): boolean {
    const p = this.view.pick(ray);
    if (!p || this.current === 'look') return false;
    if (this.current === 'launch') {
      this.add = e.shiftKey;
      this.aim = tidyPacket({ ...p, sigma: this.settings.sigma, kx: 0, ky: 0 });
      return true;
    }
    const r = this.sim.beginStroke(p.x, p.y, this.settings.brush, this.brushValue()!);
    if (!r.ok) {
      this.ctx.toast(r.reason);
      return false;
    }
    this.painting = true;
    return true;
  }

  protected onDrag(ray: THREE.Ray): void {
    const p = this.view.pick(ray);
    if (!p) return;
    if (this.aim) {
      const a = this.aim;
      this.aim = tidyPacket({ ...a, kx: p.x - a.x, ky: p.y - a.y });
      return;
    }
    if (!this.painting) return;
    this.hover = p;
    this.sim.continueStroke(p.x, p.y);
  }

  protected onRelease(): void {
    if (this.aim) {
      const a = this.aim;
      this.aim = null;
      // a click without a drag: an electron at rest
      const packet = Math.hypot(a.kx, a.ky) < 0.3 ? { ...a, kx: 0, ky: 0 } : a;
      const r = this.sim.launch(this.add ? [...this.sim.packets, packet] : [packet]);
      if (!r.ok) return this.ctx.toast(r.reason);
      this.selected = this.sim.packets.length - 1;
      this.bump();
      this.ctx.commit(this.add ? 'Add a packet' : 'Launch a packet');
      this.ctx.did('launch');
    } else if (this.painting) {
      this.painting = false;
      this.sim.endStroke();
      this.bump();
      this.ctx.commit(this.current === 'erase' ? 'Erase' : `Paint a ${this.current}`);
      this.ctx.did('paint');
    }
  }

  private async measure(): Promise<void> {
    const hit = await this.sim.measure();
    if (this.disposed) return;
    if (!hit) return;
    if (hit.edge) this.ctx.toast('The edge had already absorbed the electron, at the marked place');
    this.ctx.did('measure');
    this.bump();
  }

  private async repeat(count: number): Promise<void> {
    const r = await this.sim.repeat(count);
    if (this.disposed) return;
    if (!r.ok) return this.ctx.toast(r.reason);
    this.ctx.did('repeat');
    this.dirty = true;
  }

  palette(): PaletteItem[] {
    return [];
  }

  place(): void {}

  edit(command: 'delete' | 'duplicate' | 'deselect'): void {
    if (command === 'deselect' && this.current !== 'look') this.setTool('look');
  }

  // ------------------------------------------------------------------ controls
  controls(): ParamGroup[] {
    const groups = [this.packetGroup()];
    if (this.sim.barrier() && this.sim.shapes.length === 1) groups.push(this.wallGroup());
    groups.push(this.brushGroup(), this.detectorGroup(), this.sheetGroup());
    return groups;
  }

  private packetGroup(): ParamGroup {
    const { sim } = this;
    this.selected = Math.min(this.selected, Math.max(0, sim.packets.length - 1));
    const i = this.selected;
    const p = (): Packet => sim.packets[i] ?? { x: 0, y: 0, sigma: this.settings.sigma, kx: 0, ky: 0 };
    const change = (patch: Partial<Packet>): void => {
      const next = [...sim.packets];
      next[i] = { ...p(), ...patch };
      sim.launch(next);
      this.dirty = true;
    };
    const polar = (k: number, a: number): Partial<Packet> => ({ kx: k * Math.cos(a), ky: k * Math.sin(a) });
    const many = sim.packets.length > 1;
    const actions: ActionSpec[] = [];
    if (many) {
      actions.push({
        id: 'remove-packet', label: 'Remove this packet',
        run: () => {
          sim.launch(sim.packets.filter((_, j) => j !== i));
          this.bump();
          this.ctx.commit('Remove a packet');
        },
      });
    }
    return {
      id: 'packet',
      title: many ? 'Packet (part of one electron’s wave)' : 'Packet',
      note: `How the electron starts. A change starts the wave again.${sim.packets.length < MAX_PACKETS ? ' Shift with the launch tool adds a second part to the same wave.' : ''}`,
      choices: many
        ? [{
            id: 'which', label: 'Change', options: sim.packets.map((_, j) => ({ value: String(j), label: `Part ${j + 1}` })),
            get: () => String(this.selected),
            set: (v) => {
              this.selected = Number(v);
              this.bump();
            },
          }]
        : [],
      actions,
      params: [
        {
          id: 'energy', label: 'Energy', symbol: 'E', unit: 'eV', min: 0, max: 0.5 * MAX_K ** 2 * WAVE_ENERGY_EV, digits: 3, step: 0.01,
          get: () => 0.5 * (p().kx ** 2 + p().ky ** 2) * WAVE_ENERGY_EV,
          set: (v) => change(polar(Math.sqrt(2 * eV(Math.max(0, v))), Math.atan2(p().ky, p().kx))),
          hint: 'Kinetic energy of the middle of the packet: ħ²k²/2m',
        },
        {
          id: 'direction', label: 'Direction', symbol: '\\alpha', unit: '°', min: -180, max: 180, step: 1, digits: 3,
          get: () => (Math.atan2(p().ky, p().kx) * 180) / Math.PI,
          set: (v) => change(polar(Math.hypot(p().kx, p().ky), (v * Math.PI) / 180)),
          hint: '0° is to the right, 90° away from you',
        },
        {
          id: 'sigma', label: 'Width', symbol: '\\sigma', unit: 'nm', min: SIGMA_RANGE[0], max: SIGMA_RANGE[1], step: 0.05, digits: 3,
          get: () => p().sigma,
          set: (v) => {
            this.settings.sigma = v;
            change({ sigma: v });
          },
          hint: 'Standard deviation of the position. Narrower means more different speeds.',
        },
      ],
    };
  }

  private wallGroup(): ParamGroup {
    const wall = (): { value: number; x0: number; x1: number } => this.sim.barrier() ?? { value: 0, x0: 0, x1: 0 };
    const change = (patch: { value?: number; x1?: number }): void => {
      const b = this.sim.barrier();
      if (!b) return;
      this.sim.setShapes([{ ...b, ...patch }]);
      this.dirty = true;
    };
    return {
      id: 'wall',
      title: 'Wall',
      note: 'The straight wall across the sheet. Its thickness is a whole number of cells.',
      params: [
        { id: 'wall-height', label: 'Height', symbol: 'V_0', unit: 'eV', min: 0.05, max: 9, scale: 'log', digits: 3, get: () => wall().value * WAVE_ENERGY_EV, set: (v) => change({ value: eV(v) }) },
        {
          id: 'wall-thickness', label: 'Thickness', symbol: 'a', unit: 'nm', min: CELL, max: 20 * CELL, step: CELL, digits: 3,
          get: () => wall().x1 - wall().x0,
          set: (v) => change({ x1: wall().x0 + Math.max(1, Math.round(v / CELL)) * CELL }),
        },
      ],
    };
  }

  private setting(k: keyof typeof RANGES, spec: Omit<ParamSpec, 'id' | 'min' | 'max' | 'get' | 'set'>): ParamSpec {
    return {
      ...spec, id: `set-${k}`, min: RANGES[k][0], max: RANGES[k][1],
      get: () => this.settings[k],
      set: (v) => {
        this.settings[k] = v;
        this.dirty = true;
      },
    };
  }

  private brushGroup(): ParamGroup {
    return {
      id: 'brush',
      title: 'Brush',
      note: 'For the tools Wall, Well and Erase on the left.',
      params: [
        this.setting('brush', { label: 'Radius', symbol: 'r', unit: 'nm', step: 0.05, digits: 3 }),
        this.setting('wall', { label: 'Wall height', symbol: 'V', unit: 'eV', scale: 'log', digits: 3 }),
        this.setting('well', { label: 'Well depth', symbol: '-V', unit: 'eV', scale: 'log', digits: 3 }),
      ],
      actions: this.sim.shapes.length
        ? [{
            id: 'clear-walls', label: 'Clear all walls and wells',
            run: () => {
              this.sim.setShapes([]);
              this.bump();
              this.ctx.commit('Clear the walls');
            },
          }]
        : [],
    };
  }

  private detectorGroup(): ParamGroup {
    return {
      id: 'detector',
      title: 'Detector',
      note: 'Measuring changes the wave. Repeated runs do not: each is a new electron, looked at after the same time.',
      actions: [
        { id: 'measure', label: 'Measure (X)', hint: 'Find the electron now', run: () => void this.measure() },
        { id: 'repeat-100', label: '100 runs (N)', run: () => void this.repeat(100) },
        { id: 'repeat-1000', label: '1000 runs', run: () => void this.repeat(1000) },
        {
          id: 'clear-hits', label: 'Clear the dots',
          run: () => {
            this.sim.clearHits();
            this.dirty = true;
          },
        },
      ],
      params: [
        {
          id: 'resolution', label: 'Resolution', symbol: 's', unit: 'nm', min: RESOLUTION_RANGE[0], max: RESOLUTION_RANGE[1], step: 0.05, digits: 3,
          get: () => this.sim.resolution,
          set: (v) => (this.sim.resolution = v),
          hint: 'How exactly it finds the place. The sharper, the faster the wave flies apart afterwards.',
        },
      ],
    };
  }

  private sheetGroup(): ParamGroup {
    return {
      id: 'sheet',
      title: 'Sheet',
      toggles: [
        {
          id: 'edge', label: 'Absorbing edge', get: () => this.sim.edge,
          set: (v) => {
            this.sim.setEdge(v);
            this.bump();
          },
          hint: 'Off: what leaves on one side comes back in on the other, and time can run backwards.',
        },
        {
          id: 'phase', label: 'Show the phase as colour', get: () => this.settings.phase,
          set: (v) => {
            this.settings.phase = v;
            this.bump();
          },
        },
      ],
      params: [
        this.setting('height', { label: 'Height of the wave', symbol: 'h', unit: '×', step: 0.05, digits: 3 }),
        this.setting('gamma', { label: 'Brightness curve', symbol: '\\gamma', unit: '', step: 0.05, digits: 3, hint: 'Brightness is |ψ|² to this power, relative to the largest. 1: in proportion; smaller: weak parts show.' }),
      ],
    };
  }

  // ------------------------------------------------------------------ formulas
  formulas(): FormulaSpec[] {
    const { sim } = this;
    const terms = WAVE_TERMS;
    const p = sim.packets[Math.min(this.selected, sim.packets.length - 1)];
    const k = p ? Math.hypot(p.kx, p.ky) : 0;
    const out: FormulaSpec[] = [
      {
        id: 'schroedinger', title: 'How the wave moves', terms,
        tex: () => String.raw`\htmlData{term=change}{\mathrm i\hbar\,\frac{\partial\psi}{\partial t}} = \htmlData{term=kinetic}{-\frac{\hbar^2}{2m}\nabla^2\psi} + \htmlData{term=wall}{V\,\psi}`,
      },
      { id: 'born', title: 'Chance of finding the electron', terms, tex: () => String.raw`\htmlData{term=chance}{\mathrm dP} = \htmlData{term=psi}{|\psi|^2}\,\mathrm dA` },
      {
        id: 'packet', title: 'The packet', terms,
        tex: () => String.raw`\htmlData{term=energy}{E} = \frac{\hbar^2 \htmlData{term=k}{k}^2}{2m} \approx \htmlData{param=energy}{${texNum(0.5 * k * k * WAVE_ENERGY_EV)}}\,\text{eV}${k > 0.1 ? String.raw`\,,\quad \lambda = \frac{2\pi}{k} \approx ${texNum((2 * Math.PI) / k)}\,\text{nm}` : ''}`,
      },
    ];
    const T = sim.planeTransmission();
    const b = sim.barrier();
    if (sim.shapes.length === 1 && T !== null && b && k > 0.1) {
      const below = 0.5 * p!.kx ** 2 < b.value;
      out.push({
        id: 'tunnel', title: below ? 'Through the wall (E < V₀)' : 'Over the wall (E > V₀)', terms,
        tex: () => (below
          ? String.raw`\htmlData{term=T}{T} = \Big[1 + \frac{V_0^2\sinh^2(\kappa a)}{4E\,(V_0-E)}\Big]^{-1} \approx ${texNum(100 * T)}\,\%`
          : String.raw`\htmlData{term=T}{T} = \Big[1 + \frac{V_0^2\sin^2(qa)}{4E\,(E-V_0)}\Big]^{-1} \approx ${texNum(100 * T)}\,\%`),
      });
    }
    return out;
  }

  highlight(termId: string | null): void {
    this.emphasis = termId;
    this.dirty = true;
  }

  // ------------------------------------------------------------------ info, legends, checks, probe
  info(): InfoContent {
    return WAVE_INFO;
  }

  guide(): GuideStep[] {
    return WAVE_GUIDE;
  }

  legends(): LegendSpec[] {
    const out: LegendSpec[] = [];
    if (this.settings.phase) out.push({ id: 'phase', title: 'Colour: phase of ψ', kind: 'cyclic', min: 0, max: 360, unit: '°' });
    const swatches: { color: string; label: string }[] = [];
    if (this.sim.potential.V.some((v) => v > 0.02)) {
      swatches.push({ color: WALL_COLOR, label: 'wall above the electron’s energy' }, { color: LOW_WALL_COLOR, label: 'wall below it' });
    }
    if (this.sim.potential.V.some((v) => v < -0.02)) swatches.push({ color: WELL_COLOR, label: 'well' });
    if (this.sim.hits.length) swatches.push({ color: HIT_COLOR, label: 'found here (one dot per run)' });
    if (this.sim.edge) swatches.push({ color: EDGE_COLOR, label: 'absorbing edge' });
    if (swatches.length) out.push({ id: 'marks', title: 'On the sheet', kind: 'swatches', swatches });
    return out;
  }

  diagnostics(): Diagnostic[] {
    const { sim } = this;
    const r = sim.reading;
    if (!r) return [];
    const percent = (x: number): string => `${(100 * Math.max(0, x)).toFixed(1)} %`;
    const out: Diagnostic[] = [
      {
        id: 'probability', label: 'On the sheet + absorbed', value: `${percent(r.norm)} + ${percent(r.lost)}`, drift: r.norm + r.lost - 1, limit: 1e-3, driftKind: 'absolute',
        detail: 'Total probability minus 1. The absorbed part is counted separately while the wave runs. What is left is rounding of the 32-bit numbers on the GPU, up to 5e-8 per step; the 64-bit version of the solver keeps 1e-12.',
      },
    ];
    const e = sim.energy();
    if (e !== null) {
      const kept = r.lost < 1e-5;
      out.push({
        id: 'energy', label: 'Mean energy ⟨H⟩', value: `${fmt(e * WAVE_ENERGY_EV, 4)} eV`,
        ...(kept && sim.energyStart !== null ? { drift: (e - sim.energyStart) / Math.max(Math.abs(sim.energyStart), eV(0.05)), limit: 1e-2, driftKind: 'relative' as const } : {}),
        detail: kept
          ? 'Kinetic and potential energy of the electron. While the wave hits a steep wall it swings a little: an error of the time step that does not build up. Starts anew when you paint, launch or measure.'
          : 'Energy of what is still on the sheet. Fast parts reach the absorbing edge first, so it changes for a real reason and is not checked.',
      });
    }
    const alone = sim.expectedTransmission();
    const through = r.inside + r.lostInside;
    if (sim.challenge !== 'trap') {
      out.push({ id: 'through', label: alone === null ? 'Found with x > 2 nm' : 'Through the wall', value: percent(through), detail: 'Probability to the right of x = 2 nm, the part absorbed there included.' });
    }
    if (alone !== null) {
      out.push({ id: 'formula', label: 'Formula for this packet', value: percent(alone), detail: 'The exact transmission of plane waves through this wall, averaged over the momenta in the packet. Compare when the whole packet has met the wall.' });
    }
    out.push({ id: 'hits', label: 'Runs collected', value: sim.hits.length.toLocaleString('en') });
    out.push({ id: 'peak', label: 'Largest |ψ|²', value: `${fmt(r.peak, 3)} /nm²`, detail: 'Drawn at full height and brightness.' });
    return out;
  }

  probe(clientX: number, clientY: number): ProbeReading | null {
    if (this.dragging) return null;
    const p = this.view.pick(this.rayAt(clientX, clientY));
    if (!p) return null;
    const cell = (c: number): number => Math.min(GRID - 1, Math.max(0, Math.round(c / CELL + GRID / 2)));
    const [ix, iy] = [cell(p.x), cell(p.y)];
    const V = this.sim.potential.V[iy * GRID + ix]!;
    void this.ask(ix, iy);
    const q = this.probed;
    const rows = [{ label: 'x, y', value: `${p.x.toFixed(2)}, ${p.y.toFixed(2)} nm` }];
    if (q && Math.hypot(q.x - p.x, q.y - p.y) < 0.5) {
      rows.push({ label: '|ψ|²', value: `${fmt(q.density, 3)} /nm²` });
      if (q.density > 1e-9) rows.push({ label: 'phase', value: `${Math.round(q.phase)}°` });
    }
    if (V !== 0) rows.push({ label: 'V', value: `${fmt(V * WAVE_ENERGY_EV, 3)} eV` });
    return { rows };
  }

  /** ψ in the cell under the pointer; the answer comes a frame or two later. */
  private async ask(ix: number, iy: number): Promise<void> {
    if (this.probing || this.disposed) return;
    this.probing = true;
    try {
      const [re, im] = await this.wave.readCell(ix, iy);
      this.probed = { x: (ix - GRID / 2) * CELL, y: (iy - GRID / 2) * CELL, revision: this.sim.revision, density: re * re + im * im, phase: ((Math.atan2(im, re) * 180) / Math.PI + 360) % 360 };
    } catch (e) {
      if (!this.disposed) throw e;
    } finally {
      this.probing = false;
    }
  }

  // ------------------------------------------------------------------ presets and challenges
  presets(): PresetSpec[] {
    return WAVE_PRESET_ORDER.map((id) => ({ id, title: WAVE_PRESETS[id]!.title, description: WAVE_PRESET_TEXT[id] ?? '' }));
  }

  loadPreset(id: string): void {
    if (!this.sim.loadPreset(id)) return;
    this.settings = { ...DEFAULTS, sigma: this.sim.packets[0]?.sigma ?? DEFAULTS.sigma };
    this.selected = 0;
    this.setTool('look');
    this.bump();
  }

  startFresh(): void {
    this.loadPreset(OPENING);
    this.orbit.reset();
  }

  challenges(): ChallengeSpec[] {
    return WAVE_CHALLENGE_ORDER.map((id) => ({ id, title: WAVE_CHALLENGES[id]!.title, goal: WAVE_CHALLENGES[id]!.goal, hint: WAVE_CHALLENGE_HINT[id] ?? '' }));
  }

  challengeStatus(): ChallengeStatus {
    return { active: this.sim.challenge, passed: this.sim.passed, progress: this.sim.status().text };
  }

  startChallenge(id: string | null): void {
    if (!this.sim.startChallenge(id)) return;
    if (id) {
      this.settings = { ...DEFAULTS, sigma: this.sim.packets[0]?.sigma ?? DEFAULTS.sigma, brush: id === 'fringes' ? 0.45 : DEFAULTS.brush };
      this.selected = 0;
    }
    this.bump();
  }

  // ------------------------------------------------------------------ persistence
  serialize(): unknown {
    return { ...this.sim.serialize(), view: { ...this.settings } };
  }

  capture(): Promise<unknown> {
    const setup = structuredClone(this.serialize() as object);
    const camera = poseOf(this.camera, this.orbit);
    return this.sim.running().then((run) => ({ ...setup, camera, run }));
  }

  deserialize(state: unknown): void {
    const r = this.sim.deserialize(state);
    if (!r.ok) throw new Error(r.reason);
    const s = state as { view?: unknown; camera?: unknown; run?: unknown };
    this.settings = settingsFrom(s.view);
    applyPose(this.camera, this.orbit, s.camera);
    if (s.run !== undefined && !this.sim.resume(s.run)) {
      this.sim.reset();
      this.ctx.toast(RUN_UNREADABLE);
    }
    this.bump();
  }
}
