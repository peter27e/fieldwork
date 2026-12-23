import * as THREE from 'three/webgpu';
import { fmt } from '../../physics/core/format';
import { norm, normalize, scale, type Vec3 } from '../../physics/core/vec3';
import { aberrate } from '../../physics/relativity/lorentz';
import { traceSight } from '../../physics/relativity/photon';
import { circularRate, circularSpeed, staticRate } from '../../physics/relativity/schwarzschild';
import { applyPose, poseOf } from '../../render/cameraPose';
import type {
  ChallengeSpec, ChallengeStatus, Diagnostic, FormulaSpec, GuideStep, InfoContent, LegendSpec, PaletteItem, ParamGroup, PresetSpec, ProbeReading, TimeInfo, ToolSpec,
} from '../mode';
import { RUN_UNREADABLE } from '../mode';
import { SceneBase, texNum, type ModeScene, type SceneHost } from '../sceneBase';
import { BODY_COLOR, CLOCK_COLOR, HORIZON_COLOR, ISCO_COLOR, LIGHT_COLOR, PHOTON_COLOR } from './colors';
import { GLYPHS } from './glyphs';
import { HOLE_CHALLENGE_HINT, HOLE_GUIDE, HOLE_INFO, HOLE_PRESET_TEXT, HOLE_TERMS } from './holeContent';
import { eyeAxes, HoleEye, type EyeDisplay } from './holeEye';
import { ARROW, HoleMap, NEAREST } from './holeMap';
import { LookControls } from './lookControls';
import { fmtDistance, fmtDuration } from './quantities';
import {
  DISK_INNER, DISK_OUTER, HOLE_CHALLENGES, HOLE_CHALLENGE_ORDER, HOLE_DT, HOLE_ORDER, HOLE_SETTINGS, HOLE_STEPS_PER_SECOND, MAX_MASS, MAX_PUSH, MAX_R, MAX_SPEED, MIN_MASS, MIN_R, SGR_A, type HoleSetting, type ItemSpec,
} from './sim/holeModel';
import { HOLE_REGION, HoleSim, type ActionResult, type Item } from './sim/holeSim';
import { ViewNote } from './viewNote';

const OPENING = 'look';
const DEG = Math.PI / 180;
const FOV = 50;
const G = 9.80665;
const PUSH_KEYS = 'wasdeq';
const PLACING = { clock: 'held', throw: 'body', light: 'light' } as const;
type Tool = 'look' | keyof typeof PLACING;
const NAME: Record<ItemSpec['kind'], string> = { held: 'Clock', body: 'Thrown clock', light: 'Light' };

interface Display extends EyeDisplay {
  show: 'eye' | 'space';
  curved: boolean;
}
const NORMAL: Display = { show: 'eye', curved: true, bending: 1, colour: true, brightness: true };

/** The black hole on screen: through the eyes of someone near it, or as a map of space on which things can be thrown. */
export class HoleScene extends SceneBase implements ModeScene {
  readonly sim: HoleSim;
  private readonly look: LookControls;
  private readonly eye: HoleEye;
  private readonly map: HoleMap;
  private readonly note: ViewNote;
  private asked = 0;
  private display: Display = { ...NORMAL };
  private current: Tool = 'look';
  private selected: number | null = null;
  private ghost: ItemSpec | null = null;
  private hot: number | null = null;
  /** A start that is being dragged. */
  private moving: number | null = null;
  private readonly keys = new Set<string>();
  private dirty = true;
  /** The preset or challenge this scene began with; it gives the first look. */
  private from = `preset:${OPENING}`;

  constructor(host: SceneHost) {
    super(host, [4.5, 27, 29], [4.5, -6, 0]); // the hole a little to the left: the controls cover the right
    this.sim = new HoleSim(HOLE_REGION, { passed: (id) => host.onPassed(id, HOLE_CHALLENGES[id]?.title ?? id) });
    for (const id of HOLE_CHALLENGE_ORDER) if (host.passed.has(id)) this.sim.passed.add(id);
    this.look = new LookControls(this.ctx, { yaw: 0, pitch: 0, fov: FOV });
    this.eye = new HoleEye(this.ctx.overlay);
    this.map = new HoleMap(this.ctx.overlay, this.sim.region);
    this.note = new ViewNote(this.ctx.overlay);
    this.scene.add(this.map.root);
    const up = (e: KeyboardEvent): void => void this.keys.delete(e.key.toLowerCase());
    const blur = (): void => this.keys.clear();
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    this.disposers.push(() => window.removeEventListener('keyup', up), () => window.removeEventListener('blur', blur));
    this.loadPreset(OPENING);
  }

  dispose(): void {
    this.disposeBase();
    this.look.dispose();
    this.eye.dispose();
    this.map.dispose();
    this.note.dispose();
  }

  private bump(): void {
    this.dirty = true;
    this.host.bump();
  }

  private answer(r: ActionResult): boolean {
    if (!r.ok) this.ctx.toast(r.reason);
    return r.ok;
  }

  // ------------------------------------------------------------------ time
  time(): TimeInfo {
    return {
      dt: HOLE_DT, stepsPerSecond: HOLE_STEPS_PER_SECOND, reversible: false,
      reverseNote: 'what has crossed the horizon cannot come back. Press R to start again.',
      formatTime: (t) => `your clock ${fmtDuration(t * this.sim.seconds())}`,
    };
  }

  simTime(): number {
    return this.sim.time();
  }

  step(): void {
    const { sim } = this;
    const inside = sim.horizonTau !== null;
    const over = sim.ended;
    sim.steer = this.pushing();
    sim.step();
    if (!inside && sim.horizonTau !== null) this.ctx.toast('You have crossed the horizon. You felt nothing, and the sky is still there, but there is no way back');
    if (!over && sim.ended) this.ctx.toast('The centre. The theory ends here, and the picture with it. Press R to start again');
  }

  /** Where the held keys push, on the axes of the eye. */
  private pushing(): Vec3 {
    const k = (a: string, b: string): number => (this.keys.has(a) ? 1 : 0) - (this.keys.has(b) ? 1 : 0);
    const [ahead, side, up] = [k('w', 's'), k('d', 'a'), k('e', 'q')];
    if (!ahead && !side && !up) return [0, 0, 0];
    const f = this.look.forward();
    const r = this.look.right();
    const own = [ahead * f[0] + side * r[0], ahead * f[1] + side * r[1] + up, ahead * f[2] + side * r[2]] as const;
    const axes = eyeAxes(this.sim.body.x);
    return [0, 1, 2].map((i) => own[0] * axes[0][i]! + own[1] * axes[1][i]! + own[2] * axes[2][i]!) as Vec3;
  }

  /** Nothing but the hole in view: five directions, the middle and near the corners. */
  private dark(): boolean {
    const { sim } = this;
    if (sim.ended) return false;
    const { camera } = this.look;
    const tan = 0.8 * Math.tan((camera.fov * Math.PI) / 360);
    const axes = eyeAxes(sim.body.x);
    const back = scale(sim.beta(), -1);
    const v = new THREE.Vector3();
    return [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].every(([a, b]) => {
      const f = v.set(a! * tan * camera.aspect, b! * tan, -1).transformDirection(camera.matrixWorld).toArray();
      const own = [0, 1, 2].map((i) => f[0] * axes[0][i]! + f[1] * axes[1][i]! + f[2] * axes[2][i]!) as Vec3;
      const s = traceSight(sim.body.x, aberrate(normalize(own), back), [0, 1, 0], 1e-4);
      return s.fate === 'hole' && !(sim.disk && s.crossings.some((x) => norm(x) > DISK_INNER && norm(x) < DISK_OUTER));
    });
  }

  /** The challenge asks for the circle of light: the map does not show it until it is found. */
  private secret(): boolean {
    return this.sim.challenge === 'photonOrbit' && !this.sim.passed.has('photonOrbit');
  }

  reset(): void {
    this.sim.reset();
    this.dirty = true;
  }

  render(alpha: number): void {
    void alpha; // 120 steps a second: the eye moves by less than a pixel between two of them
    const { sim, display } = this;
    if (display.show === 'eye') {
      this.look.camera.updateMatrixWorld();
      this.eye.sync(sim, display, this.look.camera);
      this.eye.updateLabels(this.look.camera);
      const now = performance.now();
      if (now - this.asked > 200) {
        this.asked = now;
        this.note.set(this.dark() ? 'Every path of light you look along leads into the hole. The sky is behind you: drag to turn around.' : null);
      }
      this.ctx.post.render(this.eye.scene, this.look.camera);
    } else {
      this.note.set(null);
      this.orbit.update();
      this.camera.updateMatrixWorld();
      this.map.sync(sim, { curved: display.curved, selected: this.selected, ghost: this.ghost, hot: this.hot, secret: this.secret() });
      this.map.updateLabels(this.camera);
      this.ctx.post.render(this.scene, this.camera);
    }
    this.dirty = false;
  }

  resize(width: number, height: number): void {
    this.resizeCamera(width, height);
    this.look.resize(width, height);
    this.eye.resize(width, height);
    this.map.resize(width, height);
  }

  settled(): boolean {
    return !this.dirty;
  }

  // ------------------------------------------------------------------ pointer
  private show(what: Display['show']): void {
    // what the mouse holds on the map ends here
    this.ghost = null;
    if (this.moving !== null) {
      this.moving = null;
      this.ctx.commit('Move a start');
    }
    this.display.show = what;
    const eye = what === 'eye';
    this.look.enabled = eye;
    this.orbit.enabled = !eye;
    this.keys.clear();
    this.hot = null;
    if (eye) {
      this.map.hideLabels();
      this.current = 'look';
    } else this.eye.hideLabels();
    this.cursor();
    this.bump();
  }

  protected override orbiting(): boolean {
    return this.display.show === 'space';
  }

  private cursor(): void {
    this.ctx.canvas.style.cursor = this.current === 'look' ? '' : 'crosshair';
  }

  private screen(e: PointerEvent): [number, number] {
    const r = this.ctx.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  protected override onHover(ray: THREE.Ray | null): void {
    if (this.display.show === 'eye' || this.current !== 'look') return;
    const { pointer } = this;
    const hit = ray && pointer ? this.map.pick(this.sim, this.camera, ...pointer) : null;
    if ((hit?.id ?? null) !== this.hot) {
      this.hot = hit?.id ?? null;
      this.dirty = true;
    }
    this.ctx.canvas.style.cursor = hit ? (hit.part === 'start' ? 'grab' : 'pointer') : '';
  }

  /** Last place of the pointer on the canvas. */
  private pointer: [number, number] | null = null;
  private readonly track = ((): ((e: PointerEvent) => void) => {
    const f = (e: PointerEvent): void => void (this.pointer = this.screen(e));
    window.addEventListener('pointermove', f, { capture: true });
    this.disposers.push(() => window.removeEventListener('pointermove', f, { capture: true }));
    return f;
  })();

  protected onDown(ray: THREE.Ray, e: PointerEvent): boolean {
    if (this.display.show === 'eye') return false;
    this.track(e);
    if (this.current === 'look') {
      const hit = this.map.pick(this.sim, this.camera, ...this.screen(e));
      if (!hit) return false;
      this.select(hit.id);
      this.moving = hit.part === 'start' ? hit.id : null;
      if (this.moving !== null) this.ctx.canvas.style.cursor = 'grabbing';
      return true;
    }
    const p = this.map.pointAt(ray);
    if (!p) return false;
    const kind = PLACING[this.current];
    this.ghost = { kind, r: Math.max(NEAREST[kind], p.r), phi: p.phi, speed: kind === 'light' ? 1 : 0, angle: kind === 'light' ? Math.PI / 2 : 0 };
    this.dirty = true;
    return true;
  }

  protected onDrag(ray: THREE.Ray): void {
    const p = this.map.pointAt(ray);
    if (!p) return;
    this.dirty = true;
    if (this.moving !== null) {
      const i = this.sim.item(this.moving);
      if (i) this.sim.change(i.id, { r: Math.min(MAX_R, Math.max(NEAREST[i.spec.kind], p.r)), phi: p.phi });
      return;
    }
    const g = this.ghost;
    if (!g) return;
    if (g.kind === 'held') {
      this.ghost = { ...g, r: Math.max(MIN_R, p.r), phi: p.phi };
      return;
    }
    // from the start to the pointer, in the plane
    const dx = p.r * Math.cos(p.phi) - g.r * Math.cos(g.phi);
    const dy = p.r * Math.sin(p.phi) - g.r * Math.sin(g.phi);
    const l = Math.hypot(dx, dy);
    if (l < 0.4) this.ghost = { ...g, speed: g.kind === 'light' ? 1 : 0 };
    else this.ghost = { ...g, angle: Math.atan2(dy, dx) - g.phi, speed: g.kind === 'light' ? 1 : Math.min(MAX_SPEED, l / ARROW) };
  }

  protected onRelease(): void {
    if (this.moving !== null) {
      this.moving = null;
      this.cursor();
      this.bump();
      this.ctx.commit('Move a start');
      return;
    }
    const g = this.ghost;
    this.ghost = null;
    this.dirty = true;
    if (!g) return;
    const r = this.sim.add(g);
    if (!this.answer(r)) return;
    this.selected = r.ok ? (r.id ?? null) : null;
    this.bump();
    this.ctx.commit(g.kind === 'held' ? 'Put a clock' : g.kind === 'body' ? 'Throw a clock' : 'Send light');
    this.ctx.did('drop');
  }

  private select(id: number | null): void {
    if (this.selected === id) return;
    this.selected = id;
    this.bump();
  }

  /** The one thing there is, so that its values show without a click. */
  private only(): number | null {
    return this.sim.items.length === 1 ? this.sim.items[0]!.id : null;
  }

  private item(): Item | null {
    return this.sim.item(this.selected);
  }

  // ------------------------------------------------------------------ tools and keys
  tools(): ToolSpec[] {
    const eye = this.display.show === 'eye';
    return [
      { id: 'look', label: 'Look', glyph: GLYPHS.look, hint: 'Look around; on the map also pick and move things' },
      { id: 'clock', label: 'Clock (C)', glyph: GLYPHS.clock, hint: 'Press on the map: an engine holds this clock in place' },
      { id: 'throw', label: 'Throw (T)', glyph: GLYPHS.body, hint: 'Press on the map and drag: a clock with that speed' },
      { id: 'light', label: 'Light (L)', glyph: GLYPHS.ray, hint: 'Press on the map and drag: a flash of light in that direction' },
      { id: 'view', label: eye ? 'Open the map (V)' : 'Your eyes (V)', glyph: GLYPHS.map, hint: 'What you see from where you are, or a map of space', action: true },
      { id: 'fall', label: 'Fall (F)', glyph: GLYPHS.fall, hint: 'Turn your engine off', action: true },
    ];
  }

  tool(): string {
    return this.current;
  }

  setTool(id: string): void {
    if (id === 'view') {
      this.show(this.display.show === 'eye' ? 'space' : 'eye');
      this.ctx.did('view');
    } else if (id === 'fall') this.fall();
    else if (id === 'look' || id in PLACING) {
      if (id !== 'look' && this.display.show === 'eye') {
        this.show('space');
        this.ctx.toast('Things are put on the map. V brings you back');
      }
      this.current = id as Tool;
      this.cursor();
      this.bump();
    }
  }

  private fall(): void {
    if (this.answer(this.sim.release())) this.ctx.did('fly');
    this.bump();
  }

  private hold(): void {
    if (this.answer(this.sim.hold())) this.ctx.did('fly');
    this.bump();
  }

  private orbitNow(): void {
    if (this.answer(this.sim.orbit())) this.ctx.did('fly');
    this.bump();
  }

  onKey(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const k = e.key.toLowerCase();
    if (k.length === 1 && PUSH_KEYS.includes(k) && this.display.show === 'eye') {
      this.keys.add(k);
      this.ctx.did('fly');
      return true;
    }
    const id = { c: 'clock', t: 'throw', l: 'light', v: 'view', f: 'fall' }[k];
    if (id) {
      if (!e.repeat) this.setTool(this.current === id ? 'look' : id);
      return true;
    }
    if (k === 'x') this.hold();
    else if (k === 'o') this.orbitNow();
    else return false;
    return true;
  }

  shortcuts(): [string, string][] {
    return [['X', 'Hold still'], ['O', 'Go into orbit'], ['W A S D E Q', 'Push, as long as you hold it']];
  }

  palette(): PaletteItem[] {
    return [];
  }

  place(): void {}

  edit(command: 'delete' | 'duplicate' | 'deselect'): void {
    const i = this.item();
    if (command === 'deselect') {
      if (this.current !== 'look') this.setTool('look');
      else this.select(null);
    } else if (i && command === 'delete') {
      this.sim.remove(i.id);
      this.selected = null;
      this.bump();
      this.ctx.commit('Remove');
    } else if (i) {
      const r = this.sim.add({ ...i.spec, phi: i.spec.phi + 0.35 });
      if (!this.answer(r)) return;
      this.selected = r.ok ? (r.id ?? null) : null;
      this.bump();
      this.ctx.commit('Duplicate');
    }
  }

  // ------------------------------------------------------------------ controls
  controls(): ParamGroup[] {
    const { sim } = this;
    const toggle = (id: 'colour' | 'brightness' | 'curved', label: string, hint: string): { id: string; label: string; hint: string; get(): boolean; set(v: boolean): void } => ({
      id, label, hint, get: () => this.display[id], set: (v) => { this.display[id] = v; this.bump(); },
    });
    const eye = this.display.show === 'eye';
    return [
      {
        id: 'you', title: 'You',
        note: 'Distances in GM/c². The horizon is at 2.',
        params: [
          { id: 'r', label: 'Distance', symbol: 'r', unit: 'GM/c²', min: MIN_R, max: MAX_R, scale: 'log', digits: 4, get: () => sim.radius(), set: (v) => { sim.setEye({ r: v, lift: this.lift() }); this.dirty = true; }, hint: 'An engine holds you there' },
          { id: 'lift', label: 'Above the disk', symbol: '\\vartheta', unit: '°', min: -85, max: 85, step: 1, digits: 3, get: () => this.lift() / DEG, set: (v) => { sim.setEye({ r: Math.max(MIN_R, sim.radius()), lift: v * DEG }); this.dirty = true; } },
          { id: 'thrust', label: 'Thrust of the keys', symbol: 'a', unit: 'c⁴/GM', min: 0, max: MAX_PUSH, step: 0.01, digits: 3, get: () => sim.thrust, set: (v) => sim.setThrust(v), hint: 'W A S D and E Q push. Holding still at r = 10 takes 0.011.' },
        ],
        actions: [
          { id: 'hold', label: 'Hold still (X)', run: () => this.hold() },
          { id: 'fall', label: 'Fall (F)', run: () => this.fall() },
          { id: 'orbit', label: 'Orbit (O)', run: () => this.orbitNow() },
        ],
      },
      this.thing(),
      {
        id: 'picture', title: 'Picture',
        params: [],
        choices: [{ id: 'show', label: 'Show', options: [{ value: 'eye', label: 'Your eyes' }, { value: 'space', label: 'Map' }], get: () => this.display.show, set: (v) => { this.show(v as Display['show']); this.ctx.did('view'); } }],
        toggles: [
          { id: 'disk', label: 'Glowing disk', get: () => sim.disk, set: (v) => { sim.disk = v; sim.revision++; this.bump(); }, hint: 'Hot gas on circular orbits, from r = 6 to 18' },
          ...(eye
            ? [toggle('colour', 'Colour shift', 'Off: everything keeps its own colour'), toggle('brightness', 'Brightness shift', 'Off: brightness as next to the source')]
            : [toggle('curved', 'Space as a surface', 'A surface with the true distances of space around the hole. Off: flat')]),
        ],
      },
      {
        id: 'mass', title: 'Mass of the hole',
        note: 'It only sets the scale of lengths and times. The picture stays the same.',
        params: [{ id: 'mass', label: 'Mass', symbol: 'M', unit: 'suns', min: MIN_MASS, max: MAX_MASS, scale: 'log', digits: 3, get: () => sim.mass, set: (v) => { sim.setMass(v); this.dirty = true; } }],
        actions: [['ten', '10 suns', 10], ['sgr', 'Centre of our galaxy', SGR_A], ['m87', 'M87*', 6.5e9]].map(([id, label, m]) => ({
          id: id as string, label: label as string, run: () => { sim.setMass(m as number); this.bump(); this.ctx.commit('Mass of the hole'); },
        })),
      },
      {
        id: 'constants', title: 'Bending of light', whatIf: true,
        note: 'Only the picture changes. The shadow stays, and so does everything on the map.',
        params: [{ id: 'bending', label: 'Bending drawn', symbol: 's', unit: '', min: 0, max: 1, step: 0.01, digits: 3, ourValue: 1, get: () => this.display.bending, set: (v) => { this.display.bending = v; this.dirty = true; } }],
      },
    ];
  }

  /** Angle of the eye above the disk. */
  private lift(): number {
    const { x } = this.sim.body;
    return Math.asin(Math.min(1, Math.max(-1, x[1] / norm(x))));
  }

  /** Controls of the thing that is picked. */
  private thing(): ParamGroup {
    const { sim } = this;
    const i = this.item();
    if (!i) {
      return {
        id: 'thing', title: 'Things near the hole', params: [],
        note: sim.items.length > 0 ? 'Click one on the map to change it.' : 'Pick a clock, a throw or light on the left and press on the map.',
        ...(sim.items.length > 0 ? { actions: [{ id: 'clear', label: 'Remove all', run: () => { sim.clear(); this.selected = null; this.bump(); this.ctx.commit('Remove all'); } }] } : {}),
      };
    }
    const { id } = i;
    const { kind } = i.spec;
    const spec = (): ItemSpec => sim.item(id)?.spec ?? i.spec;
    const change = (s: Partial<ItemSpec>): void => {
      sim.change(id, s);
      this.dirty = true;
    };
    const params = [
      { id: 'item-r', label: 'Start: distance', symbol: 'r_0', unit: 'GM/c²', min: NEAREST[kind], max: MAX_R, scale: 'log' as const, digits: 4, get: () => spec().r, set: (v: number) => change({ r: v }) },
      { id: 'item-phi', label: 'Start: angle around', symbol: '\\varphi_0', unit: '°', min: -180, max: 180, step: 1, digits: 3, get: () => spec().phi / DEG, set: (v: number) => change({ phi: v * DEG }) },
    ];
    if (kind === 'body') params.push({ id: 'item-v', label: 'Speed', symbol: 'v_0', unit: 'c', min: 0, max: MAX_SPEED, step: 0.001, digits: 3, get: () => spec().speed, set: (v) => change({ speed: v }) });
    if (kind !== 'held') params.push({ id: 'item-angle', label: 'Direction', symbol: '\\alpha', unit: '°', min: -180, max: 180, step: 1, digits: 3, get: () => spec().angle / DEG, set: (v) => change({ angle: v * DEG }) });
    return {
      id: 'thing', title: `${NAME[kind]} ${id}`, params,
      note: kind === 'held' ? 'An engine holds it in place.' : 'Direction: 0° is outwards, 90° the way the disk turns.',
      actions: [
        ...(kind === 'body' ? [{
          id: 'circle', label: 'Circular orbit',
          run: () => {
            const { r } = spec();
            if (r <= 3.01) return this.ctx.toast('There is no orbit at r ≤ 3 GM/c²: it would have to be as fast as light');
            change({ speed: circularSpeed(r), angle: Math.PI / 2 });
            this.bump();
            this.ctx.commit('Circular orbit');
          },
        }] : []),
        ...(kind !== 'held' ? [{ id: 'again', label: 'Send again', run: () => change({}) }] : []),
        { id: 'remove', label: 'Remove', run: () => this.edit('delete') },
      ],
    };
  }

  // ------------------------------------------------------------------ formulas and info
  formulas(): FormulaSpec[] {
    const { sim } = this;
    const terms = HOLE_TERMS;
    const r = (): string => String.raw`\htmlData{param=r}{${texNum(sim.radius(), 4)}}`;
    return [
      {
        id: 'horizon', title: 'Radius of the horizon', terms,
        tex: () => String.raw`\htmlData{term=horizon}{r_\text{s}} = \frac{2\,G\,\htmlData{term=mass}{M}}{c^2} \approx 2.953\,\text{km}\cdot\htmlData{param=mass}{${texNum(sim.mass)}}`,
      },
      {
        id: 'rate', title: 'A clock held at your distance', terms,
        tex: () => (sim.radius() > 2
          ? String.raw`\htmlData{term=rate}{\frac{\mathrm d\tau}{\mathrm dt}} = \sqrt{1-\frac{2\,G\,M}{\htmlData{term=radius}{r}\,c^2}} = \sqrt{1-\frac{2}{${r()}}} \approx ${texNum(staticRate(sim.radius()))}`
          : String.raw`r = ${r()}\,\tfrac{GM}{c^2} < r_\text{s}:\ \text{nothing can be held here}`),
      },
      {
        id: 'orbit', title: 'A clock in orbit at your distance', terms,
        tex: () => (sim.radius() > 3
          ? String.raw`\htmlData{term=rate}{\frac{\mathrm d\tau}{\mathrm dt}} = \sqrt{1-\frac{3\,G\,M}{\htmlData{term=radius}{r}\,c^2}} = \sqrt{1-\frac{3}{${r()}}} \approx ${texNum(circularRate(sim.radius()))}`
          : String.raw`r = ${r()}\,\tfrac{GM}{c^2} \le 3\,\tfrac{GM}{c^2}:\ \text{no orbit here}`),
      },
    ];
  }

  highlight(): void {}

  info(): InfoContent {
    return HOLE_INFO;
  }

  guide(): GuideStep[] {
    return HOLE_GUIDE;
  }

  legends(): LegendSpec[] {
    const things = [{ color: CLOCK_COLOR, label: 'clock held in place' }, { color: BODY_COLOR, label: 'thrown clock' }, { color: LIGHT_COLOR, label: 'light' }];
    if (this.display.show === 'space') {
      return [{ id: 'map', title: 'Map', kind: 'swatches', swatches: [{ color: HORIZON_COLOR, label: 'horizon, r = 2' }, ...(this.secret() ? [] : [{ color: PHOTON_COLOR, label: 'light can circle, r = 3' }]), { color: ISCO_COLOR, label: 'last stable orbit, r = 6' }, ...things, ...(this.sim.disk ? [{ color: '#6b4420', label: 'glowing disk' }] : [])] }];
    }
    return [{ id: 'glow', title: 'Glow: temperature as seen, D·T', kind: 'swatches', swatches: [{ color: '#ff8a3a', label: '2500 K' }, { color: '#ffd1a3', label: '4500 K' }, { color: '#fff3ee', label: '6500 K' }, { color: '#a9c1ff', label: 'above 15 000 K' }] }];
  }

  diagnostics(): Diagnostic[] {
    const { sim } = this;
    const r = sim.radius();
    const percent = (x: number): string => `${(100 * x).toFixed(x < 0.1 ? 2 : 1)} %`;
    const hold = sim.holdThrust();
    const tide = (2 / r ** 3) * ((299792458 / sim.metres()) ** 2) * 1.8;
    const force = (a: number): string => (a >= 1e-3 * G ? `${fmt(a / G)} g` : `${fmt(a)} m/s²`);
    const out: Diagnostic[] = [
      { id: 'place', label: 'Distance r', value: `${fmt(r, 4)} GM/c²`, detail: `${fmtDistance(r * sim.metres())}. ${r > 2 ? `The horizon is at ${fmtDistance(2 * sim.metres())}.` : 'Inside the horizon.'}` },
      { id: 'rate', label: 'Your clock runs at', value: percent(sim.rate()), detail: 'Against the clocks far away. For a falling eye: against the time of space that falls in, which clocks far away show too.' },
      { id: 'far', label: 'Clock far away', value: fmtDuration(sim.T * sim.seconds()), detail: 'Started together with yours.' },
      hold === null
        ? { id: 'hold', label: 'Thrust to stay here', value: 'none is enough', detail: 'Inside the horizon every way leads inwards.' }
        : { id: 'hold', label: 'Thrust to stay here', value: force(hold), detail: 'What you would weigh in a ship that holds still. 1 g is your weight on Earth. Heavier holes pull more gently at the horizon.' },
      { id: 'tide', label: 'Pull from head to feet', value: force(tide), detail: 'Difference over 1.8 m for someone who falls straight in: 2GM/r³ · 1.8 m. From about 10 g on it tears people apart.' },
    ];
    if (sim.items.some((i) => i.spec.kind !== 'held') || !sim.held) {
      out.push({ id: 'drift', label: 'Drift of E and L', value: fmt(sim.drift(), 2), drift: sim.drift(), limit: 1e-7, driftKind: 'relative', detail: 'Energy and angular momentum of everything that moves freely: the largest change since the start. The steps are controlled to 1·10⁻¹⁰ each, and some hundred of them add up.' });
    }
    const i = this.item();
    if (i && i.spec.kind !== 'held') {
      const turns = Math.abs(i.swept) / (2 * Math.PI);
      out.push({ id: 'turns', label: `${NAME[i.spec.kind]} ${i.id}`, value: i.state === 'centre' ? 'fell in' : i.state === 'far' ? 'escaped' : `${turns.toFixed(2)} turns`, detail: `Between r = ${fmt(i.rMin, 4)} and ${fmt(i.rMax, 4)} so far.` });
      if (i.lapRate !== null) out.push({ id: 'lap', label: 'Its clock, over the last turn', value: percent(i.lapRate), detail: 'Against the clocks far away.' });
      const a = sim.advance(i);
      if (a) out.push({ id: 'advance', label: 'Orbit turns on by', value: `${fmt(a.measured / DEG, 4)}° per round`, drift: a.measured - a.exact, limit: 1e-3, driftKind: 'absolute', detail: `From one closest point to the next. The exact formula gives ${fmt(a.exact / DEG, 5)}°. The closest point is read off between two steps, which is good to about 10⁻³ rad.` });
    }
    return out;
  }

  probe(clientX: number, clientY: number): ProbeReading | null {
    if (this.display.show === 'eye') return null;
    const p = this.map.pointAt(this.rayAt(clientX, clientY));
    if (!p) return null;
    const rows = [{ label: 'r', value: `${fmt(p.r)} GM/c²` }];
    if (p.r > 2) rows.push({ label: 'clock held here', value: `${(100 * staticRate(p.r)).toFixed(1)} %` });
    if (p.r > 3) rows.push({ label: 'circular orbit', value: `${circularSpeed(p.r).toFixed(3)} c` });
    return { title: p.r > 2 ? 'Here' : 'Inside the horizon', rows };
  }

  // ------------------------------------------------------------------ presets and challenges
  presets(): PresetSpec[] {
    return HOLE_ORDER.map((id) => ({ id, title: HOLE_SETTINGS[id]!.title, description: HOLE_PRESET_TEXT[id] ?? '' }));
  }

  loadPreset(id: string): void {
    if (this.sim.loadPreset(id)) this.begin(`preset:${id}`);
  }

  private begin(from: string): void {
    const { show, look } = settingOf(from)!;
    this.from = from;
    this.moving = null;
    this.display = { ...NORMAL };
    this.selected = this.only();
    this.current = 'look';
    this.ghost = null;
    this.look.setHome(homeOf({ look }));
    this.show(show);
  }

  startFresh(): void {
    this.loadPreset(OPENING);
    this.orbit.reset();
  }

  challenges(): ChallengeSpec[] {
    return HOLE_CHALLENGE_ORDER.map((id) => ({ id, title: HOLE_CHALLENGES[id]!.title, goal: HOLE_CHALLENGES[id]!.goal, hint: HOLE_CHALLENGE_HINT[id] ?? '' }));
  }

  challengeStatus(): ChallengeStatus {
    return { active: this.sim.challenge, passed: this.sim.passed, progress: this.sim.status().text };
  }

  startChallenge(id: string | null): void {
    if (!this.sim.startChallenge(id)) return;
    if (id) this.begin(`challenge:${id}`);
    else this.bump();
  }

  // ------------------------------------------------------------------ persistence
  serialize(): unknown {
    return { ...this.sim.serialize(), view: { ...this.display, from: this.from } };
  }

  capture(): Promise<unknown> {
    return Promise.resolve({ ...(this.serialize() as object), camera: { look: this.look.pose(), orbit: poseOf(this.camera, this.orbit) }, run: this.sim.running() });
  }

  deserialize(state: unknown): void {
    const r = this.sim.deserialize(state);
    if (!r.ok) throw new Error(r.reason);
    const s = state as { view?: Record<string, unknown> | null; camera?: { look?: unknown; orbit?: unknown } | null; run?: unknown };
    const v = s.view ?? {};
    this.display = {
      show: v.show === 'space' ? 'space' : 'eye', curved: v.curved !== false, colour: v.colour !== false, brightness: v.brightness !== false,
      bending: typeof v.bending === 'number' && Number.isFinite(v.bending) ? Math.min(1, Math.max(0, v.bending)) : 1,
    };
    const from = typeof v.from === 'string' && settingOf(v.from) ? v.from : this.from;
    if (from !== this.from) {
      // a link has no camera: it opens with the look of the preset it began with
      this.look.setHome(homeOf(settingOf(from)!));
      this.from = from;
    }
    this.look.restore(s.camera?.look);
    applyPose(this.camera, this.orbit, s.camera?.orbit);
    if (s.run !== undefined && !this.sim.resume(s.run)) {
      this.sim.reset();
      this.ctx.toast(RUN_UNREADABLE);
    }
    if (!this.item()) this.selected = this.only();
    this.show(this.display.show);
  }
}

/** The preset or challenge behind 'preset:…' or 'challenge:…'; null if there is none. */
function settingOf(from: string): HoleSetting | null {
  const [kind, id] = from.split(':') as [string, string | undefined];
  const all = kind === 'preset' ? HOLE_SETTINGS : kind === 'challenge' ? HOLE_CHALLENGES : {};
  return id !== undefined && Object.hasOwn(all, id) ? all[id]! : null;
}

const homeOf = ({ look }: Pick<HoleSetting, 'look'>): { yaw: number; pitch: number; fov: number } => ({ yaw: (look?.yaw ?? 0) * DEG, pitch: 0, fov: look?.fov ?? FOV });
