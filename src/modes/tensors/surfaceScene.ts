import * as THREE from 'three/webgpu';
import { fmt } from '../../physics/core/format';
import { distance, norm, type Vec3 } from '../../physics/core/vec3';
import { applyPose, poseOf } from '../../render/cameraPose';
import type {
  ChallengeSpec, ChallengeStatus, Diagnostic, FormulaSpec, GuideStep, InfoContent, LegendSpec, PaletteItem, ParamGroup, PresetSpec, ProbeReading, TimeInfo, ToolSpec,
} from '../mode';
import { RUN_UNREADABLE } from '../mode';
import { SceneBase, texNum, type ModeScene, type SceneHost } from '../sceneBase';
import { AXIS_COLORS, CARRY_COLOR, OBJECT_COLOR, PATH_COLOR, TARGET_COLOR, TRAIL_COLOR } from './colors';
import { GLYPHS } from './glyphs';
import { MapPanel } from './mapPanel';
import type { ActionResult } from './sim/common';
import {
  EYE, MAX_HEIGHT, MAX_RADIUS, MAX_ROW, MAX_WIDTH, MIN_WIDTH, SHAPES, SHAPE_ORDER, SURFACE_CHALLENGES, SURFACE_CHALLENGE_ORDER, SURFACE_DT, SURFACE_PRESETS, SURFACE_PRESET_ORDER, SURFACE_STEPS_PER_SECOND,
} from './sim/surfaceModel';
import { SURFACE_REGION, SurfaceSim } from './sim/surfaceSim';
import { SURFACE_CHALLENGE_HINT, SURFACE_GUIDE, SURFACE_INFO, SURFACE_PRESET_TEXT, SURFACE_TERMS } from './surfaceContent';
import { K_MAX } from './surfaceMesh';
import { SurfaceView, type SurfaceDisplay, type SurfaceHandle } from './surfaceView';

const OPENING = 'hill';
type Tool = 'hand' | 'hill' | 'path' | 'loop' | 'walk';
const TOOLS: readonly Tool[] = ['hand', 'hill', 'path', 'loop', 'walk'];
const DEG = 180 / Math.PI;
/** What a click without a pull makes. */
const CLICK_HEIGHT = 0.6;
/** Distance between the points of a drawn loop. */
const DRAWN = 0.08;
const WALK_KEYS: Record<string, [number, number]> = { w: [1, 0], s: [-1, 0], a: [0, -1], d: [0, 1], arrowup: [1, 0], arrowdown: [-1, 0], arrowleft: [0, -1], arrowright: [0, 1] };

type Grab =
  | { kind: 'height'; i: number; at: Vec3; N: Vec3; h0: number; from: number; fresh: boolean; moved: boolean }
  | { kind: 'hill' | 'start' | 'aim' | 'axis'; i: number; moved: boolean }
  | { kind: 'place' | 'loop' | 'radius' | 'draw'; moved: boolean }
  | { kind: 'look'; x: number; y: number };

/** The curved surface on screen: adapts `SurfaceSim` to pointer, keys and shared interface, and lets you stand on it. */
export class SurfaceScene extends SceneBase implements ModeScene {
  readonly sim: SurfaceSim;
  private readonly view: SurfaceView;
  private readonly panel: MapPanel;
  private readonly eye = new THREE.PerspectiveCamera(66, 1, 0.01, 200);
  private readonly keys = new Set<string>();
  private display: SurfaceDisplay = { axes: true, knobs: true, selected: null, turned: true, emphasis: null, sketch: null };
  private map = true;
  private active: Tool = 'hand';
  private grab: Grab | null = null;
  /** The last step on foot ended at the edge. */
  private stopped = false;
  private refused = false;
  private last = 0;
  private walked = 0;
  private dirty = true;

  protected override readonly aside = 0.04;

  constructor(host: SceneHost) {
    super(host, [6, 7.1, 11.6]);
    this.sim = new SurfaceSim(SURFACE_REGION, { passed: (id) => host.onPassed(id, SURFACE_CHALLENGES[id]?.title ?? id) });
    for (const id of SURFACE_CHALLENGE_ORDER) if (host.passed.has(id)) this.sim.passed.add(id);
    this.view = new SurfaceView(host.ctx.overlay, this.sim.region);
    this.panel = new MapPanel(host.ctx.overlay);
    this.scene.add(this.view.root);
    const up = (e: KeyboardEvent): void => void this.keys.delete(e.key.toLowerCase());
    const blur = (): void => this.keys.clear();
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    this.disposers.push(() => window.removeEventListener('keyup', up), () => window.removeEventListener('blur', blur));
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

  /** A ground with an edge has an underside, where every hill would look like a dent. */
  private flat(): boolean {
    return this.sim.shapeId === 'plane' || this.sim.shapeId === 'saddle';
  }

  // ------------------------------------------------------------------ time
  time(): TimeInfo {
    return { dt: SURFACE_DT, stepsPerSecond: SURFACE_STEPS_PER_SECOND, reversible: true, reverseNote: '', formatTime: (t) => `s = ${t.toFixed(1)} m` };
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
    const { sim, view, display } = this;
    const now = performance.now();
    const seconds = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    // in the challenge the angle is known only once the arrow is back
    display.turned = sim.challenge !== 'quarter' || sim.progress() >= 1;
    if (sim.me) this.walk(seconds);
    view.sync(sim, display);
    this.panel.visible = this.map;
    if (this.map) this.panel.draw(sim, display);
    this.dirty = false;
    let camera: THREE.PerspectiveCamera = this.camera;
    if (sim.me) {
      camera = this.eye;
      view.eye(camera, sim.surface.jet(sim.me.b), sim.me.look, sim.me.pitch, EYE);
    } else {
      this.orbit.maxPolarAngle = this.flat() ? Math.PI / 2 - 0.06 : Math.PI;
      this.orbit.update();
      camera.updateMatrixWorld();
    }
    view.updateLabels(camera);
    this.ctx.post.render(this.scene, camera);
  }

  private walk(seconds: number): void {
    let [ahead, side] = [0, 0];
    for (const k of this.keys) {
      ahead += WALK_KEYS[k]?.[0] ?? 0;
      side += WALK_KEYS[k]?.[1] ?? 0;
    }
    if (ahead === 0 && side === 0) {
      this.stopped = false;
      return;
    }
    const before = this.sim.me!.b;
    const free = this.sim.go(ahead, side, seconds);
    if (!free && !this.stopped) this.ctx.toast('That is the edge of the ground.', 'edge');
    this.stopped = !free;
    this.walked += distance(this.sim.surface.point(before), this.sim.surface.point(this.sim.me!.b));
    this.ctx.did('walk');
  }

  resize(width: number, height: number): void {
    this.resizeCamera(width, height);
    this.eye.aspect = width / height;
    this.eye.updateProjectionMatrix();
    this.view.resize(width, height);
  }

  settled(): boolean {
    return !this.dirty && this.keys.size === 0 && this.view.syncedWith(this.sim, this.display);
  }

  // ------------------------------------------------------------------ pointer
  protected override orbiting(): boolean {
    return this.sim.me === null;
  }

  private told(r: ActionResult): boolean {
    if (!r.ok && !this.refused) this.ctx.toast(r.reason);
    this.refused = !r.ok;
    return r.ok;
  }

  protected override onHover(ray: THREE.Ray | null): void {
    const { view, sim, active } = this;
    if (sim.me) {
      view.hot = null;
      return;
    }
    const hot = ray && (active === 'hand' || active === 'hill') ? view.pick(ray, sim) : null;
    view.hot = hot && (active === 'hand' || hot.startsWith('hill') || hot.startsWith('height')) ? hot : null;
    this.ctx.canvas.style.cursor = view.hot ? 'grab' : active !== 'hand' && ray && view.hit(ray, sim) ? 'crosshair' : '';
  }

  protected onDown(ray: THREE.Ray, e: PointerEvent): boolean {
    const { sim, view, active, display } = this;
    this.refused = false;
    this.grab = null;
    if (sim.me) {
      this.grab = { kind: 'look', x: e.clientX, y: e.clientY };
      this.ctx.canvas.style.cursor = 'grabbing';
      return true;
    }
    const spot = active === 'hand' || active === 'hill' ? view.pick(ray, sim) : null;
    if (spot && (active === 'hand' || spot.startsWith('hill') || spot.startsWith('height'))) this.take(spot, ray);
    else if (active !== 'hand') {
      const b = view.hit(ray, sim);
      if (!b) return false;
      if (active === 'hill') {
        const i = sim.hillAt(b);
        if (i === null && !this.told(sim.addHill(b, 1e-3, 0.5))) return true;
        display.selected = { kind: 'hill', i: i ?? sim.hills.length - 1 };
        this.pull(display.selected.i, ray, i === null);
      } else if (active === 'path') {
        // in the challenge there is one path, and its start is fixed
        const fresh = sim.challenge !== 'flag';
        if (fresh && !this.told(sim.addLaunch(b, sim.directionAt(b, 0)))) return true;
        display.selected = { kind: 'path', i: sim.launches.length - 1 };
        this.grab = { kind: 'aim', i: sim.launches.length - 1, moved: fresh };
      } else if (active === 'loop') {
        display.sketch = [b];
        this.grab = { kind: 'draw', moved: false };
      } else if (active === 'walk') {
        this.stand(b);
        return true;
      }
    } else {
      if (display.selected) {
        display.selected = null;
        this.bump();
      }
      return false;
    }
    this.ctx.canvas.style.cursor = 'grabbing';
    this.dirty = true;
    return true;
  }

  private take(spot: SurfaceHandle, ray: THREE.Ray): void {
    const [kind, n] = spot.split('-');
    const i = Number(n);
    if (kind === 'hill' || kind === 'height') this.display.selected = { kind: 'hill', i };
    if (kind === 'start' || kind === 'aim') this.display.selected = { kind: 'path', i };
    if (kind === 'height') this.pull(i, ray, false);
    else if (kind === 'hill' || kind === 'start' || kind === 'aim' || kind === 'axis') this.grab = { kind, i, moved: false };
    else if (kind === 'place' || kind === 'loop' || kind === 'radius') this.grab = { kind, moved: false };
    this.host.bump();
  }

  private facing(): THREE.Vector3 {
    return this.camera.position.clone().sub(this.orbit.target);
  }

  /** Begin to pull hill i up or down. */
  private pull(i: number, ray: THREE.Ray, fresh: boolean): void {
    const h = this.sim.hills[i]!;
    const N = this.sim.bare.normal(h.at);
    const from = this.view.heightAt(ray, h.at, N, this.facing()) ?? 0;
    this.grab = { kind: 'height', i, at: h.at, N, h0: h.height, from, fresh, moved: false };
  }

  protected onDrag(ray: THREE.Ray, e: PointerEvent): void {
    const { sim, view, grab: g } = this;
    if (!g || this.gone(g)) return;
    if (g.kind === 'look') {
      const perPixel = (1.7 * (this.eye.fov / DEG)) / this.ctx.canvas.clientHeight; // faster than the picture, to look round without lifting the finger
      sim.lookBy((e.clientX - g.x) * perPixel, (e.clientY - g.y) * perPixel);
      [g.x, g.y] = [e.clientX, e.clientY];
      return;
    }
    this.dirty = true;
    if (g.kind === 'height') {
      const y = view.heightAt(ray, g.at, g.N, this.facing());
      if (y === null || (!g.moved && Math.abs(y - g.from) < 0.03)) return;
      g.moved = true;
      this.told(sim.setHill(g.i, { height: g.h0 + y - g.from }, true));
      return;
    }
    g.moved = true;
    if (g.kind === 'axis') {
      const w = view.axisAt(ray, sim);
      if (w) sim.setAxis(g.i, w);
      return;
    }
    if (g.kind === 'aim') {
      const at = sim.launches[g.i]!.at;
      const w = view.tangent(ray, sim, at);
      if (w && norm(w) > 0.05) sim.setLaunch(g.i, { dir: sim.surface.pull(sim.surface.jet(at), w) });
      return;
    }
    const b = view.hit(ray, sim);
    if (!b) return;
    if (g.kind === 'hill') this.told(sim.setHill(g.i, { at: b }, true));
    else if (g.kind === 'start') this.told(sim.setLaunch(g.i, { at: b }));
    else if (g.kind === 'place') sim.setPlace(b);
    else if (g.kind === 'draw') {
      const line = this.display.sketch!;
      if (line.length < 500 && distance(line.at(-1)!, b) > DRAWN) line.push(b);
    } else if (sim.loop?.kind === 'circle') {
      if (g.kind === 'loop') sim.setLoop({ ...sim.loop, at: b });
      else sim.setLoop({ ...sim.loop, radius: norm(sim.bare.between(sim.loop.at, b, 0).db) });
    }
  }

  protected onRelease(): void {
    const { sim, display, grab: g, ctx } = this;
    this.grab = null;
    ctx.canvas.style.cursor = '';
    if (!g || g.kind === 'look' || this.gone(g)) return;
    if (g.kind === 'height') {
      if (g.fresh && !g.moved && !sim.setHill(g.i, { height: CLICK_HEIGHT }).ok) sim.setHill(g.i, { height: 0.5 * CLICK_HEIGHT });
      sim.settle();
      if (!g.fresh && !g.moved) return this.bump();
      this.done(g.fresh ? (sim.hills[g.i]!.height < 0 ? 'Add a dent' : 'Add a hill') : 'Change a hill', 'build');
    } else if (g.kind === 'draw') {
      const points = display.sketch!;
      display.sketch = null;
      // a click: a circle there
      this.told(sim.setLoop(points.length < 4 ? { kind: 'circle', at: points[0]!, radius: sim.loop?.kind === 'circle' ? sim.loop.radius : 0.7 } : { kind: 'drawn', points }));
      this.done('Draw a loop', 'paint');
    } else if (!g.moved) this.bump();
    else if (g.kind === 'hill') {
      sim.settle();
      this.done('Move a hill', 'build');
    } else if (g.kind === 'aim' || g.kind === 'start') this.done('Send a path', 'launch');
    else if (g.kind === 'loop' || g.kind === 'radius') this.done('Change the loop', 'paint');
    else this.done('Move the axes', 'axes');
  }

  /** What was held is no longer there: an undo, a preset or Delete came in the middle of the drag. */
  private gone(g: Grab): boolean {
    const { hills, launches, loop } = this.sim;
    return ((g.kind === 'hill' || g.kind === 'height') && !hills[g.i]) || ((g.kind === 'start' || g.kind === 'aim') && !launches[g.i]) || ((g.kind === 'loop' || g.kind === 'radius') && !loop) || (g.kind === 'draw' && !this.display.sketch);
  }

  private letGo(): void {
    this.grab = null;
    this.display.sketch = null;
    this.sim.settle();
    this.ctx.canvas.style.cursor = '';
  }

  private done(label: string, did: Parameters<SceneHost['ctx']['did']>[0]): void {
    if ((did === 'launch' || did === 'paint') && this.ctx.backwards()) this.ctx.toast('Time runs backwards, so nothing new sets out. Press B to turn it round.', 'backwards');
    this.bump();
    this.ctx.commit(label);
    this.ctx.did(did);
  }

  // ------------------------------------------------------------------ on foot
  private stand(b?: Vec3): void {
    const { sim } = this;
    let look: Vec3 | undefined;
    if (b) {
      // away from the camera, as if you had stepped into the picture
      const f = this.facing().negate();
      look = [f.x, f.y, f.z];
    }
    if (!this.told(sim.enter(b, look))) return;
    this.walked = 0;
    this.orbit.enabled = false;
    this.active = 'walk';
    this.view.hot = null;
    this.ctx.toast('W A S D to walk, drag to look around, E sends a path ahead, H hides the panels, Esc brings you back.', 'walk');
    this.bump();
  }

  private leave(): void {
    if (!this.sim.me) return;
    this.sim.leave();
    this.keys.clear();
    this.orbit.enabled = true;
    this.active = 'hand';
    this.ctx.canvas.style.cursor = '';
    this.bump();
  }

  private ahead(): void {
    const { sim } = this;
    if (!sim.me) return;
    if (sim.challenge === 'flag') return this.ctx.toast('In this challenge the path starts at the marked place.');
    const r = sim.addLaunch(sim.me.b, sim.surface.pull(sim.surface.jet(sim.me.b), sim.me.look));
    if (this.told(r)) this.done('Send a path ahead', 'launch');
  }

  // ------------------------------------------------------------------ tools and keys
  tools(): ToolSpec[] {
    if (this.sim.me) {
      return [
        { id: 'leave', label: 'Back up', glyph: GLYPHS.hand, hint: 'Look at the surface from outside again (Esc)', action: true },
        { id: 'ahead', label: 'Path ahead (E)', glyph: GLYPHS.path, hint: 'Send a straightest path in the direction you look, and walk along it', action: true },
      ];
    }
    return [
      { id: 'hand', label: 'Hand (V)', glyph: GLYPHS.hand, hint: 'Drag hills, starts of paths, the loop or your axes' },
      ...(this.sim.challenge === 'flag' ? [] : [{ id: 'hill', label: 'Hills and dents (S)', glyph: GLYPHS.hill, hint: 'Press on the ground and pull up or down' }]),
      { id: 'path', label: 'Straight path (T)', glyph: GLYPHS.path, hint: 'Press where it starts and drag where it goes' },
      { id: 'loop', label: 'Carry an arrow round (C)', glyph: GLYPHS.loop, hint: 'Draw a closed loop around which an arrow is carried; a click makes a circle' },
      { id: 'walk', label: 'Stand here (W)', glyph: GLYPHS.walk, hint: 'Click where you want to stand and walk around; you look away from the camera' },
      { id: 'main', label: 'Main axes (E)', glyph: GLYPHS.main, hint: 'Axes along the strongest and the weakest bending, one metre long: there the metric is the unit matrix', action: true },
      { id: 'clear', label: 'All paths away (X)', glyph: GLYPHS.erase, hint: 'Take all paths off the ground', action: true },
    ];
  }

  tool(): string {
    return this.active;
  }

  setTool(id: string): void {
    const { sim } = this;
    if (id === 'leave') return this.leave();
    if (id === 'ahead') return this.ahead();
    if (sim.me) return;
    if (id === 'main') {
      sim.mainAxes();
      this.display.axes = true;
      this.done('Main axes', 'axes');
    } else if (id === 'clear') {
      if (sim.challenge === 'flag') return this.ctx.toast('This path belongs to the challenge.');
      if (sim.launches.length === 0) return;
      this.letGo();
      while (sim.launches.length > 0) sim.removeLaunch(0);
      this.display.selected = null;
      this.bump();
      this.ctx.commit('All paths away');
    } else if (TOOLS.includes(id as Tool) && !(id === 'hill' && sim.challenge === 'flag')) {
      this.active = id as Tool;
      this.view.hot = null;
      this.bump();
    }
  }

  onKey(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const k = e.key.toLowerCase();
    if (this.sim.me) {
      if (WALK_KEYS[k]) this.keys.add(k);
      else if (k === 'e') {
        if (!e.repeat) this.ahead();
      } else return false;
      return true;
    }
    const id = { v: 'hand', s: 'hill', t: 'path', c: 'loop', w: 'walk', e: 'main', x: 'clear' }[k];
    if (id && !e.repeat) this.setTool(id);
    return id !== undefined;
  }

  shortcuts(): [string, string][] {
    return [['W A S D', 'Walk, when you stand on the ground'], ['E', this.sim.me ? 'Path ahead' : 'Main axes; when you stand on the ground: a path ahead'], ['Esc', 'Back up from the ground'], ['Delete', 'Take the chosen hill or path away']];
  }

  palette(): PaletteItem[] {
    return [];
  }

  place(): void {}

  edit(command: 'delete' | 'duplicate' | 'deselect'): void {
    const { selected } = this.display;
    if (command === 'deselect') {
      if (this.sim.me) return this.leave();
      this.letGo();
      this.display.selected = null;
      this.active = 'hand';
      this.bump();
    } else if (command === 'delete' && selected && !this.sim.me) {
      this.letGo();
      const r = selected.kind === 'hill' ? this.sim.removeHill(selected.i) : this.sim.removeLaunch(selected.i);
      this.refused = false;
      if (!this.told(r)) return;
      this.display.selected = null;
      this.bump();
      this.ctx.commit(selected.kind === 'hill' ? 'Take a hill away' : 'Take a path away');
    }
  }

  // ------------------------------------------------------------------ controls
  controls(): ParamGroup[] {
    const { sim, display } = this;
    const { selected } = display;
    const show = (id: 'axes' | 'knobs', label: string, hint: string): { id: string; label: string; hint: string; get(): boolean; set(v: boolean): void } => ({
      id, label, hint, get: () => display[id], set: (v) => { display[id] = v; this.bump(); },
    });
    const did = (r: ActionResult): void => {
      this.told(r);
      this.dirty = true;
    };
    const hill = selected?.kind === 'hill' ? sim.hills[selected.i] : undefined;
    const path = selected?.kind === 'path' ? sim.launches[selected.i] : sim.launches.length === 1 ? sim.launches[0] : undefined;
    const p = path ? sim.launches.indexOf(path) : -1;
    const h = selected?.i ?? 0;
    const fixed = sim.challenge === 'flag';
    return [
      {
        id: 'ground', title: 'The ground',
        note: hill ? 'The chosen hill.' : fixed ? 'It stays as it is in this challenge.' : `${sim.hills.length || 'No'} hill${sim.hills.length === 1 ? '' : 's'}. Pull one up with [S].`,
        choices: sim.challenge ? [] : [{ id: 'shape', label: 'On a', options: SHAPE_ORDER.map((value) => ({ value, label: SHAPES[value]!.name })), get: () => sim.shapeId, set: (v) => this.reshape(v), hint: 'Another shape starts bare.' }],
        params: hill && !fixed ? [
          { id: 'height', label: 'Height', symbol: 'h', unit: 'm', min: -MAX_HEIGHT, max: MAX_HEIGHT, step: 0.01, digits: 3, get: () => sim.hills[h]?.height ?? 0, set: (v) => did(sim.setHill(h, { height: v })) },
          { id: 'width', label: 'Width', symbol: 'w', unit: 'm', min: MIN_WIDTH, max: MAX_WIDTH, step: 0.01, digits: 3, get: () => sim.hills[h]?.width ?? 0, set: (v) => did(sim.setHill(h, { width: v })) },
        ] : [],
        actions: fixed ? [] : [
          ...(hill ? [{ id: 'remove-hill', label: 'Take it away', run: () => this.edit('delete') }] : []),
          ...(sim.hills.length > 0 ? [{ id: 'flat', label: 'All hills away', run: () => { while (sim.hills.length > 0) if (!sim.removeHill(sim.hills.length - 1).ok) break; display.selected = null; this.bump(); this.ctx.commit('All hills away'); } }] : []),
        ],
      },
      {
        id: 'paths', title: 'Straight paths',
        note: path ? undefined : sim.launches.length ? 'Choose one by clicking its start.' : 'Send one with [T].',
        params: path ? [
          { id: 'angle', label: 'Direction', symbol: '\\varphi', unit: '°', min: -180, max: 180, step: 0.1, digits: (v) => (Math.abs(v) >= 100 ? 4 : 3), get: () => (sim.launches[p] ? sim.angleOf(sim.launches[p]!) : 0), set: (v) => did(sim.setLaunch(p, { dir: sim.directionAt(sim.launches[p]!.at, v) })), hint: 'From the direction of u towards that of v.' },
          ...(fixed ? [] : [
            { id: 'count', label: 'Side by side', symbol: 'n', unit: '', min: 1, max: MAX_ROW, step: 1, digits: 2, get: () => sim.launches[p]?.count ?? 1, set: (v: number) => did(sim.setLaunch(p, { count: Math.round(v) })) },
            ...(path.count > 1 ? [{ id: 'gap', label: 'Distance between them', symbol: 'd', unit: 'm', min: 0.02, max: 0.4, step: 0.01, digits: 2, get: () => sim.launches[p]?.gap ?? 0.1, set: (v: number) => did(sim.setLaunch(p, { gap: v })) }] : []),
          ]),
        ] : [],
        actions: fixed || !sim.launches.length ? [] : [
          ...(selected?.kind === 'path' ? [{ id: 'remove-path', label: 'Take it away', run: () => this.edit('delete') }] : []),
          { id: 'clear', label: 'All paths away (X)', run: () => this.setTool('clear') },
        ],
      },
      {
        id: 'loop', title: 'An arrow round a loop',
        note: sim.loop ? undefined : 'Draw a loop with [C].',
        params: sim.loop?.kind === 'circle' ? [
          { id: 'radius', label: 'Radius along the bare shape', symbol: 'r', unit: 'm', min: 0.1, max: sim.shapeId === 'sphere' ? 5.9 : MAX_RADIUS, step: 0.001, digits: 4, get: () => (sim.loop?.kind === 'circle' ? sim.loop.radius : 0), set: (v) => { if (sim.loop?.kind === 'circle') did(sim.setLoop({ ...sim.loop, radius: v })); } },
        ] : [],
        actions: sim.loop ? [
          { id: 'again', label: 'Carry it round again', run: () => { did(sim.setLoop(sim.loop)); this.bump(); } },
          { id: 'no-loop', label: 'No loop', run: () => { did(sim.setLoop(null)); this.bump(); this.ctx.commit('No loop'); } },
        ] : [],
      },
      {
        id: 'axes', title: 'Your axes',
        note: 'Drag the white ball to another place, u′ and v′ to turn or stretch them.',
        toggles: [show('axes', 'Show them', 'With a white arrow that does not care about them')],
        params: [],
        actions: [
          { id: 'main', label: 'Main axes (E)', run: () => this.setTool('main') },
          { id: 'along', label: 'Along u and v', run: () => { sim.setJ([1, 0, 0, 1]); display.axes = true; this.done('Axes along u and v', 'axes'); } },
        ],
      },
      {
        id: 'picture', title: 'Picture',
        toggles: [
          { id: 'map', label: 'Map in u and v', get: () => this.map, set: (v) => { this.map = v; this.bump(); } },
          show('knobs', 'Dots on the hills', 'To take hold of them'),
        ],
        params: [],
        actions: sim.me ? [{ id: 'leave', label: 'Back up (Esc)', run: () => this.leave() }] : [{ id: 'stand', label: 'Stand at your axes', run: () => this.stand() }],
      },
    ];
  }

  private reshape(id: string): void {
    const { sim } = this;
    const lost = id !== sim.shapeId && sim.hills.length + sim.launches.length + (sim.loop ? 1 : 0) > 0;
    this.leave();
    this.letGo();
    this.refused = false;
    if (this.told(sim.setShape(id)) && lost) this.ctx.toast('Another shape starts bare. Undo brings the old one back.');
    this.display.selected = null;
    this.bump();
  }

  // ------------------------------------------------------------------ formulas and info
  formulas(): FormulaSpec[] {
    const { sim } = this;
    const terms = SURFACE_TERMS;
    const n = (x: number, digits = 3): string => texNum(Math.abs(x) < 5e-4 ? 0 : x, digits);
    const signed = (x: number): string => (x < 0 && n(x) !== '0' ? `- ${n(-x)}` : `+ ${n(x)}`);
    return [
      {
        id: 'metric', title: 'Length of a small step, in your axes', terms,
        tex: () => {
          const { g } = sim.metric();
          return String.raw`\mathrm ds^2 = \htmlData{term=metric}{${n(g[0])}}\,\mathrm du'^2 ${signed(2 * g[1])}\,\mathrm du'\,\mathrm dv' ${signed(g[2])}\,\mathrm dv'^2`;
        },
      },
      {
        id: 'arrow', title: 'The white arrow', terms,
        tex: () => {
          const a = sim.arrow();
          return String.raw`\htmlData{term=arrow}{\begin{pmatrix}${n(a.components[0])}\\${n(a.components[1])}\end{pmatrix}},\quad \htmlData{term=length}{\sqrt{\textstyle\sum g'_{ij}\,a^i a^j} = ${n(a.length)}\,\text{m}}`;
        },
      },
      {
        id: 'geodesic', title: 'Straight ahead', terms,
        tex: () => {
          const c = sim.metric().gamma;
          const table = (i: number): string => String.raw`\begin{pmatrix}${n(c[i]!, 2)} & ${n(c[i + 1]!, 2)}\\ ${n(c[i + 1]!, 2)} & ${n(c[i + 2]!, 2)}\end{pmatrix}`;
          return String.raw`\begin{gathered}\htmlData{term=path}{\ddot u^k} + \sum_{i,j}\htmlData{term=gamma}{\Gamma^k_{ij}}\,\dot u^i\,\dot u^j = 0\\ \scriptsize \htmlData{term=gamma}{\Gamma^{u'}} = ${table(0)}\quad \htmlData{term=gamma}{\Gamma^{v'}} = ${table(3)}\end{gathered}`;
        },
      },
      ...(sim.loop ? [{
        id: 'carry', title: 'Once around the loop', terms,
        tex: () => {
          const a = this.display.turned && !this.busy() ? sim.turned() : null;
          // a loop round the hole of the ring has no inside
          const inside = a !== null && sim.enclosed() === null ? '' : String.raw` = \iint \htmlData{term=K}{K}\,\mathrm dA`;
          return String.raw`\htmlData{term=carry}{\alpha}${inside}${a === null ? '' : ` = ${n(a * DEG, 4)}^\\circ`}`;
        },
      }] : []),
    ];
  }

  highlight(termId: string | null): void {
    this.display.emphasis = termId === 'arrow' || termId === 'length' ? 'arrow' : termId === 'metric' || termId === 'gamma' ? 'axes' : termId === 'path' || termId === 'carry' ? termId : null;
    this.dirty = true;
  }

  info(): InfoContent {
    return SURFACE_INFO;
  }

  guide(): GuideStep[] {
    return SURFACE_GUIDE;
  }

  legends(): LegendSpec[] {
    const { sim, display } = this;
    return [
      { id: 'K', title: 'Curvature K', kind: 'diverging', scale: 'asinh', min: -K_MAX, max: K_MAX, unit: '1/m²' },
      {
        id: 'marks', title: 'On the ground', kind: 'swatches',
        swatches: [
          ...(sim.launches.length ? [{ color: PATH_COLOR, label: 'straight paths' }] : []),
          ...(sim.loop ? [{ color: CARRY_COLOR, label: 'carried arrow' }] : []),
          ...(display.axes ? [{ color: AXIS_COLORS[0], label: 'u′' }, { color: AXIS_COLORS[1], label: 'v′' }, { color: OBJECT_COLOR, label: 'an arrow' }] : []),
          ...(sim.flag() ? [{ color: TARGET_COLOR, label: 'flag' }] : []),
          ...(sim.me || sim.trail.length > 3 ? [{ color: TRAIL_COLOR, label: 'your way' }] : []),
        ],
      },
    ];
  }

  /** Sums over the surface wait until the hand is off it. */
  private busy(): boolean {
    return this.sim.sculpting || (this.grab !== null && this.grab.kind !== 'look');
  }

  diagnostics(): Diagnostic[] {
    const { sim } = this;
    const out: Diagnostic[] = [];
    const busy = this.busy();
    const shown = (angle: number): string => `${fmt(Math.abs(angle) < 1e-6 ? 0 : angle * DEG, 4)}°`; // rounding is not a turn
    if (sim.rays.length) {
      out.push({
        id: 'paths', label: 'Straight paths', value: `${sim.rays.length} × ${sim.pathLength().toFixed(1)} m`, drift: sim.pathError(), limit: 1e-6, driftKind: 'absolute',
        detail: 'A straightest path keeps its speed of 1, and an arrow carried along it stays along it.',
      });
    }
    const turned = busy ? null : sim.turned(); // adding up the curvature inside takes too long for every frame of a drag
    if (turned !== null && this.display.turned) {
      const inside = sim.enclosed();
      const off = inside === null ? null : inside - turned - 2 * Math.PI * Math.round((inside - turned) / (2 * Math.PI));
      out.push({
        id: 'loop', label: 'Arrow turned', value: inside === null ? `${shown(turned)}, no inside` : `${shown(turned)}, ∬K dA ${shown(inside)}`,
        ...(off === null ? { detail: 'The loop goes round the ring or through its hole, so it encloses no area, and there is nothing to compare the angle with.' } : { drift: off, limit: 1e-5, driftKind: 'absolute' as const, detail: 'Two separate calculations: carrying the arrow, and adding up the curvature inside. They agree up to full turns.' }),
      });
    }
    const all = busy ? null : sim.total();
    if (all !== null) {
      const want = sim.shapeId === 'sphere' ? 4 * Math.PI : 0;
      out.push({ id: 'total', label: '∬K dA over everything', value: `${fmt(Math.abs(all) < 1e-9 ? 0 : all / Math.PI, 4)} π`, drift: all - want, limit: 1e-6, driftKind: 'absolute', detail: sim.shapeId === 'sphere' ? '4π for everything that can be kneaded from a ball.' : '0 for every ring.' });
    }
    const a = sim.arrow();
    out.push({ id: 'arrow', label: 'Length of the white arrow', value: `${fmt(a.length, 4)} m`, drift: (a.length - norm(a.w)) / norm(a.w), limit: 1e-12, driftKind: 'relative', detail: 'From metric and components in your axes, compared with its length in space.' });
    const { K, bends } = this.bending(sim.me?.b ?? sim.place);
    out.push({ id: 'K', label: sim.me ? 'K under your feet' : 'K at your axes', value: `${fmt(K, 3)} /m²`, detail: `Strongest and weakest bending: ${fmt(bends[0], 3)} and ${fmt(bends[1], 3)} /m. K is their product.` });
    if (sim.me) out.push({ id: 'walked', label: 'Walked', value: `${this.walked.toFixed(1)} m` });
    return out;
  }

  /** Curvature and the two main bendings at a base point; positive: bent away from the normal, like a hill. */
  private bending(b: Vec3): { K: number; bends: [number, number] } {
    const j = this.sim.surface.jet(b);
    const det = j.g[0] * j.g[2] - j.g[1] ** 2;
    const H = -(j.h[0] * j.g[2] - 2 * j.h[1] * j.g[1] + j.h[2] * j.g[0]) / (2 * det);
    const r = Math.sqrt(Math.max(0, H * H - j.K));
    const zero = (x: number): number => (Math.abs(x) < 5e-4 ? 0 : x); // the bells never quite end
    return { K: zero(j.K), bends: [zero(H + r), zero(H - r)] };
  }

  probe(clientX: number, clientY: number): ProbeReading | null {
    if (this.sim.me || this.grab) return null;
    const b = this.view.hit(this.rayAt(clientX, clientY), this.sim);
    if (!b) return null;
    const { K, bends } = this.bending(b);
    const [u, v] = this.sim.bare.coords(b);
    const round = this.sim.shapeId === 'sphere' || this.sim.shapeId === 'torus';
    const at = (x: number): string => (round ? `${(x * DEG).toFixed(0)}°` : `${x.toFixed(2)} m`);
    return {
      title: `u ${at(u)}, v ${at(v)}`,
      rows: [{ label: 'Curvature K', value: `${fmt(K, 3)} /m²` }, { label: 'Bending', value: `${fmt(bends[0], 3)} and ${fmt(bends[1], 3)} /m` }, { label: 'Above the bare shape', value: `${fmt(this.sim.surface.height(b) - this.sim.bare.height(b), 3)} m` }],
    };
  }

  // ------------------------------------------------------------------ presets and challenges
  presets(): PresetSpec[] {
    return SURFACE_PRESET_ORDER.map((id) => ({ id, title: SURFACE_PRESETS[id]!.title, description: SURFACE_PRESET_TEXT[id] ?? '' }));
  }

  /** The picture as a preset or challenge starts. */
  private fresh(): void {
    this.grab = null;
    // in a challenge your axes would only stand in the way
    this.display = { axes: this.sim.challenge === null, knobs: true, selected: null, turned: true, emphasis: null, sketch: null };
    this.map = true;
    this.active = 'hand';
    this.keys.clear();
    this.orbit.enabled = true;
    this.orbit.reset(); // it has a front, and could stand on the far side of a sphere
    this.bump();
  }

  loadPreset(id: string): void {
    if (this.sim.loadPreset(id)) this.fresh();
  }

  startFresh(): void {
    this.loadPreset(OPENING);
  }

  challenges(): ChallengeSpec[] {
    return SURFACE_CHALLENGE_ORDER.map((id) => ({ id, title: SURFACE_CHALLENGES[id]!.title, goal: SURFACE_CHALLENGES[id]!.goal, hint: SURFACE_CHALLENGE_HINT[id] ?? '' }));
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
    const { axes, knobs } = this.display;
    return { ...this.sim.serialize(), view: { axes, knobs, map: this.map } };
  }

  capture(): Promise<unknown> {
    return Promise.resolve({ ...(this.serialize() as object), camera: poseOf(this.camera, this.orbit), run: { ...this.sim.running(), walked: this.walked } });
  }

  deserialize(state: unknown): void {
    const r = this.sim.deserialize(state);
    if (!r.ok) throw new Error(r.reason);
    const s = state as { view?: Record<string, unknown> | null; camera?: unknown; run?: { walked?: unknown } };
    Object.assign(this.display, { axes: s.view?.axes !== false, knobs: s.view?.knobs !== false, selected: null, sketch: null });
    this.map = s.view?.map !== false;
    this.grab = null;
    applyPose(this.camera, this.orbit, s.camera);
    if (s.run !== undefined) {
      if (this.sim.resume(s.run)) this.walked = typeof s.run?.walked === 'number' && s.run.walked >= 0 ? s.run.walked : 0;
      else {
        this.sim.reset();
        this.ctx.toast(RUN_UNREADABLE);
      }
    }
    this.keys.clear();
    this.orbit.enabled = this.sim.me === null;
    if (this.sim.me) this.active = 'walk';
    else if (this.active === 'walk') this.active = 'hand';
    this.bump();
  }
}
