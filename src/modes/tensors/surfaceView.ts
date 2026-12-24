/**
 * The curved surface with what lies on it, one group placed by the sim's region (1 unit = 1 m of the surface): straightest paths, a carried arrow, the player's axes at one
 * place, hills to grab, the flag and the way of a walker.
 */
import * as THREE from 'three/webgpu';
import { addScaled, cross, dot, scale, type Vec3 } from '../../physics/core/vec3';
import type { Jet } from '../../physics/tensors/surface';
import { SolidArrow } from '../../render/arrow';
import { colouredInstances } from '../../render/buffers';
import { closest, onFacingPlane } from '../../render/dragging';
import { LabelLayer } from '../../render/labels';
import { FatLines } from '../../render/lines';
import { localRay, placeRoot } from '../../render/regionRoot';
import { AXIS_COLORS, CARRY_COLOR, LOOP_COLOR, OBJECT_COLOR, PATH_COLOR, TARGET_COLOR, TRAIL_COLOR } from './colors';
import { FLAG_NEAR, MAX_HILLS, MAX_LAUNCHES } from './sim/surfaceModel';
import { MARK, type SurfaceSim } from './sim/surfaceSim';
import { SurfaceMesh } from './surfaceMesh';

export interface SurfaceDisplay {
  axes: boolean;
  /** Dots on the hills, to be grabbed. */
  knobs: boolean;
  selected: { kind: 'hill' | 'path'; i: number } | null;
  /** The angle by which the arrow comes back may be shown. */
  turned: boolean;
  emphasis: string | null;
  /** A loop being drawn. */
  sketch: Vec3[] | null;
}

export type SurfaceHandle = `hill-${number}` | `height-${number}` | `start-${number}` | `aim-${number}` | 'axis-0' | 'axis-1' | 'place' | 'loop' | 'radius';

/** Length of a direction handle, and of the carried arrow. */
const AIM = 0.55;
const ARROW = 0.42;
/** What the axes show: this much of a coordinate step. */
const STEP_FLAT = 0.8;
const STEP_ROUND = 0.4;
const NEARER = 0.004;

/** An angle in degrees with one decimal. */
export const degrees = (radians: number): string => `${((radians * 180) / Math.PI).toFixed(1).replace('-', '−')}°`;

const V = (v: Vec3): THREE.Vector3 => new THREE.Vector3(...v);

export class SurfaceView {
  readonly root = new THREE.Group();
  hot: SurfaceHandle | null = null;
  private readonly labels: LabelLayer;
  private readonly mesh = new SurfaceMesh();
  private readonly paths = new FatLines({ width: 2.2, opacity: 0.95, nearer: NEARER });
  private readonly loop = new FatLines({ width: 1.8, opacity: 0.8, nearer: NEARER });
  private readonly carried = new FatLines({ width: 1.6, opacity: 0.75, nearer: NEARER });
  private readonly trail = new FatLines({ width: 2.6, opacity: 0.95, nearer: NEARER });
  private readonly marks = new FatLines({ width: 1.6, opacity: 0.9, nearer: NEARER });
  /** Balls: heads and starts of paths, hills, place, loop. */
  private readonly balls: THREE.InstancedMesh;
  private readonly arrow = new SolidArrow(CARRY_COLOR, 0.022);
  private readonly first = new SolidArrow(CARRY_COLOR, 0.014);
  private readonly mine = [new SolidArrow(AXIS_COLORS[0], 0.02), new SolidArrow(AXIS_COLORS[1], 0.02)];
  private readonly object = new SolidArrow(OBJECT_COLOR, 0.02);
  private readonly aims = Array.from({ length: MAX_LAUNCHES }, () => new SolidArrow(PATH_COLOR, 0.016));
  private readonly flag = new THREE.Group();
  private readonly spots: { id: SurfaceHandle; at: THREE.Vector3; reach: number }[] = [];
  private synced = '';
  private width = 1;
  private height = 1;

  constructor(overlay: HTMLElement, region: SurfaceSim['region']) {
    this.labels = new LabelLayer(overlay);
    placeRoot(this.root, region);
    this.balls = colouredInstances(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshStandardMaterial({ roughness: 0.5, emissive: '#ffffff', emissiveIntensity: 0.12 }), 45 + MAX_LAUNCHES + 2 * MAX_HILLS + 4);
    this.balls.frustumCulled = false;
    const cloth = new THREE.BufferGeometry();
    cloth.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.8, 0, 0, 0.46, 0, 0.44, 0.63, 0], 3));
    cloth.computeVertexNormals();
    const paint = new THREE.MeshBasicMaterial({ color: new THREE.Color(TARGET_COLOR).multiplyScalar(0.8), side: THREE.DoubleSide });
    this.flag.add(new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.8, 12).translate(0, 0.4, 0), paint), new THREE.Mesh(cloth, paint));
    const sun = new THREE.DirectionalLight('#ffffff', 2);
    sun.position.set(2, 5, 3);
    this.object.pale();
    for (const a of [this.object, ...this.mine]) a.through();
    this.root.add(new THREE.HemisphereLight('#ffffff', '#444a55', 2), sun, this.mesh.object, this.balls, this.flag);
    for (const l of [this.paths, this.loop, this.carried, this.trail, this.marks]) this.root.add(l.object);
    for (const a of [this.arrow, this.first, this.object, ...this.mine, ...this.aims]) this.root.add(a.object);
  }

  // ------------------------------------------------------------------ what follows the sim
  private key(sim: SurfaceSim, d: SurfaceDisplay): string {
    let steps = 0;
    for (const r of sim.rays) steps += r.steps;
    return `${sim.revision} ${steps} ${sim.progress()} ${this.hot} ${JSON.stringify(d.selected)} ${d.axes} ${d.knobs} ${d.turned} ${d.emphasis} ${d.sketch?.length}`;
  }

  sync(sim: SurfaceSim, d: SurfaceDisplay): void {
    this.mesh.update(sim.surface, sim.ground, sim.sculpting);
    const key = this.key(sim, d);
    if (key === this.synced) return;
    this.synced = key;
    const { surface } = sim;
    const lit = (term: string): number => (d.emphasis === null || d.emphasis === term ? 1 : 0.25);
    const balls: { at: Vec3; r: number; color: string; hot?: boolean }[] = [];
    this.spots.length = 0;
    const handle = (id: SurfaceHandle, at: Vec3, r: number, color: string, reach = 3 * r): void => {
      balls.push({ at, r, color, hot: this.hot === id });
      this.spots.push({ id, at: V(at), reach });
    };
    const standing = sim.me !== null;
    this.drawPaths(sim, d, lit('path'));
    for (const r of sim.rays) balls.push({ at: surface.point(r.now.b), r: 0.03, color: PATH_COLOR });
    // starts and directions
    this.aims.forEach((a, i) => {
      const l = sim.launches[i];
      a.object.visible = l !== undefined && !standing;
      if (!l || standing) return;
      const j = surface.jet(l.at);
      const dir = V(surface.push(j, l.dir)).normalize().multiplyScalar(AIM);
      const from = V(j.X).addScaledVector(V(j.n), 0.02);
      const tip = from.clone().add(dir);
      a.between(from, tip, (d.selected?.kind === 'path' && d.selected.i === i) || this.hot === `aim-${i}` ? 1 : 0.55);
      handle(`start-${i}`, j.X, 0.045, PATH_COLOR);
      this.spots.push({ id: `aim-${i}`, at: tip, reach: 0.14 });
    });
    this.drawHills(sim, d, handle, standing);
    this.drawLoop(sim, d, handle, lit('carry'), standing);
    this.drawAxes(sim, d, handle, lit, standing);
    this.drawTrail(sim);
    const f = sim.flag();
    this.flag.visible = f !== null;
    if (f) {
      const j = surface.jet(f);
      this.flag.position.set(...j.X);
      this.flag.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), V(j.n));
    }
    this.writeBalls(balls);
    this.writeLabels(sim, d, standing);
  }

  private drawPaths(sim: SurfaceSim, d: SurfaceDisplay, bright: number): void {
    let n = 0;
    for (const r of sim.rays) n += r.marks.length / MARK;
    const pos = new Float32Array(6 * n);
    const col = new Float32Array(6 * n);
    const c = new THREE.Color(PATH_COLOR);
    let o = 0;
    for (const r of sim.rays) {
      const k = bright * (d.selected?.kind === 'path' && d.selected.i !== r.launch ? 0.5 : 0.85);
      const m = r.marks;
      const now = sim.surface.point(r.now.b);
      for (let i = 0; i < m.length; i += MARK) {
        const last = i + MARK >= m.length;
        pos.set([m[i + 9]!, m[i + 10]!, m[i + 11]!, last ? now[0] : m[i + MARK + 9]!, last ? now[1] : m[i + MARK + 10]!, last ? now[2] : m[i + MARK + 11]!], o);
        col.set([k * c.r, k * c.g, k * c.b, k * c.r, k * c.g, k * c.b], o);
        o += 6;
      }
    }
    this.paths.set(pos, col);
  }

  private drawHills(sim: SurfaceSim, d: SurfaceDisplay, handle: (id: SurfaceHandle, at: Vec3, r: number, color: string, reach?: number) => void, standing: boolean): void {
    const pos: number[] = [];
    if (d.knobs && !standing) sim.hills.forEach((h, i) => {
      const N = sim.bare.normal(h.at);
      const top = sim.surface.point(h.at);
      const chosen = d.selected?.kind === 'hill' && d.selected.i === i;
      handle(`hill-${i}`, top, 0.04, chosen ? '#ffffff' : '#9fb0c2');
      if (!chosen) return;
      // a knob above it for the height, and a ring as wide as the hill
      const knob = addScaled(top, N, h.height >= 0 ? 0.32 : -0.32);
      handle(`height-${i}`, knob, 0.045, '#ffffff');
      pos.push(...top, ...knob, ...this.ring(sim, h.at, h.width));
    });
    const c = new THREE.Color('#dfe8f1').multiplyScalar(0.7);
    this.marks.set(pos, pos.map((_, i) => [c.r, c.g, c.b][i % 3]!));
    const f = sim.flag();
    if (f) {
      const ring = this.ring(sim, f, FLAG_NEAR);
      const g = new THREE.Color(TARGET_COLOR).multiplyScalar(0.8);
      this.marks.set([...pos, ...ring], [...pos.map((_, i) => [c.r, c.g, c.b][i % 3]!), ...ring.map((_, i) => [g.r, g.g, g.b][i % 3]!)]);
    }
  }

  private ring(sim: SurfaceSim, at: Vec3, radius: number): number[] {
    const j = sim.bare.jet(at);
    const out: number[] = [];
    let last: Vec3 | null = null;
    for (let i = 0; i <= 64; i++) {
      const a = (i * Math.PI) / 32;
      const b = sim.bare.onBase(addScaled(addScaled(at, j.t1, radius * Math.cos(a)), j.t2, radius * Math.sin(a)));
      const p = sim.bare.inside(b) ? sim.surface.point(b) : null;
      if (p && last) out.push(...last, ...p);
      last = p;
    }
    return out;
  }

  private drawLoop(sim: SurfaceSim, d: SurfaceDisplay, handle: (id: SurfaceHandle, at: Vec3, r: number, color: string, reach?: number) => void, bright: number, standing: boolean): void {
    const line = (points: readonly Vec3[]): number[] => {
      const out: number[] = [];
      let last: Vec3 | null = null;
      for (const b of points) {
        const p = sim.surface.point(b);
        if (last) out.push(...last, ...p);
        last = p;
      }
      return out;
    };
    const c = new THREE.Color(LOOP_COLOR).multiplyScalar(0.75 * bright);
    const paint = (l: FatLines, pos: number[], color: THREE.Color): void => l.set(pos, pos.map((_, i) => [color.r, color.g, color.b][i % 3]!));
    const r = sim.carried();
    if (d.sketch) paint(this.loop, line(d.sketch), c);
    else paint(this.loop, r ? line(r.points) : [], c);
    const shown = r !== null && !d.sketch;
    this.arrow.object.visible = this.first.object.visible = shown;
    if (!shown) return this.carried.set([], []);
    const n = r.points.length - 1;
    const now = Math.min(n, Math.round(sim.progress() * n));
    const tail = (i: number): { from: THREE.Vector3; to: THREE.Vector3 } => {
      const j = sim.surface.jet(r.points[i]!);
      const from = V(j.X).addScaledVector(V(j.n), 0.025);
      return { from, to: from.clone().addScaledVector(V(r.arrows[i]!), ARROW) };
    };
    const start = tail(0);
    this.first.between(start.from, start.to, 0.45 * bright);
    const here = tail(now);
    // not in the face of someone who stands there
    const close = sim.me !== null && V(sim.surface.point(sim.me.b)).distanceTo(here.from) < 0.45;
    this.arrow.between(here.from, here.to, close ? 0 : bright);
    // where it has been
    const pos: number[] = [];
    const every = Math.max(1, Math.round(n / 28));
    for (let i = every; i < now; i += every) {
      const a = tail(i);
      pos.push(...a.from.toArray(), ...a.from.lerp(a.to, 0.7).toArray());
    }
    paint(this.carried, pos, new THREE.Color(CARRY_COLOR).multiplyScalar(0.55 * bright));
    if (standing) return;
    if (sim.loop?.kind === 'circle') {
      handle('loop', sim.surface.point(sim.loop.at), 0.04, '#9fb0c2');
      handle('radius', sim.surface.point(r.points[Math.round(n / 2)]!), 0.055, LOOP_COLOR);
    }
  }

  private drawAxes(sim: SurfaceSim, d: SurfaceDisplay, handle: (id: SurfaceHandle, at: Vec3, r: number, color: string, reach?: number) => void, lit: (term: string) => number, standing: boolean): void {
    const on = d.axes && !standing;
    for (const a of [this.object, ...this.mine]) a.object.visible = on;
    if (!on) return;
    const j = sim.jet();
    const from = V(j.X).addScaledVector(V(j.n), 0.025);
    const k = this.step(sim);
    sim.myAxes().forEach((w, i) => {
      const tip = from.clone().addScaledVector(V(w), k);
      this.mine[i]!.between(from, tip, lit('axes'));
      this.spots.push({ id: `axis-${i as 0 | 1}`, at: tip, reach: 0.13 });
    });
    this.object.between(from, from.clone().add(V(sim.arrow().w)), lit('arrow'));
    handle('place', j.X, 0.05, '#ffffff');
  }

  private step(sim: SurfaceSim): number {
    return sim.surface.shape.kind === 'sphere' || sim.surface.shape.kind === 'torus' ? STEP_ROUND : STEP_FLAT;
  }

  private drawTrail(sim: SurfaceSim): void {
    const t = sim.trail;
    const pos: number[] = [];
    const c = new THREE.Color(TRAIL_COLOR).multiplyScalar(0.9);
    let last: Vec3 | null = null;
    const add = (b: Vec3): void => {
      const p = sim.surface.point(b);
      if (last) pos.push(...last, ...p);
      last = p;
    };
    for (let i = 0; i < t.length; i += 3) add([t[i]!, t[i + 1]!, t[i + 2]!]);
    if (sim.me) add(sim.me.b);
    this.trail.set(pos, pos.map((_, i) => [c.r, c.g, c.b][i % 3]!));
  }

  private writeBalls(balls: { at: Vec3; r: number; color: string; hot?: boolean }[]): void {
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    balls.forEach((b, i) => {
      const r = b.hot ? 1.5 * b.r : b.r;
      this.balls.setMatrixAt(i, m.makeScale(r, r, r).setPosition(...b.at));
      this.balls.setColorAt(i, c.set(b.color));
    });
    this.balls.count = balls.length;
    this.balls.visible = balls.length > 0;
    this.balls.instanceMatrix.needsUpdate = true;
    this.balls.instanceColor!.needsUpdate = true;
  }

  private writeLabels(sim: SurfaceSim, d: SurfaceDisplay, standing: boolean): void {
    const keep = new Set<string>();
    const label = (id: string, at: Vec3 | THREE.Vector3, html: string, offsetY = -14): void => {
      this.labels.set(id, this.root.localToWorld(at instanceof THREE.Vector3 ? at.clone() : V(at)), html, { offsetY });
      keep.add(id);
    };
    const tinted = (color: string, text: string): string => `<span style="color:${color}">${text}</span>`;
    if (d.axes && !standing) this.spots.forEach(({ id, at }) => {
      if (id === 'axis-0' || id === 'axis-1') label(id, at, tinted(AXIS_COLORS[id === 'axis-0' ? 0 : 1], id === 'axis-0' ? 'u′' : 'v′'));
    });
    const r = sim.carried();
    const turned = d.turned && sim.progress() >= 1 ? sim.turned() : null;
    if (r && turned !== null && !d.sketch && !standing) label('turned', sim.surface.point(r.points[0]!), tinted(CARRY_COLOR, `back, turned by ${degrees(turned)}`), 20);
    this.labels.prune(keep);
  }

  syncedWith(sim: SurfaceSim, d: SurfaceDisplay): boolean {
    return this.key(sim, d) === this.synced;
  }

  // ------------------------------------------------------------------ pointer
  /** Base point under a ray in world space. */
  hit(ray: THREE.Ray, sim: SurfaceSim): Vec3 | null {
    const r = localRay(this.root, ray);
    return sim.surface.hit(r.origin.toArray(), r.direction.normalize().toArray())?.b ?? null;
  }

  pick(ray: THREE.Ray, sim: SurfaceSim): SurfaceHandle | null {
    const r = localRay(this.root, ray);
    const best = closest(r, this.spots);
    if (!best) return null;
    // not through a hill in front of it
    const at = this.spots.find((s) => s.id === best)!.at;
    const front = sim.surface.hit(r.origin.toArray(), r.direction.clone().normalize().toArray());
    // (the tips of the axes may stick in the ground, and are drawn through it)
    return front && front.distance < at.distanceTo(r.origin) - (best.startsWith('axis') ? 1.5 : 0.25) ? null : best;
  }

  /** The tangent vector from a base point to where the pointer is in the plane that touches the surface there. */
  tangent(ray: THREE.Ray, sim: SurfaceSim, at: Vec3): Vec3 | null {
    const j = sim.surface.jet(at);
    const p = localRay(this.root, ray).intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(V(j.n), V(j.X)), new THREE.Vector3());
    return p && p.sub(V(j.X)).toArray();
  }

  /** Coordinate step that puts the tip of an axis under the pointer. */
  axisAt(ray: THREE.Ray, sim: SurfaceSim): Vec3 | null {
    const w = this.tangent(ray, sim, sim.place);
    return w && scale(w, 1 / this.step(sim));
  }

  /** How far above the bare base point the pointer is, along its normal. */
  heightAt(ray: THREE.Ray, at: Vec3, N: Vec3, facing: THREE.Vector3): number | null {
    const across = facing.clone().addScaledVector(V(N), -facing.dot(V(N)));
    if (across.lengthSq() < 1e-6) return null;
    const p = onFacingPlane(localRay(this.root, ray), across, V(at));
    return p && dot(p.sub(V(at)).toArray(), N);
  }

  /** The camera of someone standing at a base point, in world space. */
  eye(camera: THREE.PerspectiveCamera, j: Jet, look: Vec3, pitch: number, above: number): void {
    const n = V(j.n);
    camera.position.copy(this.root.localToWorld(V(addScaled(j.X, j.n, above))));
    const dir = V(look).multiplyScalar(Math.cos(pitch)).addScaledVector(n, Math.sin(pitch));
    const up = n.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(V(look), -Math.sin(pitch));
    const right = V(cross(look, j.n));
    camera.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, dir.negate()));
    camera.updateMatrixWorld();
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  updateLabels(camera: THREE.Camera): void {
    this.labels.update(camera, this.width, this.height);
  }

  dispose(): void {
    this.labels.dispose();
    this.mesh.dispose();
    for (const l of [this.paths, this.loop, this.carried, this.trail, this.marks]) l.dispose();
    for (const a of [this.arrow, this.first, this.object, ...this.mine, ...this.aims]) a.dispose();
    this.balls.geometry.dispose();
    (this.balls.material as THREE.Material).dispose();
    this.balls.dispose();
    this.flag.children.forEach((m) => ((m as THREE.Mesh).geometry.dispose(), ((m as THREE.Mesh).material as THREE.Material).dispose()));
  }
}
