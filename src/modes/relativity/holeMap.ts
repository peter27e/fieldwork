/**
 * The plane of the disk as a map: where everything is at one moment of the time of falling space, with its path. Drawn flat, or as the curved surface that has the
 * same distances as space around the hole (Flamm's paraboloid). One group, placed by the region of the sim.
 */
import * as THREE from 'three/webgpu';
import type { Region } from '../../physics/core/region';
import { cross, norm, type Vec3 } from '../../physics/core/vec3';
import { flamm, HORIZON, ISCO, PHOTON_SPHERE } from '../../physics/relativity/schwarzschild';
import { Dots } from '../../render/dots';
import { LabelLayer } from '../../render/labels';
import { FatLines } from '../../render/lines';
import { localRay, placeRoot } from '../../render/regionRoot';
import { BODY_COLOR, CLOCK_COLOR, HORIZON_COLOR, ISCO_COLOR, LIGHT_COLOR, PHOTON_COLOR, PILOT_COLOR, RULE_COLOR } from './colors';
import { fmtDuration } from './quantities';
import { DISK_INNER, DISK_OUTER, EYE_PHI, inPlane, MIN_R, type ItemSpec } from './sim/holeModel';
import { PAST, type HoleSim, type Item } from './sim/holeSim';

export interface MapDisplay {
  /** As the curved surface, or flat. */
  curved: boolean;
  selected: number | null;
  /** Something about to be put there. */
  ghost: ItemSpec | null;
  hot: number | null;
  /** Without the circle of light: a challenge asks for it. */
  secret: boolean;
}

/** Radius up to which the surface is drawn; its height is 0 at SHORE. */
const REACH = 40;
const SHORE = 30;
/** Length of the arrow for a speed of c. */
export const ARROW = 9;
const SPOKES = 32;
const RINGS = [2.5, 4, 5, 8, 10, 12.5, 15, 17.5, 20, 25, 30, 35, 40];
/** One point of a path per this much time. */
const EVERY = 0.5;
const TRAIL = 1200;

export const COLOR_OF: Record<ItemSpec['kind'], string> = { held: CLOCK_COLOR, body: BODY_COLOR, light: LIGHT_COLOR };

const linear = (hex: string): [number, number, number] => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

/** Lines collected as segments. */
class Segments {
  readonly at: number[] = [];
  readonly color: number[] = [];

  add(a: Vec3, b: Vec3, ca: readonly number[], cb: readonly number[] = ca): void {
    this.at.push(...a, ...b);
    this.color.push(ca[0]!, ca[1]!, ca[2]!, cb[0]!, cb[1]!, cb[2]!);
  }

  circle(r: number, y: number, color: readonly number[], n = 128): void {
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * k) / n;
      const b = (2 * Math.PI * (k + 1)) / n;
      this.add([r * Math.cos(a), y, r * Math.sin(a)], [r * Math.cos(b), y, r * Math.sin(b)], color);
    }
  }
}

export class HoleMap {
  readonly root = new THREE.Group();
  private readonly labels: LabelLayer;
  private readonly surface = new FatLines({ width: 1, opacity: 0.5 });
  private readonly marks = new FatLines({ width: 2.2 });
  private readonly trails = new FatLines({ width: 2, opacity: 0.95 });
  private readonly arrows = new FatLines({ width: 2.4 });
  private readonly ring = roundTexture((d) => 3.2 - Math.abs(d - 11));
  private readonly disc = roundTexture((d) => 14.5 - d);
  private readonly starts = new Dots({ size: 11, vertexColors: true, transparent: true, map: this.ring });
  private readonly heads = new Dots({ size: 13, vertexColors: true, transparent: true, map: this.disc });
  private readonly hole: THREE.Mesh;
  private readonly disk: THREE.Mesh;
  private built = '';
  private drawn = '';
  private curved = true;
  private width = 1;
  private height = 1;

  constructor(overlay: HTMLElement, region: Region) {
    placeRoot(this.root, region);
    this.labels = new LabelLayer(overlay);
    this.hole = new THREE.Mesh(new THREE.CircleGeometry(HORIZON, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide }));
    this.disk = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: '#ff9a4a', transparent: true, opacity: 0.03, side: THREE.DoubleSide, depthWrite: false }));
    this.starts.object.renderOrder = 3;
    this.heads.object.renderOrder = 4;
    this.root.add(this.disk, this.hole, this.surface.object, this.marks.object, this.trails.object, this.arrows.object, this.starts.object, this.heads.object);
  }

  heightAt(r: number): number {
    return this.curved ? flamm(Math.max(HORIZON, r)) - flamm(SHORE) : 0;
  }

  private lift(x: Vec3): Vec3 {
    return [x[0], this.heightAt(norm(x)) + 0.03, x[2]];
  }

  private build(secret: boolean): void {
    const lines = new Segments();
    const dim = linear(RULE_COLOR).map((c) => 0.55 * c);
    for (const r of RINGS) lines.circle(r, this.heightAt(r), dim);
    // r grows as the square of the step, so that the steep part near the horizon gets short pieces
    const N = 40;
    for (let k = 0; k < SPOKES; k++) {
      const a = (2 * Math.PI * k) / SPOKES;
      for (let j = 0; j < N; j++) {
        const [r0, r1] = [j, j + 1].map((i) => HORIZON + (REACH - HORIZON) * (i / N) ** 2) as [number, number];
        lines.add([r0 * Math.cos(a), this.heightAt(r0), r0 * Math.sin(a)], [r1 * Math.cos(a), this.heightAt(r1), r1 * Math.sin(a)], dim);
      }
    }
    this.surface.set(lines.at, lines.color);
    const marks = new Segments();
    marks.circle(HORIZON, this.heightAt(HORIZON) + 0.02, linear(HORIZON_COLOR));
    if (!secret) marks.circle(PHOTON_SPHERE, this.heightAt(PHOTON_SPHERE) + 0.02, linear(PHOTON_COLOR));
    marks.circle(ISCO, this.heightAt(ISCO) + 0.02, linear(ISCO_COLOR));
    this.marks.set(marks.at, marks.color);
    this.hole.position.y = this.heightAt(HORIZON);
    const profile: THREE.Vector2[] = [];
    for (let k = 0; k <= 24; k++) {
      const r = DISK_INNER + ((DISK_OUTER - DISK_INNER) * k) / 24;
      profile.push(new THREE.Vector2(r, this.heightAt(r)));
    }
    this.disk.geometry.dispose();
    this.disk.geometry = new THREE.LatheGeometry(profile, 96);
  }

  sync(sim: HoleSim, d: MapDisplay): void {
    this.curved = d.curved;
    const built = `${d.curved} ${d.secret}`;
    if (this.built !== built) {
      this.build(d.secret);
      this.built = built;
    }
    this.disk.visible = sim.disk;
    const state = JSON.stringify([sim.stepIndex, sim.revision, d]);
    if (state !== this.drawn) {
      this.drawn = state;
      this.draw(sim, d);
    }
  }

  private draw(sim: HoleSim, d: MapDisplay): void {
    const trails = new Segments();
    const arrows = new Segments();
    const starts: number[] = [];
    const startColors: number[] = [];
    const heads: number[] = [];
    const headColors: number[] = [];
    const keep = new Set<string>();
    const label = (id: string, x: Vec3, html: string, offsetY = 0): void => {
      this.labels.set(id, this.world(x), html, { offsetY });
      keep.add(id);
    };
    for (const i of sim.items) {
      const color = linear(COLOR_OF[i.spec.kind]);
      const chosen = i.id === d.selected || i.id === d.hot;
      const at = place(i);
      if (i.spec.kind !== 'held') this.trail(trails, i, color);
      const start = this.lift(inPlane(i.spec.r, i.spec.phi));
      if (i.spec.kind !== 'held') {
        starts.push(...start);
        startColors.push(...color.map((c) => (chosen ? 1.3 : 0.6) * c));
      }
      if (i.id === d.selected) this.arrow(arrows, i.spec, color);
      if (i.state !== 'far') {
        const p = this.lift(at);
        heads.push(...p);
        headColors.push(...color.map((c) => (chosen ? 1.4 : 1) * c));
        if (i.spec.kind !== 'light') label(`item-${i.id}`, p, `<b>${i.id}</b> ${fmtDuration(i.tau * sim.seconds())}${i.state === 'centre' ? ' · gone' : ''}`, 20);
      }
    }
    if (d.ghost) {
      const color = linear(COLOR_OF[d.ghost.kind]);
      starts.push(...this.lift(inPlane(d.ghost.r, d.ghost.phi)));
      startColors.push(...color);
      const tip = this.arrow(arrows, d.ghost, color);
      if (d.ghost.kind === 'body') label('ghost', tip, d.ghost.speed > 0 ? `${d.ghost.speed.toFixed(3)} c` : 'from rest', -14);
    }
    // flat: where you are. The curved surface has no place above it: there, the point of the disk's plane at your distance
    const flat = Math.hypot(sim.body.x[0], sim.body.x[2]);
    const [east, south] = flat > 1e-6 * norm(sim.body.x) ? [sim.body.x[0] / flat, sim.body.x[2] / flat] : [Math.cos(EYE_PHI), -Math.sin(EYE_PHI)];
    const you = d.curved ? this.lift([norm(sim.body.x) * east, 0, norm(sim.body.x) * south]) : sim.body.x;
    heads.push(...you);
    headColors.push(...linear(PILOT_COLOR));
    label('you', you, 'you', 18);
    label('horizon', [0, this.heightAt(HORIZON), -HORIZON], 'horizon', -8);
    this.trails.set(trails.at, trails.color);
    this.arrows.set(arrows.at, arrows.color);
    this.starts.set(starts, startColors);
    this.heads.set(heads, headColors);
    this.labels.prune(keep);
  }

  private trail(out: Segments, i: Item, color: readonly number[]): void {
    const { past } = i;
    const n = past.length / PAST;
    const points: Vec3[] = [];
    let slot = NaN;
    for (let k = n - 1; k >= 0 && points.length < TRAIL; k--) {
      const s = Math.floor(past[PAST * k]! / EVERY);
      if (s === slot && k !== 0) continue;
      slot = s;
      points.push(this.lift([past[PAST * k + 1]!, 0, past[PAST * k + 2]!]));
    }
    const shade = (k: number): number[] => color.map((c) => c * (0.25 + 0.75 * (1 - k / Math.max(points.length, 200))));
    for (let k = 1; k < points.length; k++) out.add(points[k - 1]!, points[k]!, shade(k - 1), shade(k));
  }

  /** An arrow on the surface from the start; returns its tip. */
  private arrow(out: Segments, s: ItemSpec, color: readonly number[]): Vec3 {
    const from = inPlane(s.r, s.phi);
    if (s.speed === 0) return this.lift(from);
    const a = s.phi + s.angle;
    const way: Vec3 = [Math.cos(a), 0, -Math.sin(a)];
    const l = ARROW * (s.kind === 'light' ? 0.55 : s.speed);
    const point = (t: number, side = 0): Vec3 => {
      const c = cross([0, 1, 0], way);
      return this.lift([from[0] + t * way[0] + side * c[0], 0, from[2] + t * way[2] + side * c[2]]);
    };
    const n = 12;
    for (let k = 0; k < n; k++) out.add(point((l * k) / n), point((l * (k + 1)) / n), color);
    const h = Math.min(0.8, 0.4 * l);
    out.add(point(l), point(l - h, 0.5 * h), color);
    out.add(point(l), point(l - h, -0.5 * h), color);
    return point(l);
  }

  private world(x: Vec3): THREE.Vector3 {
    return new THREE.Vector3(...x).applyMatrix4(this.root.matrixWorld);
  }

  /** Where a ray meets the map: r and φ, or null. */
  pointAt(ray: THREE.Ray): { r: number; phi: number } | null {
    const l = localRay(this.root, ray);
    const o = l.origin;
    const v = l.direction;
    const above = (t: number): number => o.y + t * v.y - this.heightAt(Math.hypot(o.x + t * v.x, o.z + t * v.z));
    const side = Math.sign(above(0));
    const far = o.length() + 1.5 * REACH;
    const n = 400;
    for (let k = 1; k <= n; k++) {
      let hi = (far * k) / n;
      if (Math.sign(above(hi)) === side) continue;
      let lo = (far * (k - 1)) / n;
      for (let j = 0; j < 40; j++) {
        const mid = 0.5 * (lo + hi);
        if (Math.sign(above(mid)) === side) lo = mid;
        else hi = mid;
      }
      const x = o.x + hi * v.x;
      const z = o.z + hi * v.z;
      const r = Math.hypot(x, z);
      return r <= 1.6 * REACH ? { r, phi: Math.atan2(-z, x) } : null;
    }
    return null;
  }

  /** What is under the pointer: the thing itself or its start. Distances on the screen, pixels. */
  pick(sim: HoleSim, camera: THREE.Camera, x: number, y: number): { id: number; part: 'thing' | 'start' } | null {
    let best: { id: number; part: 'thing' | 'start' } | null = null;
    let near = 14;
    const v = new THREE.Vector3();
    const test = (id: number, part: 'thing' | 'start', p: Vec3): void => {
      v.copy(this.world(this.lift(p))).project(camera);
      const d = Math.hypot(((v.x + 1) / 2) * this.width - x, ((1 - v.y) / 2) * this.height - y);
      if (v.z < 1 && d < near) {
        near = d;
        best = { id, part };
      }
    };
    for (const i of sim.items) {
      test(i.id, 'start', inPlane(i.spec.r, i.spec.phi));
      if (i.spec.kind !== 'held' && i.state !== 'far') test(i.id, 'thing', place(i));
    }
    return best;
  }

  updateLabels(camera: THREE.Camera): void {
    this.labels.update(camera, this.width, this.height);
  }

  hideLabels(): void {
    this.labels.prune(new Set());
    this.drawn = '';
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  dispose(): void {
    this.labels.dispose();
    for (const l of [this.surface, this.marks, this.trails, this.arrows]) l.dispose();
    for (const d of [this.starts, this.heads]) d.dispose();
    for (const m of [this.hole, this.disk]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.ring.dispose();
    this.disc.dispose();
  }
}

const place = (i: Item): Vec3 => [i.past[i.past.length - PAST + 1]!, 0, i.past[i.past.length - PAST + 2]!];

/** Nothing can be put closer than this. */
export const NEAREST: Record<ItemSpec['kind'], number> = { held: MIN_R, body: 2.01, light: 2.01 };

function roundTexture(alpha: (d: number) => number): THREE.DataTexture {
  const n = 32;
  const data = new Uint8Array(4 * n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) data.set([255, 255, 255, Math.round(255 * Math.min(1, Math.max(0, alpha(Math.hypot(i + 0.5 - n / 2, j + 0.5 - n / 2)))))], 4 * (j * n + i));
  const t = new THREE.DataTexture(data, n, n);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
