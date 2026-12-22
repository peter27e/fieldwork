/**
 * Everything the wave lab shows, as one group placed by the sim's region. The sheet lies in the group's x–z plane (sheet x along x, sheet y
 * along −z, so y points away from the usual camera); height is up. The surface and the walls read the wave and the potential straight from the
 * solver's buffers on the GPU. The view only reads the sim.
 */
import * as THREE from 'three/webgpu';
import { Fn, abs, atan, clamp, exp, float, floor, fract, fwidth, int, max, min, mix, positionGeometry, select, smoothstep, step, texture, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { GpuWave, readOnly } from '../../gpu/waveSolver';
import { WAVE_ENERGY_EV } from '../../physics/quantum/units';
import type { Rect } from '../../physics/quantum/wave2d';
import { colormapTexture } from '../../render/colormapTexture';
import { Dots } from '../../render/dots';
import { LabelLayer } from '../../render/labels';
import { FatLines } from '../../render/lines';
import { placeRoot, planePointLocal } from '../../render/regionRoot';
import { EDGE_COLOR, HIT_COLOR, LAUNCH_COLOR, LOW_WALL_COLOR, TARGET_COLOR, WALL_COLOR, WELL_COLOR } from './colors';
import { EDGE_WIDTH, SHEET, eV } from './sim/waveModel';
import type { WaveSim } from './sim/waveSim';

/** A TSL node of any type (the TSL typings track node types; these helpers accept any). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

/** Height in nm of the largest |ψ|² at height setting 1. */
const WAVE_HEIGHT = 5;
/** Height of a very high wall; a wall of 3 eV has 63 % of it. */
const WALL_HEIGHT = 5;
const WALL_SCALE = eV(3);

export interface WaveDisplay {
  /** Factor on the height of the wave. */
  height: number;
  /** Exponent of the brightness: |ψ|²^gamma. */
  gamma: number;
  /** Hue shows the phase; otherwise one colour. */
  phase: boolean;
  /** Where the pointer's tool acts, sheet coordinates. */
  brush: { x: number; y: number; radius: number; color: string } | null;
  /** The packet being aimed. */
  aim: { x: number; y: number; kx: number; ky: number; sigma: number } | null;
  emphasis: string | null;
}

export interface WaveDetail {
  /** Squares along one side of the surface. */
  mesh: number;
}

const sheetPoint = (x: number, y: number, h = 0): THREE.Vector3 => new THREE.Vector3(x, h, -y);

export class WaveView {
  readonly root = new THREE.Group();
  /** |ψ|² drawn at full height and brightness. */
  peak = 1;
  private readonly labels: LabelLayer;
  private readonly L = SHEET;
  private surface: THREE.Mesh;
  private walls: THREE.Mesh;
  private readonly surfaceMaterial: THREE.NodeMaterial;
  private readonly wallMaterial: THREE.NodeMaterial;
  private readonly hue = colormapTexture('cyclic', 256);
  private readonly hits = new Dots({ size: 4.5, vertexColors: true, transparent: true, opacity: 0.95 });
  private readonly lines = new FatLines({ width: 1.4, opacity: 0.9 });
  private readonly thin = new FatLines({ width: 1, opacity: 0.45 });
  private readonly u = {
    peak: uniform(1),
    height: uniform(WAVE_HEIGHT),
    gamma: uniform(0.5),
    phase: uniform(1),
    energy: uniform(1),
    edge: uniform(1),
    wall: uniform(1),
  };
  private width = 1;
  private heightPx = 1;
  private synced = { revision: -1, medium: -1, hits: -1 };
  private overlayKey = '';
  private mesh = 0;
  /** The scale is that of a reading of the present wave. */
  private read = false;

  constructor(host: { overlay: HTMLElement }, private readonly wave: GpuWave, region: WaveSim['region']) {
    this.labels = new LabelLayer(host.overlay);
    placeRoot(this.root, region);
    this.surfaceMaterial = this.makeSurface();
    this.wallMaterial = this.makeWalls();
    this.surface = new THREE.Mesh(new THREE.BufferGeometry(), this.surfaceMaterial);
    this.walls = new THREE.Mesh(new THREE.BufferGeometry(), this.wallMaterial);
    this.walls.renderOrder = 1;
    this.hits.object.renderOrder = 3;
    this.hits.material.depthTest = false;
    this.lines.object.renderOrder = 4;
    this.lines.material.depthTest = false;
    this.thin.object.renderOrder = 2;
    for (const m of [this.surface, this.walls]) {
      m.frustumCulled = false; // the shader moves the vertices
      m.raycast = () => {};
    }
    this.root.add(this.surface, this.walls, this.thin.object, this.hits.object, this.lines.object);
    this.setDetail({ mesh: 384 });
  }

  setDetail(d: WaveDetail): void {
    if (d.mesh === this.mesh) return;
    this.mesh = d.mesh;
    for (const [m, squares] of [[this.surface, d.mesh], [this.walls, 512]] as const) {
      m.geometry.dispose();
      m.geometry = new THREE.PlaneGeometry(1, 1, squares, squares);
    }
  }

  // ------------------------------------------------------------------ shaders
  /** The four cells around sheet point p (nm) and their weights, for bilinear interpolation. Beyond the border the outermost cells count. */
  private corners(p: AnyNode): { index: AnyNode[]; weight: AnyNode[] } {
    const n = this.wave.n;
    const f: AnyNode = clamp(p.div(this.L / n).add(n / 2), 0, n - 1.001).toVar();
    const c: AnyNode = floor(f).toVar();
    const t: AnyNode = f.sub(c).toVar();
    const x = int(c.x).toVar();
    const y = int(c.y).toVar();
    const at = (i: number, j: number): AnyNode => y.add(j).mul(n).add(x.add(i));
    return {
      index: [at(0, 0), at(1, 0), at(0, 1), at(1, 1)],
      weight: [t.x.oneMinus().mul(t.y.oneMinus()), t.x.mul(t.y.oneMinus()), t.x.oneMinus().mul(t.y), t.x.mul(t.y)].map((w) => w.toVar()),
    };
  }

  /** (Re ψ, Im ψ, |ψ|²) at p. |ψ|² is interpolated by itself: between cells ψ turns, and the square of its mean would dip there. */
  private sampleWave(p: AnyNode): AnyNode {
    const psi = readOnly(this.wave.psi, 'vec2');
    const { index, weight } = this.corners(p);
    const out = vec3(0).toVar();
    for (let k = 0; k < 4; k++) {
      const v = psi.element(index[k]!).toVar();
      out.addAssign(vec3(v, v.dot(v)).mul(weight[k]!));
    }
    return out;
  }

  private sampleV(p: AnyNode): AnyNode {
    const medium = readOnly(this.wave.medium, 'vec4');
    const { index, weight } = this.corners(p);
    const V = float(0).toVar();
    for (let k = 0; k < 4; k++) V.addAssign(medium.element(index[k]!).z.mul(weight[k]!));
    return V;
  }

  /**
   * The highest V within two cells of p: what the flank of a wall belongs to. A painted wall has an edge three cells wide; with less reach
   * the foot of a high wall is coloured as a low one, in teeth along the grid.
   */
  private highestV(p: AnyNode): AnyNode {
    const medium = readOnly(this.wave.medium, 'vec4');
    const d = (2 * this.L) / this.wave.n;
    let out: AnyNode = float(0);
    for (const [x, y] of [[0, 0], [d, 0], [-d, 0], [0, d], [0, -d]]) {
      for (const i of this.corners(p.add(vec2(x!, y!))).index) out = max(out, medium.element(i).z);
    }
    return out;
  }

  /** Drawn height of a wall (V > 0) or depth of a well. */
  private relief(V: AnyNode): AnyNode {
    return float(1).sub(exp(abs(V).div(-WALL_SCALE))).mul(WALL_HEIGHT).mul(select(V.lessThan(0), -1, 1));
  }

  private base(): THREE.NodeMaterial {
    const mat = new THREE.NodeMaterial();
    mat.side = THREE.DoubleSide;
    mat.forceSinglePass = true;
    mat.fog = false;
    mat.lights = false;
    return mat;
  }

  private makeSurface(): THREE.NodeMaterial {
    const mat = this.base();
    const u = this.u;
    const p: AnyNode = positionGeometry.xy.mul(this.L);
    mat.positionNode = Fn(() => {
      const ground = min(this.relief(this.sampleV(p)), 0);
      const h = this.sampleWave(p).z.div(u.peak).mul(u.height);
      return vec3(p.x, ground.add(h), p.y.negate());
    })() as AnyNode;
    const q: AnyNode = varying(p);
    const well = new THREE.Color(WELL_COLOR);
    mat.fragmentNode = Fn(() => {
      const w = this.sampleWave(q).toVar();
      const b = clamp(w.z.div(u.peak), 1e-9, 1).pow(u.gamma).toVar();
      // atan(0, 0) is not defined; there is nothing to see there either
      const angle = select(w.z.greaterThan(1e-12), atan(w.y, w.x), float(0));
      const hue = texture(this.hue, vec2(angle.div(2 * Math.PI).add(1), 0.5)).rgb;
      const color = mix(vec3(0.42, 0.68, 0.95), hue, u.phase).mul(b);
      // the empty sheet: nearly black, a line every 5 nm, wells tinted, the absorbing edge slightly lighter
      const line = (v: AnyNode): AnyNode => float(1).sub(min(abs(fract(v.sub(0.5)).sub(0.5)).div(fwidth(v)), 1));
      const grid = max(line(q.x.div(5)), line(q.y.div(5))).mul(0.035);
      const depth = clamp(this.sampleV(q).negate().div(WALL_SCALE), 0, 1);
      const rim = step(this.L / 2 - EDGE_WIDTH, max(abs(q.x), abs(q.y))).mul(u.edge).mul(0.004);
      const ground = vec3(0.006, 0.008, 0.013).add(grid.add(rim)).add(vec3(well.r, well.g, well.b).mul(depth.mul(0.16)));
      return vec4(ground.mul(b.oneMinus()).add(color), 1);
    })() as AnyNode;
    return mat;
  }

  private makeWalls(): THREE.NodeMaterial {
    const mat = this.base();
    mat.transparent = true;
    mat.depthWrite = false;
    const u = this.u;
    const p: AnyNode = positionGeometry.xy.mul(this.L);
    // the outermost vertices stay on the ground, which closes a wall that runs to the border
    const inside = step(max(abs(p.x), abs(p.y)), this.L / 2 - 0.01);
    mat.positionNode = Fn(() => vec3(p.x, max(this.relief(this.sampleV(p)), 0).mul(inside), p.y.negate()))() as AnyNode;
    const q: AnyNode = varying(p);
    const [high, low] = [new THREE.Color(WALL_COLOR), new THREE.Color(LOW_WALL_COLOR)];
    mat.fragmentNode = Fn(() => {
      const V = this.sampleV(q).toVar();
      V.lessThan(0.02).discard();
      const color = mix(vec3(low.r, low.g, low.b), vec3(high.r, high.g, high.b), step(u.energy, this.highestV(q)));
      // the flanks, where V climbs from cell to cell, stand out against the flat top
      const flank = smoothstep(0.02, 0.4, fwidth(V).div(max(V, 0.5)));
      const a = mix(0.2, 0.4, flank).mul(u.wall);
      return vec4(color.mul(mix(0.75, 1, flank)), a);
    })() as AnyNode;
    return mat;
  }

  // ------------------------------------------------------------------ what follows the sim
  sync(sim: WaveSim, d: WaveDisplay, realSeconds: number): void {
    this.follow(sim, realSeconds);
    const u = this.u;
    u.peak.value = this.peak;
    u.height.value = WAVE_HEIGHT * d.height;
    u.gamma.value = d.gamma;
    u.phase.value = d.phase ? 1 : 0;
    u.edge.value = sim.edge ? 1 : 0;
    u.wall.value = d.emphasis === 'wall' ? 2 : 1;
    const p = sim.packets[0];
    u.energy.value = p ? 0.5 * (p.kx ** 2 + p.ky ** 2) : 0;
    this.walls.visible = sim.potential.V.some((v) => v > 0.02);
    if (sim.hits.length !== this.synced.hits || sim.revision !== this.synced.revision) this.syncHits(sim);
    this.syncOverlay(sim, d);
    this.synced = { revision: sim.revision, medium: sim.mediumRevision, hits: sim.hits.length };
  }

  /**
   * The scale follows the largest |ψ|² within a few tenths of a second, so a spreading wave stays visible. The legend shows it.
   * The first reading of a new or resumed wave is taken at once: there is nothing to follow from, and easing in from the
   * packets' height at t = 0 would make a loaded wave grow for a second.
   */
  private follow(sim: WaveSim, realSeconds: number): void {
    const target = sim.reading?.peak ?? packetPeak(sim);
    if (!(target > 1e-9)) return;
    const f = sim.reading && this.read ? 1 - Math.exp(-realSeconds / 0.25) : 1;
    this.read = sim.reading !== null;
    this.peak *= (target / this.peak) ** f;
  }

  syncedWith(sim: WaveSim): boolean {
    return sim.revision === this.synced.revision;
  }

  private syncHits(sim: WaveSim): void {
    const n = sim.hits.length;
    const pos = new Float32Array(3 * n);
    const col = new Float32Array(3 * n);
    const c = new THREE.Color(HIT_COLOR);
    const last = new THREE.Color('#ffffff');
    sim.hits.forEach((h, i) => {
      pos.set([h.x, 0.08, -h.y], 3 * i);
      const k = i === n - 1 && sim.measured ? last : c;
      const f = n > 1500 ? 0.55 : 0.8;
      col.set([k.r * f, k.g * f, k.b * f], 3 * i);
    });
    this.hits.set(pos, col);
  }

  private syncOverlay(sim: WaveSim, d: WaveDisplay): void {
    const w = sim.challenge ? sim.window() : null;
    const atStart = sim.stepIndex === 0 && !d.aim ? sim.packets : [];
    const found = sim.measured ? (sim.hits.at(-1) ?? null) : null;
    const key = JSON.stringify([w, atStart, found, d.brush, d.aim, sim.edge, this.root.matrixWorld.elements[0]]);
    if (key === this.overlayKey) return;
    this.overlayKey = key;
    const pos: number[] = [];
    const col: number[] = [];
    const thinPos: number[] = [];
    const thinCol: number[] = [];
    const keep = new Set<string>();
    const add = (a: THREE.Vector3, b: THREE.Vector3, color: string, thin = false): void => {
      const c = new THREE.Color(color);
      (thin ? thinPos : pos).push(a.x, a.y, a.z, b.x, b.y, b.z);
      (thin ? thinCol : col).push(c.r, c.g, c.b, c.r, c.g, c.b);
    };
    const loop = (points: THREE.Vector3[], color: string, thin = false): void => points.forEach((a, i) => add(a, points[(i + 1) % points.length]!, color, thin));
    const rect = (r: Rect, h: number): THREE.Vector3[] => [sheetPoint(r.x0, r.y0, h), sheetPoint(r.x1, r.y0, h), sheetPoint(r.x1, r.y1, h), sheetPoint(r.x0, r.y1, h)];
    const circle = (x: number, y: number, r: number, h: number): THREE.Vector3[] =>
      Array.from({ length: 48 }, (_, i) => sheetPoint(x + r * Math.cos((i * Math.PI) / 24), y + r * Math.sin((i * Math.PI) / 24), h));
    const label = (id: string, at: THREE.Vector3, html: string, offsetY = -14): void => {
      this.labels.set(id, this.root.localToWorld(at), html, { offsetY });
      keep.add(id);
    };

    const H = SHEET / 2;
    loop(rect({ x0: -H, y0: -H, x1: H, y1: H }, 0), EDGE_COLOR, true);
    if (sim.edge) {
      const i = H - EDGE_WIDTH;
      loop(rect({ x0: -i, y0: -i, x1: i, y1: i }, 0.02), EDGE_COLOR, true);
      label('edge', sheetPoint(-i + 3.2, -i - 1.4, 0), '<span class="dim">absorbing edge</span>', 0);
    }
    if (w) {
      loop(rect({ x0: w.x0, y0: Math.max(w.y0, -H + 0.1), x1: Math.min(w.x1, H - 0.1), y1: Math.min(w.y1, H - 0.1) }, 0.05), TARGET_COLOR);
      label('target', sheetPoint((w.x0 + Math.min(w.x1, H)) / 2, w.y1, 0), `<span style="color:${TARGET_COLOR}">counted here</span>`);
    }
    const arrow = (p: { x: number; y: number; kx: number; ky: number; sigma: number }, id: string): void => {
      const from = sheetPoint(p.x, p.y, 0.3);
      const to = sheetPoint(p.x + p.kx, p.y + p.ky, 0.3);
      loop(circle(p.x, p.y, p.sigma, 0.3), LAUNCH_COLOR);
      const k = Math.hypot(p.kx, p.ky);
      if (k > 0.15) {
        add(from, to, LAUNCH_COLOR);
        const dir = to.clone().sub(from).normalize();
        const side = new THREE.Vector3(-dir.z, 0, dir.x);
        const head = Math.min(0.9, 0.4 * k);
        for (const s of [1, -1]) add(to, to.clone().addScaledVector(dir, -head).addScaledVector(side, s * head * 0.5), LAUNCH_COLOR);
      }
      label(id, to, `<span style="color:${LAUNCH_COLOR}">${(0.5 * k * k * WAVE_ENERGY_EV).toPrecision(2)} eV</span>`);
    };
    if (d.aim) arrow(d.aim, 'aim');
    atStart.forEach((p, i) => arrow(p, `packet-${i}`));
    if (found) {
      loop(circle(found.x, found.y, 0.7, 0.1), HIT_COLOR);
      label('found', sheetPoint(found.x, found.y, 0.1), found.edge ? 'absorbed by the edge here' : 'found here');
    }
    if (d.brush) loop(circle(d.brush.x, d.brush.y, d.brush.radius, 0.15), d.brush.color);
    this.lines.set(pos, col);
    this.thin.set(thinPos, thinCol);
    this.labels.prune(keep);
  }

  // ------------------------------------------------------------------ pointer and labels
  /** The sheet point under a ray, or null beside the sheet. */
  pick(ray: THREE.Ray): { x: number; y: number } | null {
    const p = planePointLocal(this.root, ray, 0);
    return p && Math.abs(p.x) <= SHEET / 2 && Math.abs(p.z) <= SHEET / 2 ? { x: p.x, y: -p.z } : null;
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.heightPx = height;
  }

  updateLabels(camera: THREE.Camera): void {
    this.labels.update(camera, this.width, this.heightPx);
  }

  dispose(): void {
    this.labels.dispose();
    for (const m of [this.surface, this.walls]) m.geometry.dispose();
    this.surfaceMaterial.dispose();
    this.wallMaterial.dispose();
    this.hue.dispose();
    this.hits.dispose();
    this.lines.dispose();
    this.thin.dispose();
  }
}

/** |ψ|² in the middle of the first packet at t = 0. */
function packetPeak(sim: WaveSim): number {
  const p = sim.packets[0];
  return p ? 1 / (2 * Math.PI * p.sigma ** 2) / sim.packets.length : 1;
}
