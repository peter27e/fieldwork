import * as THREE from 'three/webgpu';
import { fmt } from '../../physics/core/format';
import { dot, type Vec3 } from '../../physics/core/vec3';
import { gammaOf, warpBeta } from '../../physics/relativity/lorentz';
import { C_SI } from '../../physics/relativity/units';
import type {
  ChallengeSpec, ChallengeStatus, Diagnostic, FormulaSpec, GuideStep, InfoContent, LegendSpec, ModeContext, PaletteItem, ParamGroup, PresetSpec, ProbeReading, TimeInfo, ToolSpec,
} from '../mode';
import { RUN_UNREADABLE } from '../mode';
import { texNum, type ModeScene, type SceneHost } from '../sceneBase';
import { FLASH_COLORS, HOME_COLOR, LIGHT_COLOR, PILOT_COLOR } from './colors';
import { FLIGHT_CHALLENGE_HINT, FLIGHT_GUIDE, FLIGHT_INFO, FLIGHT_PRESET_TEXT, FLIGHT_TERMS } from './flightContent';
import { FlightView, type FlightDisplay } from './flightView';
import { GLYPHS } from './glyphs';
import { LookControls } from './lookControls';
import {
  COURSES, COURSE_ORDER, FLIGHT_CHALLENGES, FLIGHT_CHALLENGE_ORDER, FLIGHT_DT, FLIGHT_STEPS_PER_SECOND, MAX_C, MAX_GAMMA, MAX_THRUST, MAX_WARP, MIN_C,
} from './sim/flightModel';
import { FLIGHT_REGION, FlightSim } from './sim/flightSim';
import { SpacetimePanel, type Frame } from './spacetimePanel';
import { ViewNote } from './viewNote';

const OPENING = 'warp';
const FOV = 62;
const PUSH_KEYS = 'wasdeq';
/** Light with less than this part of its frequency is hardly seen: the glow of 5000 K then looks like 1250 K. */
const TOO_RED = 0.25;
/** Digits that show how far from 1 a speed is. */
const speedDigits = (beta: number): number => Math.max(3, Math.min(9, 1 + Math.ceil(-Math.log10(Math.max(1e-9, 1 - Math.abs(beta))))));

const NORMAL: FlightDisplay = { view: 'seen', warpScale: 1, colour: true, brightness: true, clocks: true };

/** The flight on screen: first person, keys for the engine, a spacetime diagram beside it. */
export class FlightScene implements ModeScene {
  readonly sim: FlightSim;
  private readonly ctx: ModeContext;
  private readonly scene = new THREE.Scene();
  private readonly look: LookControls;
  private readonly view: FlightView;
  private readonly panel: SpacetimePanel;
  private readonly note: ViewNote;
  private readonly keys = new Set<string>();
  private readonly off: (() => void)[] = [];
  private display: FlightDisplay = { ...NORMAL };
  private diagram: { on: boolean; frame: Frame } = { on: true, frame: 'home' };
  private drawn = -1;

  constructor(private readonly host: SceneHost) {
    this.ctx = host.ctx;
    this.sim = new FlightSim(FLIGHT_REGION, { passed: (id) => host.onPassed(id, FLIGHT_CHALLENGES[id]?.title ?? id) });
    for (const id of FLIGHT_CHALLENGE_ORDER) if (host.passed.has(id)) this.sim.passed.add(id);
    this.look = new LookControls(this.ctx, { yaw: 0, pitch: 0, fov: FOV });
    this.view = new FlightView({ overlay: this.ctx.overlay });
    this.scene.add(this.view.root);
    this.note = new ViewNote(this.ctx.overlay);
    this.panel = new SpacetimePanel(this.ctx.overlay, this.sim, {
      speed: (b) => this.sim.jump(b),
      flash: (i, t, x) => {
        const r = this.sim.setFlash(i, { t, x });
        if (!r.ok && !this.refused) this.ctx.toast(r.reason);
        this.refused = !r.ok;
      },
      released: (what) => {
        this.refused = false;
        this.host.bump();
        this.ctx.commit(what === 'speed' ? 'Change the speed' : 'Move a flash');
        this.ctx.did('move');
      },
    });
    const up = (e: KeyboardEvent): void => void this.keys.delete(e.key.toLowerCase());
    const blur = (): void => this.keys.clear();
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    this.off.push(() => window.removeEventListener('keyup', up), () => window.removeEventListener('blur', blur));
    this.loadPreset(OPENING);
  }

  private refused = false;

  dispose(): void {
    for (const f of this.off) f();
    this.panel.dispose();
    this.note.dispose();
    this.look.dispose();
    this.view.dispose();
  }

  private bump(): void {
    this.drawn = -1;
    this.host.bump();
  }

  // ------------------------------------------------------------------ time
  time(): TimeInfo {
    return {
      dt: FLIGHT_DT, stepsPerSecond: FLIGHT_STEPS_PER_SECOND, reversible: false,
      reverseNote: 'the engine is steered while you fly. Press R to start again.',
      formatTime: (t) => `your clock ${t.toFixed(1)} s`,
    };
  }

  simTime(): number {
    return this.sim.time();
  }

  step(): void {
    this.sim.steer = this.pushing();
    this.sim.step();
  }

  /** Where the held keys push, on the pilot's axes. */
  private pushing(): Vec3 {
    const k = (a: string, b: string): number => (this.keys.has(a) ? 1 : 0) - (this.keys.has(b) ? 1 : 0);
    const f = this.look.forward();
    const r = this.look.right();
    const [ahead, side, up] = [k('w', 's'), k('d', 'a'), k('e', 'q')];
    return [ahead * f[0] + side * r[0], ahead * f[1] + side * r[1] + up, ahead * f[2] + side * r[2]];
  }

  reset(): void {
    this.sim.reset();
    this.drawn = -1;
  }

  render(alpha: number): void {
    const { sim } = this;
    this.look.camera.updateMatrixWorld();
    // the pilot moves by up to a metre per step: draw the moment between two steps
    this.view.sync(sim, this.display, this.look.camera, sim.stepIndex === 0 ? 0 : alpha === 1 ? 0 : alpha * FLIGHT_DT);
    this.panel.visible = this.diagram.on;
    if (this.diagram.on) this.panel.draw(this.diagram.frame);
    this.view.updateLabels(this.look.camera);
    this.note.set(this.dark());
    this.drawn = sim.revision;
    this.ctx.post.render(this.scene, this.look.camera);
  }

  /** Why the picture is dark where you look: light from behind a fast ship arrives as infrared. */
  private dark(): string | null {
    const { sim, display } = this;
    if (display.view !== 'seen' || !display.brightness) return null;
    const beta = warpBeta(sim.beta(), display.warpScale);
    const D = 1 / (gammaOf(beta) * (1 - dot(beta, this.look.forward())));
    return D < TOO_RED ? `You fly away from what is there. Its light reaches you with ${(100 * D).toFixed(0)} % of its frequency: infrared, too dim to see. Turn around.` : null;
  }

  resize(width: number, height: number): void {
    this.look.resize(width, height);
    this.view.resize(width, height);
  }

  settled(): boolean {
    return this.drawn === this.sim.revision;
  }

  // ------------------------------------------------------------------ tools and keys
  tools(): ToolSpec[] {
    const seen = this.display.view === 'seen';
    return [
      { id: 'cruise', label: 'Autopilot (C)', glyph: GLYPHS.cruise, hint: 'Speed up to 0.95 c along the course', action: true },
      { id: 'brake', label: 'Brake (X)', glyph: GLYPHS.brake, hint: 'Slow down to rest', action: true },
      { id: 'view', label: seen ? 'Show measured (V)' : 'Show seen (V)', glyph: GLYPHS.view, hint: 'What the eye sees, or where things are at this moment for you', action: true },
      { id: 'frame', label: 'Diagram frame (N)', glyph: GLYPHS.frame, hint: 'Spacetime diagram for home or for you', action: true },
      ...(this.sim.flashes ? [{ id: 'flash', label: 'Flash again (T)', glyph: GLYPHS.flash, hint: 'Count the flashes from now', action: true }] : []),
    ];
  }

  tool(): string {
    return '';
  }

  setTool(id: string): void {
    if (id === 'cruise') this.cruise(0.95);
    else if (id === 'brake') this.cruise(0);
    else if (id === 'view') this.setView(this.display.view === 'seen' ? 'measured' : 'seen');
    else if (id === 'frame') this.setFrame(this.diagram.on && this.diagram.frame === 'home' ? 'pilot' : 'home');
    else if (id === 'flash') {
      const r = this.sim.flashAgain();
      if (!r.ok) this.ctx.toast(r.reason);
    }
  }

  private cruise(beta: number): void {
    this.sim.cruise(beta);
    this.ctx.did('fly');
  }

  private setView(v: FlightDisplay['view']): void {
    this.display.view = v;
    this.ctx.did('view');
    this.ctx.toast(v === 'seen' ? 'Seen: what your eyes get, with the light on its way' : 'Measured: where everything is at this moment for you', 'view');
    this.bump();
  }

  private setFrame(f: Frame): void {
    this.diagram = { on: true, frame: f };
    this.bump();
  }

  onKey(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const k = e.key.toLowerCase();
    if (PUSH_KEYS.includes(k) && k.length === 1) {
      this.keys.add(k);
      this.ctx.did('fly');
      return true;
    }
    const id = { c: 'cruise', x: 'brake', v: 'view', n: 'frame', t: 'flash' }[k];
    if (!id || (id === 'flash' && !this.sim.flashes)) return false;
    if (!e.repeat) this.setTool(id);
    return true;
  }

  shortcuts(): [string, string][] {
    return [['W A S D E Q', 'Push, as long as you hold it']];
  }

  palette(): PaletteItem[] {
    return [];
  }

  place(): void {}

  edit(): void {}

  // ------------------------------------------------------------------ controls
  controls(): ParamGroup[] {
    const { sim } = this;
    const toggle = (id: 'colour' | 'brightness', label: string, hint: string): { id: string; label: string; hint: string; get(): boolean; set(v: boolean): void } => ({
      id, label, hint, get: () => this.display[id], set: (v) => { this.display[id] = v; this.bump(); },
    });
    return [
      {
        id: 'flight', title: 'Flight',
        note: 'W A S D and E Q push. The speed slider changes your speed at once.',
        params: [
          { id: 'beta', label: 'Speed', symbol: '\\beta', unit: 'c', min: -0.99, max: 0.99, step: 0.001, digits: speedDigits, get: () => sim.along(), set: (v) => sim.jump(v) },
          { id: 'thrust', label: 'Thrust', symbol: 'a', unit: 'm/s²', min: 0, max: MAX_THRUST, step: 0.5, digits: 3, get: () => sim.thrust, set: (v) => sim.setThrust(v), hint: 'What you feel in the seat. 9.81 is your weight on Earth.' },
        ],
        actions: [
          { id: 'cruise', label: 'Up to 0.95 c (C)', run: () => this.cruise(0.95) },
          { id: 'brake', label: 'Brake (X)', run: () => this.cruise(0) },
        ],
      },
      {
        id: 'picture', title: 'Picture',
        choices: [{
          id: 'view', label: 'Show', options: [{ value: 'seen', label: 'Seen' }, { value: 'measured', label: 'Measured' }], get: () => this.display.view,
          set: (v) => this.setView(v as FlightDisplay['view']),
          hint: 'Seen: what your eyes get. Measured: where everything is at this moment of your time.',
        }],
        toggles: [
          toggle('colour', 'Colour shift', 'Off: every body keeps its own colour. The stars of the sky shift until "Brighter ahead" is off too'),
          toggle('brightness', 'Brighter ahead', 'Off: brightness as at rest'),
        ],
        params: [{
          id: 'warp', label: 'Warp strength', symbol: 'w', unit: '', min: 0, max: MAX_WARP, step: 0.05, digits: 3,
          get: () => this.display.warpScale, set: (v) => { this.display.warpScale = v; this.drawn = -1; },
          hint: '1 is the real physics. Anything else changes only the picture, as if the rapidity were w times as large.',
        }],
      },
      {
        id: 'diagram', title: 'Spacetime diagram',
        note: sim.flashes ? 'Drag the flashes A and B, or the ring at the end of the red arrow.' : 'Drag the ring at the end of the red arrow to change your speed.',
        params: [],
        toggles: [{ id: 'diagram', label: 'Show the diagram', get: () => this.diagram.on, set: (v) => { this.diagram.on = v; this.bump(); } }],
        choices: [{ id: 'frame', label: 'Frame', options: [{ value: 'home', label: 'Home' }, { value: 'pilot', label: 'Yours' }], get: () => this.diagram.frame, set: (v) => this.setFrame(v as Frame) }],
        actions: sim.flashes ? [{ id: 'flash', label: 'Flash again (T)', run: () => this.setTool('flash') }] : [],
      },
      {
        id: 'constants', title: 'Speed of light', whatIf: true,
        note: 'Your speed in m/s stays the same when you change it.',
        params: [{ id: 'c', label: 'Speed of light', symbol: 'c', unit: 'm/s', min: MIN_C, max: MAX_C, scale: 'log', digits: 4, ourValue: C_SI, get: () => sim.c, set: (v) => sim.setC(v) }],
      },
    ];
  }

  // ------------------------------------------------------------------ formulas and info
  formulas(): FormulaSpec[] {
    const { sim } = this;
    const terms = FLIGHT_TERMS;
    const beta = (): string => {
      const b = sim.along();
      const tex = String.raw`\htmlData{param=beta}{${texNum(b, speedDigits(b))}}`;
      return b < 0 ? `(${tex})` : tex;
    };
    return [
      {
        id: 'gamma', title: 'How much your clock differs', terms,
        tex: () => String.raw`\htmlData{term=gamma}{\gamma} = \frac{1}{\sqrt{1-${beta()}^2}} \approx ${texNum(sim.gamma(), 4)},\qquad \mathrm d\htmlData{term=home}{t} = \htmlData{term=gamma}{\gamma}\,\mathrm d\htmlData{term=own}{\tau}`,
      },
      {
        id: 'see', title: 'Direction and colour of what you see', terms,
        tex: () => String.raw`\cos\htmlData{term=angle}{\theta'} = \frac{\cos\theta+\htmlData{term=beta}{\beta}}{1+\beta\cos\theta},\qquad \htmlData{term=shift}{D} = \gamma\,(1+\beta\cos\theta)`,
      },
      {
        id: 'thrust', title: 'Constant thrust from rest', terms,
        tex: () => String.raw`v = c\,\tanh\frac{\htmlData{term=thrust}{a}\,\htmlData{term=own}{\tau}}{c},\qquad a = \htmlData{param=thrust}{${texNum(sim.thrust)}}\,\text{m/s}^2`,
      },
    ];
  }

  highlight(): void {}

  info(): InfoContent {
    return FLIGHT_INFO;
  }

  guide(): GuideStep[] {
    return FLIGHT_GUIDE;
  }

  legends(): LegendSpec[] {
    const out: LegendSpec[] = [
      { id: 'light', title: 'Glow of the bodies: temperature as seen, D·T', kind: 'swatches', swatches: [{ color: '#ff8a3a', label: '2500 K' }, { color: '#ffd1a3', label: '4500 K' }, { color: '#fff3ee', label: '6500 K' }, { color: '#a9c1ff', label: 'above 15 000 K' }] },
    ];
    if (this.diagram.on) {
      const swatches = [{ color: PILOT_COLOR, label: 'you: your way and your axes' }, { color: HOME_COLOR, label: 'grid of the home frame' }, { color: LIGHT_COLOR, label: 'light' }];
      if (this.sim.flashes) FLASH_COLORS.forEach((color, i) => swatches.push({ color, label: `flash ${i ? 'B' : 'A'}, and what is at the same moment for you` }));
      out.push({ id: 'diagram', title: 'Diagram', kind: 'swatches', swatches });
    }
    return out;
  }

  diagnostics(): Diagnostic[] {
    const { sim } = this;
    const clock = sim.clockCheck();
    const energy = sim.energyCheck();
    const out: Diagnostic[] = [
      { id: 'speed', label: 'Speed', value: `${fmt(sim.speed(), 4)} m/s`, detail: `${fmt(sim.speed() / sim.c, 5)} of the speed of light, seen from home.` },
      { id: 'gamma', label: 'γ', value: `${fmt(sim.gamma(), 4)}${sim.limited ? ' · engine limit' : ''}`, detail: `Seconds at home per second of yours. The engine of this ship stops at γ = ${MAX_GAMMA}; nature sets no such limit.` },
      { id: 'home', label: 'Clock at home', value: `${sim.pilot.t.toFixed(2)} s`, detail: `It is ${fmt(sim.ahead(), 3)} s ahead of yours. "Now" at home is meant in the home frame.` },
      { id: 'clock', label: 'Your clock against ∫ dt/γ', value: `${sim.pilot.tau.toFixed(2)} s`, drift: clock.drift, limit: clock.limit, driftKind: 'relative', detail: 'Your own time added up a second way, from the clock at home. The limit is the error of that sum (trapezoid rule).' },
      { id: 'energy', label: 'Energy against the engine’s work', value: `${fmt(sim.gamma() - 1, 4)} m·c²`, drift: energy.drift, limit: energy.limit, driftKind: 'relative', detail: 'Kinetic energy (γ − 1)·m·c² against ∫ F·v dt. Starts anew when the speed or c is changed by hand.' },
    ];
    if (this.display.warpScale !== 1) out.push({ id: 'warp', label: 'Picture', value: `w = ${fmt(this.display.warpScale, 3)}, not real`, detail: 'The picture is not the real physics now. Everything else is.' });
    return out;
  }

  probe(): ProbeReading | null {
    return null;
  }

  // ------------------------------------------------------------------ presets and challenges
  presets(): PresetSpec[] {
    return COURSE_ORDER.map((id) => ({ id, title: COURSES[id]!.title, description: FLIGHT_PRESET_TEXT[id] ?? '' }));
  }

  loadPreset(id: string): void {
    if (this.sim.loadPreset(id)) this.begin();
  }

  /** A course has just been opened. */
  private begin(): void {
    const { course } = this.sim;
    this.keys.clear();
    this.display = { ...NORMAL };
    this.diagram = { on: true, frame: 'home' };
    this.look.setHome({ yaw: (course.look * Math.PI) / 180, pitch: 0, fov: FOV });
    this.bump();
  }

  startFresh(): void {
    this.loadPreset(OPENING);
  }

  challenges(): ChallengeSpec[] {
    return FLIGHT_CHALLENGE_ORDER.map((id) => ({ id, title: FLIGHT_CHALLENGES[id]!.title, goal: FLIGHT_CHALLENGES[id]!.goal, hint: FLIGHT_CHALLENGE_HINT[id] ?? '' }));
  }

  challengeStatus(): ChallengeStatus {
    return { active: this.sim.challenge, passed: this.sim.passed, progress: this.sim.status().text };
  }

  startChallenge(id: string | null): void {
    if (!this.sim.startChallenge(id)) return;
    if (id) this.begin();
    else this.bump();
  }

  // ------------------------------------------------------------------ persistence
  serialize(): unknown {
    return { ...this.sim.serialize(), view: { ...this.display, diagram: this.diagram.on, frame: this.diagram.frame } };
  }

  capture(): Promise<unknown> {
    return Promise.resolve({ ...(this.serialize() as object), camera: this.look.pose(), run: this.sim.running() });
  }

  deserialize(state: unknown): void {
    const before = this.sim.courseId;
    const r = this.sim.deserialize(state);
    if (!r.ok) throw new Error(r.reason);
    if (this.sim.courseId !== before) this.begin();
    const s = state as { view?: Record<string, unknown> | null; camera?: unknown; run?: unknown };
    const v = s.view ?? {};
    const scale = v.warpScale;
    this.display = {
      ...NORMAL, view: v.view === 'measured' ? 'measured' : 'seen', colour: v.colour !== false, brightness: v.brightness !== false,
      warpScale: typeof scale === 'number' && Number.isFinite(scale) ? Math.min(MAX_WARP, Math.max(0, scale)) : 1,
    };
    this.diagram = { on: v.diagram !== false, frame: v.frame === 'pilot' ? 'pilot' : 'home' };
    this.look.restore(s.camera);
    if (s.run !== undefined && !this.sim.resume(s.run)) {
      this.sim.reset();
      this.ctx.toast(RUN_UNREADABLE);
    }
    this.bump();
  }

  /** Test hook: only the direction of the view matters here. */
  setCamera(position: Vec3, target: Vec3): void {
    const d = [target[0] - position[0], target[1] - position[1], target[2] - position[2]] as const;
    this.look.restore({ yaw: Math.atan2(d[2], d[0]), pitch: Math.atan2(d[1], Math.hypot(d[0], d[2])), fov: this.look.pose().fov });
  }
}

