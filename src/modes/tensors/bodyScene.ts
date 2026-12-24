import * as THREE from 'three/webgpu';
import { fmt } from '../../physics/core/format';
import { cross, norm, scale, type Vec3 } from '../../physics/core/vec3';
import { identity3 } from '../../physics/matrices/mat3';
import { toBody } from '../../physics/tensors/rigidBody';
import { invariants, matToSym, symToMat } from '../../physics/tensors/symmetric';
import { applyPose, poseOf } from '../../render/cameraPose';
import type {
  ChallengeSpec, ChallengeStatus, Diagnostic, FormulaSpec, GuideStep, InfoContent, LegendSpec, PaletteItem, ParamGroup, PresetSpec, ProbeReading, TimeInfo, ToolSpec,
} from '../mode';
import { RUN_UNREADABLE } from '../mode';
import { SceneBase, texNum, type ModeScene, type SceneHost } from '../sceneBase';
import { snapped } from './axesHandle';
import { BODY_CHALLENGE_HINT, BODY_GUIDE, BODY_INFO, BODY_PRESET_TEXT, BODY_TERMS } from './bodyContent';
import { BodyView, type BodyDisplay, type BodyHandle, type Facet } from './bodyView';
import { L_COLOR, MAIN_COLOR, OMEGA_COLOR, STUFF_COLOR, TRACE_COLOR } from './colors';
import { GLYPHS } from './glyphs';
import {
  cubeMass, EDGE, BODY_CHALLENGES, BODY_CHALLENGE_ORDER, BODY_DT, BODY_PRESETS, BODY_PRESET_ORDER, BODY_STEPS_PER_SECOND, MAX_GRAVITY, MAX_PUSH, MAX_SPEED, MAX_TORQUE, MOTOR_SPEED, STUFF, STUFF_ORDER,
  type SpinAxis,
} from './sim/bodyModel';
import { BODY_REGION, BodySim } from './sim/bodySim';
import { SpherePanel } from './spherePanel';

const OPENING = 'wingnut';
type Tool = 'hand' | 'add' | 'remove' | 'poke' | 'hold';
const TOOLS: readonly Tool[] = ['hand', 'add', 'remove', 'poke', 'hold'];

/** The body of cubes on screen: adapts `BodySim` to pointer and shared interface. */
export class BodyScene extends SceneBase implements ModeScene {
  readonly sim: BodySim;
  private readonly view: BodyView;
  private readonly panel: SpherePanel;
  private display: BodyDisplay = { ellipsoid: false, main: false, path: true, axes: false, emphasis: null, ghost: null, push: null };
  private sphere = true;
  private active: Tool = 'hand';
  private stuff = 'steel';
  private strength = 2;
  private grabbed: BodyHandle | null = null;
  /** Until when the arrow of the last push is shown, ms. */
  private pushed = 0;
  private dirty = true;
  private motorWas = false;

  protected override readonly aside = 0.07;

  constructor(host: SceneHost) {
    super(host, [7.5, 5, 13.5]);
    this.sim = new BodySim(BODY_REGION, { passed: (id) => host.onPassed(id, BODY_CHALLENGES[id]?.title ?? id) });
    for (const id of BODY_CHALLENGE_ORDER) if (host.passed.has(id)) this.sim.passed.add(id);
    this.view = new BodyView(host.ctx.overlay, this.sim.region);
    this.panel = new SpherePanel(host.ctx.overlay);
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
    return { dt: BODY_DT, stepsPerSecond: BODY_STEPS_PER_SECOND, reversible: true, reverseNote: '', formatTime: (t) => `t = ${t.toFixed(2)} s` };
  }

  simTime(): number {
    return this.sim.time();
  }

  step(dt: number): void {
    if (this.grabbed === 'omega') return; // it is held while the throw is set
    const { sim } = this;
    sim.step(dt >= 0 ? 1 : -1);
    if (sim.flips > 0) this.ctx.did('reading');
    if (sim.motorOff() !== this.motorWas) {
      this.motorWas = sim.motorOff();
      if (this.motorWas) this.ctx.toast(`The motor has switched itself off at ${MOTOR_SPEED} rad/s.`);
      this.bump(); // the note and the formula say so too
    }
  }

  reset(): void {
    this.sim.reset();
    this.dirty = true;
  }

  render(): void {
    if (this.display.push?.now && performance.now() > this.pushed) this.display.push = null;
    this.view.sync(this.sim, this.display);
    this.panel.visible = this.sphere;
    if (this.sphere) this.panel.draw(this.sim);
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
    return !this.dirty && this.view.syncedWith(this.sim) && !this.display.push?.now;
  }

  // ------------------------------------------------------------------ pointer and tools
  /** Where a new cube would go. */
  private next(f: Facet): Vec3 {
    return [0, 1, 2].map((k) => f.cube[k]! + f.normal[k]!) as Vec3;
  }

  protected override onHover(ray: THREE.Ray | null): void {
    const { view, sim, active, display } = this;
    const hot = ray && active === 'hand' ? view.pick(ray, display) : null;
    const facet = ray && active !== 'hand' ? view.facet(ray, sim) : null;
    view.hot = hot;
    display.ghost = facet && active === 'add' ? { at: this.next(facet), kind: 'add', stuff: this.stuff } : facet && active === 'remove' ? { at: facet.cube, kind: 'remove', stuff: this.stuff } : null;
    if (!display.push?.now) display.push = facet && active === 'poke' ? { at: facet.point, dir: scale(facet.normal, -1), now: false } : null;
    this.ctx.canvas.style.cursor = hot ? 'grab' : facet ? 'pointer' : '';
    this.dirty = true;
  }

  protected onDown(ray: THREE.Ray): boolean {
    const { view, sim, active } = this;
    if (active === 'hand') {
      this.grabbed = view.pick(ray, this.display);
      if (this.grabbed) this.ctx.canvas.style.cursor = 'grabbing';
      return this.grabbed !== null;
    }
    const facet = view.facet(ray, sim);
    if (!facet) return false;
    this.use(active, facet);
    this.onHover(ray);
    return true;
  }

  private use(tool: Exclude<Tool, 'hand'>, f: Facet): void {
    const { sim, ctx } = this;
    const away = scale(f.normal, -1);
    const r = tool === 'add' ? sim.add(this.next(f), this.stuff) : tool === 'remove' ? sim.remove(f.cube) : tool === 'poke' ? sim.poke(f.point, away, this.strength) : sim.setPivot(this.handy(f));
    if (!r.ok) return ctx.toast(r.reason);
    if (tool === 'poke') {
      this.display.push = { at: f.point, dir: away, now: true };
      this.pushed = performance.now() + 350;
      this.dirty = true;
      ctx.did('poke');
      return; // a push is part of the motion, not of the setup
    }
    sim.judge();
    this.bump();
    ctx.commit({ add: 'Add a cube', remove: 'Take a cube away', hold: 'Hold the body' }[tool]);
    ctx.did(tool === 'hold' ? 'drop' : 'build');
  }

  /** The point to hold the body at: near the middle of a face the middle itself, so that a top can be built. */
  private handy(f: Facet): Vec3 {
    const middle = [0, 1, 2].map((k) => f.cube[k]! + 0.5 * f.normal[k]!) as Vec3;
    return Math.hypot(...middle.map((x, k) => x - f.point[k]!)) < 0.3 ? middle : f.point;
  }

  protected onDrag(ray: THREE.Ray, e: PointerEvent): void {
    const { grabbed, view, sim } = this;
    if (!grabbed) return;
    if (grabbed === 'omega') {
      const w = view.spinAt(ray, this.camera.position.clone().sub(this.orbit.target));
      if (!w) return;
      const s = norm(w);
      const v = e.shiftKey ? w : snapped(w);
      sim.throwWith(s > MAX_SPEED ? scale(v, MAX_SPEED / s) : v);
    } else {
      const v = view.direction(ray, Number(grabbed.slice(5)));
      const own = sim.axesOn === 'body' ? toBody(sim.state.q, v) : v;
      sim.aimAxis(Number(grabbed.slice(5)), e.shiftKey ? own : snapped(own));
    }
    this.dirty = true;
  }

  protected onRelease(): void {
    const what = this.grabbed;
    this.grabbed = null;
    this.ctx.canvas.style.cursor = '';
    if (!what) return;
    this.sim.judge();
    this.bump();
    this.ctx.commit(what === 'omega' ? 'Throw it another way' : 'Turn the axes');
    this.ctx.did(what === 'omega' ? 'launch' : 'axes');
  }

  tools(): ToolSpec[] {
    return [
      { id: 'hand', label: 'Hand (V)', glyph: GLYPHS.hand, hint: 'Drag the tip of ω to throw the body another way, or the tips of your axes' },
      { id: 'add', label: 'Add a cube (A)', glyph: GLYPHS.add, hint: 'Click a face of the body' },
      { id: 'remove', label: 'Take a cube away (D)', glyph: GLYPHS.remove, hint: 'Click a cube' },
      { id: 'poke', label: 'Poke (K)', glyph: GLYPHS.poke, hint: 'Click a face to push there, also while it turns' },
      { id: 'hold', label: 'Hold here (N)', glyph: GLYPHS.pivot, hint: 'Click the point of the body that stays in place' },
      { id: 'float', label: 'Let it float (O)', glyph: GLYPHS.float, hint: 'Free in space, about its centre of mass', action: true },
      { id: 'main', label: 'Main axes (E)', glyph: GLYPHS.main, hint: 'Turn your axes into the main axes of the body: only the diagonal is left', action: true },
    ];
  }

  tool(): string {
    return this.active;
  }

  setTool(id: string): void {
    const { sim } = this;
    if (id === 'float') {
      if (!sim.pivot) return;
      sim.setPivot(null);
      sim.judge();
      this.bump();
      this.ctx.commit('Let it float');
    } else if (id === 'main') {
      sim.setAxesOn('body');
      sim.setMyAxes(sim.top.principal.axes);
      this.display.axes = true;
      this.bump();
      this.ctx.commit('Main axes');
      this.ctx.did('axes');
    } else if (TOOLS.includes(id as Tool)) {
      this.active = id as Tool;
      this.onHover(null);
      this.bump();
    }
  }

  onKey(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const id = { v: 'hand', a: 'add', d: 'remove', k: 'poke', n: 'hold', o: 'float', e: 'main' }[e.key.toLowerCase()];
    if (id && !e.repeat) this.setTool(id);
    return id !== undefined;
  }

  palette(): PaletteItem[] {
    return [];
  }

  place(): void {}

  edit(command: 'delete' | 'duplicate' | 'deselect'): void {
    if (command === 'deselect' && this.active !== 'hand') this.setTool('hand');
  }

  // ------------------------------------------------------------------ controls
  controls(): ParamGroup[] {
    const { sim, display } = this;
    const show = (id: 'ellipsoid' | 'main' | 'path' | 'axes', label: string, hint?: string): { id: string; label: string; hint?: string; get(): boolean; set(v: boolean): void } => ({
      id, label, hint, get: () => display[id], set: (v) => { display[id] = v; this.bump(); },
    });
    const thrown = (change: Parameters<BodySim['setThrow']>[0]): void => {
      const r = sim.setThrow(change);
      if (!r.ok) this.ctx.toast(r.reason);
      this.dirty = true;
    };
    return [
      {
        id: 'throw', title: 'Throw',
        note: 'A change throws it again from the start.',
        choices: [{
          id: 'axis', label: 'About the axis with moment of inertia', options: [{ value: 'large', label: 'Largest' }, { value: 'middle', label: 'Middle' }, { value: 'small', label: 'Smallest' }, { value: 'own', label: 'Own' }],
          get: () => sim.start.axis,
          set: (v) => {
            // "own" starts from the direction it has now
            thrown(v === 'own' ? { axis: 'own', own: sim.axis() } : { axis: v as SpinAxis });
            sim.judge();
            this.bump();
          },
          hint: '"Own" is the direction in which you dragged ω.',
        }],
        params: [
          { id: 'speed', label: 'Speed', symbol: '\\omega_0', unit: 'rad/s', min: 0, max: MAX_SPEED, step: 0.1, digits: 3, get: () => sim.start.speed, set: (v) => thrown({ speed: v }) },
          { id: 'off', label: 'Beside the axis', symbol: '\\delta', unit: '°', min: 0, max: 30, step: 0.1, digits: 3, get: () => sim.start.off, set: (v) => thrown({ off: v }), hint: 'How badly it is thrown. Exactly 0 stays on the axis, even on the middle one.' },
          { id: 'lean', label: 'Leaning over', symbol: '\\vartheta', unit: '°', min: 0, max: 180, step: 1, digits: 3, get: () => sim.start.lean, set: (v) => thrown({ lean: v }) },
        ],
      },
      {
        id: 'build', title: 'Build',
        note: `${sim.bricks.length} cube${sim.bricks.length === 1 ? '' : 's'}, ${fmt(sim.props.mass, 3)} kg`,
        choices: [{
          id: 'stuff', label: 'New cubes of', options: STUFF_ORDER.map((value) => ({ value, label: STUFF[value]!.name })), get: () => this.stuff,
          set: (v) => {
            this.stuff = v;
            this.setTool('add');
          },
        }],
        params: [],
      },
      {
        id: 'outside', title: 'What acts on it',
        note: `${sim.motorOff() ? `The motor has switched itself off at ${MOTOR_SPEED} rad/s; [R] starts again. ` : ''}${sim.pivot ? 'Held at one point.' : 'Floating: the weight has no lever. Hold it with [N] to feel it.'}`,
        actions: sim.pivot ? [{ id: 'float', label: 'Let it float (O)', run: () => this.setTool('float') }] : [],
        params: [
          ...(sim.pivot ? [{ id: 'gravity', label: 'Gravity', symbol: 'g', unit: 'm/s²', min: 0, max: MAX_GRAVITY, step: 0.01, digits: 3, get: () => sim.gravity, set: (v: number) => { sim.setGravity(v); this.dirty = true; } }] : []),
          { id: 'torque', label: 'Motor about the vertical', symbol: 'M', unit: 'N·m', min: -MAX_TORQUE, max: MAX_TORQUE, step: 0.01, digits: 3, get: () => sim.torque, set: (v: number) => { sim.setTorque(Math.abs(v) < 0.015 ? 0 : v); this.dirty = true; } },
          { id: 'push', label: 'Strength of a poke', symbol: 'p', unit: 'N·s', min: 0.01, max: MAX_PUSH, scale: 'log', digits: 2, get: () => this.strength, set: (v: number) => { this.strength = v; } },
        ],
      },
      {
        id: 'axes', title: 'Your axes',
        toggles: [show('axes', 'Show them', 'x′, y′, z′ to drag. The formulas are written in them.')],
        choices: [{
          id: 'axes-on', label: 'They', options: [{ value: 'body', label: 'turn with the body' }, { value: 'space', label: 'stay in space' }], get: () => sim.axesOn,
          set: (v) => {
            sim.setAxesOn(v as 'body' | 'space');
            display.axes = true;
            this.bump();
          },
          hint: 'Staying in space, the numbers of the inertia tensor change all the time.',
        }],
        params: [],
        actions: [
          { id: 'main-axes', label: 'Main axes (E)', run: () => this.setTool('main') },
          { id: 'straight', label: 'Along the cubes', run: () => { sim.setAxesOn('body'); sim.setMyAxes(identity3()); display.axes = true; this.bump(); this.ctx.commit('Axes along the cubes'); this.ctx.did('axes'); } },
        ],
      },
      {
        id: 'picture', title: 'Picture',
        toggles: [
          show('main', 'Main axes of the body', 'The three directions about which it can turn calmly, with their moments of inertia'),
          show('ellipsoid', 'Ellipsoid of the same inertia'),
          show('path', 'Way of the thrown axis'),
          { id: 'sphere', label: 'L seen from the body', get: () => this.sphere, set: (v) => { this.sphere = v; this.bump(); } },
        ],
        params: [],
      },
    ];
  }

  // ------------------------------------------------------------------ formulas and info
  formulas(): FormulaSpec[] {
    const { sim } = this;
    const terms = BODY_TERMS;
    const inMine = (v: Vec3): Vec3 => {
      const R = sim.axesInBody();
      return [0, 1, 2].map((i) => R[3 * i]! * v[0] + R[3 * i + 1]! * v[1] + R[3 * i + 2]! * v[2]) as Vec3;
    };
    const column = (v: Vec3, size: number, digits = 3): string => `\\begin{pmatrix}${v.map((x) => texNum(Math.abs(x) < 1e-6 * size ? 0 : x, digits)).join(' \\\\ ')}\\end{pmatrix}`;
    return [
      {
        id: 'momentum', title: sim.axesOn === 'body' ? 'Angular momentum, in axes that turn with the body' : 'Angular momentum, in your axes in space', terms,
        tex: () => {
          const I = symToMat(sim.components());
          const most = sim.top.principal.values[0];
          const rows = [0, 1, 2].map((i) => [0, 1, 2].map((j) => texNum(Math.abs(I[3 * i + j]!) < 1e-6 * most ? 0 : I[3 * i + j]!, 2)).join(' & ')).join(' \\\\ ');
          const L = inMine(sim.state.L);
          const w = inMine(toBody(sim.state.q, sim.omega()));
          return String.raw`\htmlData{term=L}{${column(L, norm(L), 2)}} = \htmlData{term=I}{\begin{pmatrix}${rows}\end{pmatrix}}\cdot\htmlData{term=omega}{${column(w, norm(w), 2)}}`;
        },
      },
      {
        id: 'euler', title: sim.pivot || sim.torque !== 0 ? 'What twists it' : 'Seen from the body', terms,
        tex: () => {
          const push = [sim.weighs() ? String.raw`\vec r\times m\,\vec g` : '', sim.torque !== 0 && !sim.motorOff() ? String.raw`\vec M` : ''].filter(Boolean).join(' + ');
          return push ? String.raw`\dot{\htmlData{term=L}{\vec L}} = \htmlData{term=torque}{${push}}` : String.raw`\dot{\htmlData{term=L}{\vec L}} = \htmlData{term=L}{\vec L}\times\htmlData{term=omega}{\vec\omega}`;
        },
      },
      { id: 'energy', title: 'Energy of the rotation', terms, tex: () => String.raw`\htmlData{term=energy}{T} = \tfrac12\,\htmlData{term=omega}{\vec\omega}\cdot\htmlData{term=L}{\vec L} = ${texNum(sim.kinetic())}\,\text{J}` },
    ];
  }

  highlight(termId: string | null): void {
    this.display.emphasis = termId === 'L' || termId === 'omega' ? termId : null;
    this.dirty = true;
  }

  info(): InfoContent {
    return BODY_INFO;
  }

  guide(): GuideStep[] {
    return BODY_GUIDE;
  }

  legends(): LegendSpec[] {
    const { display, sim } = this;
    const used = STUFF_ORDER.filter((id) => sim.bricks.some((b) => b.stuff === id));
    return [
      {
        id: 'marks', title: 'Arrows and lines', kind: 'swatches',
        swatches: [
          { color: OMEGA_COLOR, label: 'rotation ω' }, { color: L_COLOR, label: 'angular momentum L' },
          ...(display.path ? [{ color: TRACE_COLOR, label: 'way of the thrown axis' }] : []),
          ...(display.main || display.ellipsoid ? [{ color: MAIN_COLOR, label: display.main ? 'main axes' : 'ellipsoid of the same inertia' }] : []),
        ],
      },
      { id: 'stuff', title: 'Cubes', kind: 'swatches', swatches: used.map((id) => ({ color: STUFF_COLOR[id]!, label: `${STUFF[id]!.name.toLowerCase()} ${STUFF[id]!.density} kg/m³` })) },
    ];
  }

  diagnostics(): Diagnostic[] {
    const { sim } = this;
    const drift = sim.energyDrift();
    const mine = invariants(matToSym(symToMat(sim.components())));
    const p = sim.top.principal.values;
    const own = p[0] + p[1] + p[2];
    return [
      {
        id: 'energy', label: sim.weighs() ? 'Energy with height' : 'Energy', value: `${fmt(sim.energy(), 4)} J`,
        // a step of fourth order at 60 rad/s and 1 ms has an error of about 0.06⁴ ≈ 1e-5 of what turns, but swings instead of growing; the presets stay below 2e-11
        ...(drift === null ? { detail: 'The motor puts energy in.' } : { drift, limit: 1e-6, driftKind: 'relative' as const, detail: `${sim.weighs() ? 'Rotation and height together; height counts from the held point. ' : ''}The drift counts from the start, or from the last push from outside.` }),
      },
      {
        id: 'momentum', label: sim.weighs() ? 'Vertical part of L' : 'Angular momentum', value: `${fmt(sim.weighs() ? (Math.abs(sim.L()[1]) < 1e-9 * norm(sim.L()) ? 0 : sim.L()[1]) : norm(sim.L()), 4)} kg·m²/s`,
        drift: sim.momentumDrift(), limit: sim.roundingLimit(), driftKind: 'relative',
        detail: sim.weighs() ? 'The weight cannot twist the body about the vertical.' : sim.torque !== 0 ? 'Compared with torque times time.' : 'In space, with its direction.',
      },
      {
        id: 'trace', label: 'Sum of the diagonal of I', value: `${fmt(mine.I1, 4)} kg·m²`, drift: (mine.I1 - own) / own, limit: 1e-13, driftKind: 'relative',
        detail: 'From the nine numbers in your axes, compared with the sum of the main moments. It must not depend on the axes.',
      },
      { id: 'speed', label: 'Rotation', value: `${fmt(norm(sim.omega()), 3)} rad/s = ${fmt(norm(sim.omega()) / (2 * Math.PI), 3)} turns/s` },
      ...(sim.pivot ? [] : [{ id: 'flips', label: 'Turned over', value: sim.flips === 1 ? 'once' : `${Math.max(0, sim.flips)} times`, detail: 'How often the rotation, seen from the body, went to the other end of the thrown axis.' }]),
    ];
  }

  probe(clientX: number, clientY: number): ProbeReading | null {
    if (this.grabbed !== null) return null;
    const { sim } = this;
    const f = this.view.facet(this.rayAt(clientX, clientY), sim);
    const brick = f && sim.brickAt(f.cube);
    if (!brick) return null;
    const v = cross(sim.omega(), scale(sim.place(f.point), EDGE));
    return { title: STUFF[brick.stuff]!.name, rows: [{ label: 'Mass of the cube', value: `${fmt(cubeMass(brick.stuff), 3)} kg` }, { label: 'Speed here', value: `${fmt(norm(v), 3)} m/s` }] };
  }

  // ------------------------------------------------------------------ presets and challenges
  presets(): PresetSpec[] {
    return BODY_PRESET_ORDER.map((id) => ({ id, title: BODY_PRESETS[id]!.title, description: BODY_PRESET_TEXT[id] ?? '' }));
  }

  private fresh(): void {
    this.grabbed = null;
    this.display = { ellipsoid: false, main: false, path: true, axes: false, emphasis: null, ghost: null, push: null };
    this.sphere = true;
    this.active = 'hand';
    this.motorWas = false;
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
    return BODY_CHALLENGE_ORDER.map((id) => ({ id, title: BODY_CHALLENGES[id]!.title, goal: BODY_CHALLENGES[id]!.goal, hint: BODY_CHALLENGE_HINT[id] ?? '' }));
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
    const { ellipsoid, main, path, axes } = this.display;
    return { ...this.sim.serialize(), view: { ellipsoid, main, path, axes, sphere: this.sphere, stuff: this.stuff, strength: this.strength } };
  }

  capture(): Promise<unknown> {
    return Promise.resolve({ ...(this.serialize() as object), camera: poseOf(this.camera, this.orbit), run: this.sim.running() });
  }

  deserialize(state: unknown): void {
    const r = this.sim.deserialize(state);
    if (!r.ok) throw new Error(r.reason);
    const s = state as { view?: Record<string, unknown> | null; camera?: unknown; run?: unknown };
    const v = s.view ?? {};
    this.grabbed = null; // another setup in the middle of a drag: what was held is gone
    Object.assign(this.display, { ellipsoid: v.ellipsoid === true, main: v.main === true, path: v.path !== false, axes: v.axes === true, ghost: null, push: null });
    this.sphere = v.sphere !== false;
    if (typeof v.stuff === 'string' && STUFF_ORDER.includes(v.stuff)) this.stuff = v.stuff;
    if (typeof v.strength === 'number' && v.strength >= 0.01 && v.strength <= MAX_PUSH) this.strength = v.strength;
    applyPose(this.camera, this.orbit, s.camera);
    if (s.run !== undefined && !this.sim.resume(s.run)) {
      this.sim.reset();
      this.ctx.toast(RUN_UNREADABLE);
    }
    this.motorWas = this.sim.motorOff();
    this.bump();
  }
}
