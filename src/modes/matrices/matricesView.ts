/**
 * All Three.js visuals of Matrices mode in one group (`root`) that the host adds to its scene. Inside
 * `root` everything is in the sim's local units. It reads the sim and never changes it; camera, controls
 * and rendering belong to the host.
 *
 * Built-in materials only (docs/plans/game-engine-blueprint.md 6.1): whatever the map deforms hangs under
 * one group whose matrix is the map, so no shader has to know about it. Arrows are placed by their end
 * points instead, so their heads stay round.
 */
import * as THREE from 'three';
import type { Region } from '../../physics/core/region';
import type { Vec3 } from '../../physics/core/vec3';
import { column, identity3, mulVec3, type Mat3 } from '../../physics/matrices/mat3';
import { fmt } from '../../physics/core/format';
import { ResourceTracker } from '../../app/resources';
import { makeFloorGrid } from '../../render/floorGrid';
import { FatLines } from '../../render/lines';
import { LabelLayer } from '../../render/labels';
import { colormapLUT, sampleColormap } from '../../render/colormapTexture';
import { srgbDecode } from '../../render/colormaps';
import { localRay, placeRoot, planePointLocal } from '../../render/regionRoot';
import { CHALLENGES, cloudPoints, type MObject } from './sim/model';
import type { MatricesSim } from './sim/matricesSim';
import { pick, type MPick } from './pick';
import { BASIS_COLORS, CLOUD_COLOR, EIGEN_COLOR, SINGULAR_COLOR, SOURCE_COLOR, TARGET_COLOR, VECTOR_COLOR } from './colors';

export type Lattice = 'off' | 'plane' | '3d';

/** What the view is asked to show; the host owns these settings. */
export interface MatricesDisplay {
  reading: 'map' | 'flow';
  /** Map reading: the map as far as it has been played (A at the end). The flow shows the sim's own `flowMap`. */
  map: Mat3;
  lattice: Lattice;
  /** Outlines of the objects before the map. */
  ghosts: boolean;
  eigen: boolean;
  singular: boolean;
  selected: string | null;
}

/** How much detail the visuals get, chosen by the host; it never changes the simulation. */
export interface MatricesDetail {
  /** Fraction of the flow particles that is drawn. */
  drawFraction: number;
}

/** Colour maps on black start here, where they are already visibly lit. */
export const SPEED_CMAP_FROM = 0.25;
/** The speed colours span this ratio (log scale). */
const SPEED_DECADES = 2;
/** A streak shows the last STREAK_TIME time units of a particle's straight-line motion. */
const STREAK_TIME = 0.12;
/** Carried objects and the lattice disappear once a point of them is this many half-sizes away. */
const LEFT_REGION = 1.6;
/** The moving grid covers ± this many units, with lines one unit apart; faint, as it fills the whole view. */
const LATTICE = { off: 0, plane: 3, '3d': 2 } as const;
const LATTICE_OPACITY = { off: 0, plane: 0.26, '3d': 0.16 } as const;

/** Smallest 1, 2 or 5 times a power of ten that is ≥ x: a colour range that rarely changes. */
export function niceCeil(x: number): number {
  if (!(x > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(x));
  for (const m of [1, 2, 5]) if (x <= m * p * (1 + 1e-9)) return m * p;
  return 10 * p;
}

const UP = new THREE.Vector3(0, 1, 0);
const v3 = (p: Vec3): THREE.Vector3 => new THREE.Vector3(p[0], p[1], p[2]);
const IDENTITY = identity3();

/** Families of visuals that a hovered formula term can single out. */
type Family = 'basis0' | 'basis1' | 'basis2' | 'lattice' | 'bodies' | 'ghosts' | 'eigen' | 'singular' | 'particles' | 'target';
const TERM_FAMILIES: Record<string, Family[]> = {
  map: ['lattice', 'bodies', 'basis0', 'basis1', 'basis2'],
  col1: ['basis0'],
  col2: ['basis1'],
  col3: ['basis2'],
  point: ['ghosts'],
  det: ['bodies'],
  eigen: ['eigen'],
  sigma: ['singular'],
  rotation: ['singular', 'bodies'],
  velocity: ['particles'],
  start: ['particles'],
  carried: ['bodies', 'lattice'],
};
const DIMMED = 0.18;

/** An arrow between two points: shaft and head keep their thickness whatever the map does. */
class Arrow {
  readonly group = new THREE.Group();
  readonly material: THREE.MeshBasicMaterial;
  private shaft: THREE.Mesh;
  private head: THREE.Mesh;
  private knob: THREE.Mesh | null = null;

  constructor(geo: ArrowGeometry, color: string, private opts: { radius: number; opacity?: number; knob?: boolean }) {
    this.material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: opts.opacity ?? 1 });
    this.material.userData.base = opts.opacity ?? 1;
    this.shaft = new THREE.Mesh(geo.shaft, this.material);
    this.head = new THREE.Mesh(geo.head, this.material);
    this.group.add(this.shaft, this.head);
    if (opts.knob) {
      this.knob = new THREE.Mesh(geo.ball, this.material);
      this.knob.scale.setScalar(opts.radius * 2.6);
      this.group.add(this.knob);
    }
  }

  set(from: THREE.Vector3, to: THREE.Vector3): void {
    const d = to.clone().sub(from);
    const len = d.length();
    // a vector sent to (nearly) zero has no direction: only its knob stays, so it can be pulled out again
    const drawn = len > 1e-3;
    this.shaft.visible = this.head.visible = drawn;
    if (this.knob) this.knob.position.copy(to);
    if (!drawn) return;
    d.divideScalar(len);
    const q = new THREE.Quaternion().setFromUnitVectors(UP, d);
    const r = this.opts.radius;
    const headLen = Math.min(7 * r, 0.45 * len);
    this.shaft.quaternion.copy(q);
    this.shaft.position.copy(from);
    this.shaft.scale.set(r, len - headLen, r);
    this.head.quaternion.copy(q);
    this.head.position.copy(from).addScaledVector(d, len - headLen);
    this.head.scale.set(2.6 * r, headLen, 2.6 * r);
  }

  dispose(): void {
    this.material.dispose();
  }
}

/** Shared unit shapes, base at the origin and pointing along +y. */
interface ArrowGeometry {
  shaft: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  ball: THREE.BufferGeometry;
}

interface ObjectVisual {
  key: string;
  /** Under the mapped group. */
  image: THREE.Object3D;
  /** Under the source group. */
  ghost: THREE.Object3D;
  lines: FatLines[];
  arrows: Arrow[];
  disposables: { dispose(): void }[];
  faces?: THREE.MeshBasicMaterial;
}

export class MatricesView {
  readonly root = new THREE.Group();
  readonly labels: LabelLayer;
  /** Upper end of the stretch colours on spheres: |D·n| for unit vectors n. */
  stretchMax = 2;
  /** Speed at the upper end of the particle colours. */
  speedMax = 1;

  private readonly L: number;
  private res = new ResourceTracker();
  /** Everything the map deforms: this group's matrix is the map. */
  private mapped = new THREE.Group();
  private sources = new THREE.Group();
  private arrowGeo: ArrowGeometry;
  private ballGeo: THREE.SphereGeometry;
  private boxGeo: THREE.BoxGeometry;
  private dot: THREE.DataTexture;

  private basis: Arrow[];
  private basisGhost: Arrow[];
  private latticeLines = new FatLines({ width: 1 });
  private eigenLines = new FatLines({ width: 1.3 });
  private eigenMarks = new FatLines({ width: 4 });
  private singularLines = new FatLines({ width: 2.4 });
  private targetLines = new FatLines({ width: 2.2, dashed: true, dashSize: 0.09, gapSize: 0.06 });
  private markSource: Arrow;
  private markImage: Arrow;
  private points: THREE.Points;
  private streaks: THREE.LineSegments;
  private objects = new Map<string, ObjectVisual>();

  private latticeKind: Lattice | null = null;
  private stretchFor: Mat3 | null = null;
  private emph: string | null = null;
  private D: Mat3 = identity3();
  private columns: Mat3 = identity3();
  private pickable: readonly MObject[] = [];
  private ghostsShown = false;
  private detail: MatricesDetail = { drawFraction: 1 };
  private synced = { revision: -1, epoch: -1, step: -1 };
  private width = 1;
  private height = 1;
  private px = { w: 1, h: 1, dpr: 1 };

  constructor(ctx: { overlay: HTMLElement }, region: Readonly<Region>) {
    this.L = region.halfSize;
    placeRoot(this.root, region);
    this.root.updateMatrixWorld();
    this.labels = new LabelLayer(ctx.overlay);
    const shaft = this.res.track(new THREE.CylinderGeometry(1, 1, 1, 14, 1, true).translate(0, 0.5, 0));
    const head = this.res.track(new THREE.ConeGeometry(1, 1, 20).translate(0, 0.5, 0));
    this.ballGeo = this.res.track(new THREE.SphereGeometry(1, 64, 32));
    this.ballGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(3 * this.ballGeo.getAttribute('position').count), 3));
    this.arrowGeo = { shaft, head, ball: this.res.track(new THREE.SphereGeometry(1, 20, 12)) };
    this.boxGeo = this.res.track(new THREE.BoxGeometry(1, 1, 1));
    this.dot = this.res.track(dotTexture());

    this.mapped.matrixAutoUpdate = false;
    const floor = makeFloorGrid(this.L);
    this.res.track(floor.geometry);
    this.res.track(floor.material as THREE.Material);
    const box = this.res.track(new THREE.EdgesGeometry(new THREE.BoxGeometry(2 * this.L, 2 * this.L, 2 * this.L)));
    this.root.add(
      floor,
      new THREE.LineSegments(box, this.res.track(new THREE.LineBasicMaterial({ color: 0x1c242e }))),
      this.mapped,
      this.sources,
    );
    this.mapped.add(this.latticeLines.object);
    for (const l of this.allLines()) this.res.track(l);
    this.root.add(this.eigenLines.object, this.eigenMarks.object, this.singularLines.object, this.targetLines.object);

    this.basisGhost = BASIS_COLORS.map((c) => new Arrow(this.arrowGeo, c, { radius: 0.011, opacity: 0.35 }));
    this.basis = BASIS_COLORS.map((c) => new Arrow(this.arrowGeo, c, { radius: 0.022, knob: true }));
    this.markSource = new Arrow(this.arrowGeo, TARGET_COLOR, { radius: 0.02, opacity: 0.5 });
    this.markImage = new Arrow(this.arrowGeo, TARGET_COLOR, { radius: 0.024 });
    for (const a of [...this.basisGhost, ...this.basis, this.markSource, this.markImage]) {
      this.res.track(a);
      this.root.add(a.group);
    }
    const origin = new THREE.Vector3();
    this.basisGhost.forEach((a, j) => a.set(origin, new THREE.Vector3(+(j === 0), +(j === 1), +(j === 2))));

    // drawn after the opaque scene; additive, so their order among themselves does not matter
    this.points = new THREE.Points(
      this.res.track(new THREE.BufferGeometry()),
      this.res.track(new THREE.PointsMaterial({ size: 0.16, map: this.dot, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })),
    );
    this.streaks = new THREE.LineSegments(
      this.res.track(new THREE.BufferGeometry()),
      this.res.track(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending })),
    );
    this.points.frustumCulled = this.streaks.frustumCulled = false;
    this.root.add(this.streaks, this.points);
  }

  private allLines(): FatLines[] {
    return [this.latticeLines, this.eigenLines, this.eigenMarks, this.singularLines, this.targetLines];
  }

  // ------------------------------------------------------------------ frame
  /** Bring every visual up to date with the sim and the display settings. Call once per frame. */
  sync(sim: MatricesSim, d: MatricesDisplay): void {
    const flow = d.reading === 'flow';
    this.D = flow ? sim.flowMap : d.map;
    this.columns = flow ? sim.matrix() : d.map;
    const D = this.D;
    this.mapped.matrix.set(D[0], D[1], D[2], 0, D[3], D[4], D[5], 0, D[6], D[7], D[8], 0, 0, 0, 0, 1);
    this.mapped.matrixWorldNeedsUpdate = true;
    const atRest = D.every((x, i) => x === IDENTITY[i]);
    this.ghostsShown = d.ghosts && !atRest;
    this.pickable = sim.objects;

    const labels = new Set<string>();
    this.syncBasis(d, labels);
    this.syncLattice(d.lattice);
    this.syncObjects(sim, d, labels);
    this.syncEigen(sim, d.eigen || this.emph === 'eigen', labels);
    this.syncSingular(sim, d.singular || this.emph === 'sigma' || this.emph === 'rotation', labels);
    this.syncChallenge(sim, labels);
    this.syncParticles(sim, flow);
    this.labels.prune(labels);
    this.applyEmphasis();
    this.synced = { revision: sim.revision, epoch: sim.epoch, step: sim.stepIndex };
  }

  /** The visuals show the sim's current state (used by tests and screenshots to wait). */
  syncedWith(sim: MatricesSim): boolean {
    return sim.revision === this.synced.revision && sim.epoch === this.synced.epoch && sim.stepIndex === this.synced.step;
  }

  private label(id: string, at: THREE.Vector3, html: string, keep: Set<string>, offsetY = -14): void {
    this.labels.set(id, this.root.localToWorld(at.clone()), html, { offsetY });
    keep.add(id);
  }

  private syncBasis(d: MatricesDisplay, keep: Set<string>): void {
    const origin = new THREE.Vector3();
    for (const j of [0, 1, 2] as const) {
      const tip = v3(column(this.columns, j));
      this.basis[j]!.set(origin, tip);
      this.basisGhost[j]!.group.visible = d.ghosts;
      this.label(`basis-${j}`, tip, `<span style="color:${BASIS_COLORS[j]}">A·e${'₁₂₃'[j]}</span>`, keep);
    }
  }

  private syncLattice(kind: Lattice): void {
    const corner = LATTICE[kind] * Math.max(...[0, 1, 2].map((i) => Math.abs(this.D[3 * i]!) + Math.abs(this.D[3 * i + 1]!) + Math.abs(this.D[3 * i + 2]!)));
    if (kind !== this.latticeKind) {
      this.latticeKind = kind;
      const { positions, colors } = latticeGeometry(kind);
      this.latticeLines.set(positions, colors);
    }
    // far beyond the region it would only be a glare of lines
    this.latticeLines.object.visible = kind !== 'off' && corner <= 4 * LEFT_REGION * this.L;
  }

  // ------------------------------------------------------------------ objects
  private syncObjects(sim: MatricesSim, d: MatricesDisplay, keep: Set<string>): void {
    const ids = new Set(sim.objects.map((o) => o.id));
    for (const id of [...this.objects.keys()]) if (!ids.has(id)) this.removeObject(id);
    const D = this.D;
    const det = D[0] * (D[4] * D[8] - D[5] * D[7]) - D[1] * (D[3] * D[8] - D[5] * D[6]) + D[2] * (D[3] * D[7] - D[4] * D[6]);
    const tint = sampleColormap('diverging', det < 0 ? 0.12 : 0.88);
    if (sim.objects.some((o) => o.kind === 'sphere')) this.colourStretch();
    const origin = new THREE.Vector3();
    for (const o of sim.objects) {
      const key = JSON.stringify(o);
      let vis = this.objects.get(o.id);
      if (!vis || vis.key !== key) {
        if (vis) this.removeObject(o.id);
        vis = this.buildObject(o);
        vis.key = key;
        this.objects.set(o.id, vis);
      }
      const selected = o.id === d.selected;
      const anchor = o.kind === 'vector' ? o.v : o.center;
      const image = v3(mulVec3(D, anchor));
      const inside = Math.max(Math.abs(image.x), Math.abs(image.y), Math.abs(image.z)) <= LEFT_REGION * this.L;
      vis.image.visible = inside;
      vis.ghost.visible = this.ghostsShown;
      if (o.kind === 'vector') {
        vis.arrows[0]!.set(origin, image);
        vis.arrows[1]!.set(origin, v3(o.v));
      }
      if (vis.faces) {
        if (o.kind === 'cube') vis.faces.color.copy(tint);
        vis.faces.userData.base = (o.kind === 'cube' ? 0.11 : 0.32) * (selected ? 1.7 : 1);
      }
      for (const l of vis.lines) l.setWidth(selected ? 3.4 : l.material.userData.width as number);
      if (selected && inside) this.label(`object-${o.id}`, image, `<b>${KIND_NAMES[o.kind]}</b>`, keep, 16);
      else if (o.kind === 'vector' && inside) this.label(`object-${o.id}`, image, 'A·v', keep);
    }
  }

  private buildObject(o: MObject): ObjectVisual {
    const image = new THREE.Group();
    const ghost = new THREE.Group();
    const vis: ObjectVisual = { key: '', image, ghost, lines: [], arrows: [], disposables: [] };
    const lines = (width: number, positions: number[], colors: number[], parent: THREE.Object3D, opacity = 1): void => {
      const l = new FatLines({ width, opacity });
      l.material.userData.base = opacity;
      l.material.userData.width = width;
      l.set(positions, colors);
      l.setResolution(this.px.w, this.px.h, this.px.dpr);
      parent.add(l.object);
      if (parent === image) vis.lines.push(l);
      vis.disposables.push(l);
    };
    if (o.kind === 'vector') {
      const a = new Arrow(this.arrowGeo, VECTOR_COLOR, { radius: 0.02, knob: true });
      const g = new Arrow(this.arrowGeo, SOURCE_COLOR, { radius: 0.014, opacity: 0.7 });
      vis.arrows.push(a, g);
      vis.disposables.push(a, g);
      image.add(a.group);
      ghost.add(g.group);
      // arrows are placed by their end points, so they hang beside the mapped group, not in it
      this.root.add(image);
      this.sources.add(ghost);
      return vis;
    }
    image.position.set(...o.center);
    ghost.position.set(...o.center);
    if (o.kind === 'cube') {
      image.scale.setScalar(o.size);
      ghost.scale.setScalar(o.size);
      const m = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false });
      vis.faces = m;
      vis.disposables.push(m);
      image.add(new THREE.Mesh(this.boxGeo, m));
      lines(2.2, CUBE_EDGES.positions, CUBE_EDGES.colors, image);
      lines(1, CUBE_EDGES.positions, plain(CUBE_EDGES.positions, SOURCE_COLOR), ghost, 0.8);
    } else if (o.kind === 'sphere') {
      image.scale.setScalar(o.radius);
      ghost.scale.setScalar(o.radius);
      const m = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false });
      vis.faces = m;
      vis.disposables.push(m);
      image.add(new THREE.Mesh(this.ballGeo, m));
      lines(1, GRATICULE, plain(GRATICULE, '#d5e2ee'), image, 0.4);
      lines(1, GREAT_CIRCLES, plain(GREAT_CIRCLES, SOURCE_COLOR), ghost, 0.8);
    } else {
      const local = cloudPoints({ ...o, center: [0, 0, 0] });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(local, 3));
      const pts = (color: string, size: number, opacity: number): THREE.Points => {
        const m = new THREE.PointsMaterial({ color, size, map: this.dot, transparent: true, opacity, depthWrite: false });
        m.userData.base = opacity;
        vis.disposables.push(m);
        return new THREE.Points(geo, m);
      };
      vis.disposables.push(geo);
      const p = pts(CLOUD_COLOR, 0.16, 0.95);
      p.frustumCulled = false;
      image.add(p);
      ghost.add(pts(SOURCE_COLOR, 0.09, 0.5));
    }
    this.mapped.add(image);
    this.sources.add(ghost);
    return vis;
  }

  private removeObject(id: string): void {
    const v = this.objects.get(id);
    if (!v) return;
    v.image.removeFromParent();
    v.ghost.removeFromParent();
    for (const x of v.disposables) x.dispose();
    this.objects.delete(id);
  }

  /** Colour the shared unit sphere by how much the map stretches each direction n: |D·n|. */
  private colourStretch(): void {
    const D = this.D;
    if (this.stretchFor && this.stretchFor.every((x, i) => x === D[i])) return;
    this.stretchFor = [...D];
    const pos = this.ballGeo.getAttribute('position') as THREE.BufferAttribute;
    const col = this.ballGeo.getAttribute('color') as THREE.BufferAttribute;
    const n = pos.count;
    const s = new Float32Array(n);
    let max = 0;
    for (let i = 0; i < n; i++) {
      const w = mulVec3(D, [pos.getX(i), pos.getY(i), pos.getZ(i)]);
      s[i] = Math.hypot(w[0], w[1], w[2]);
      max = Math.max(max, s[i]!);
    }
    // at least 2, so an unstretched sphere (1) sits in the middle of the colours
    this.stretchMax = niceCeil(Math.max(2, max));
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      sampleColormap('sequential', s[i]! / this.stretchMax, c);
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
  }

  // ------------------------------------------------------------------ eigenvectors and singular directions
  private syncEigen(sim: MatricesSim, on: boolean, keep: Set<string>): void {
    for (const l of [this.eigenLines, this.eigenMarks]) l.object.visible = on;
    if (!on) return;
    const { eigen, everyDirection } = sim.analysis();
    if (everyDirection) {
      // A = λ·I: any three lines would be as good as any others, so none is drawn
      for (const l of [this.eigenLines, this.eigenMarks]) l.object.visible = false;
      this.label('eigen-0', new THREE.Vector3(0, -1.2, 0), `<span style="color:${EIGEN_COLOR}">every direction: λ = ${fmt(eigen.values[0].re, 3)}</span>`, keep, 26);
      return;
    }
    const revisionKey = `${sim.revision}`;
    const ends = eigen.real.map(({ v }) => v3(v).multiplyScalar(this.L / Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2]))));
    const loop = eigen.complex ? turningEllipse(eigen.complex.re, eigen.complex.im, 1.6) : null;
    if (this.eigenLines.object.userData.key !== revisionKey) {
      this.eigenLines.object.userData.key = revisionKey;
      const lines: number[] = [];
      const marks: number[] = [];
      eigen.real.forEach(({ lambda, v }, i) => {
        const e = ends[i]!;
        lines.push(-e.x, -e.y, -e.z, e.x, e.y, e.z);
        // the unit eigenvector goes to λ·v: thick from the origin to there
        marks.push(0, 0, 0, lambda * v[0], lambda * v[1], lambda * v[2]);
      });
      if (loop) lines.push(...loop.segments);
      this.eigenLines.set(lines, plain(lines, EIGEN_COLOR));
      this.eigenMarks.set(marks, plain(marks, EIGEN_COLOR));
    }
    eigen.real.forEach(({ lambda }, i) => {
      this.label(`eigen-${i}`, ends[i]!.clone().multiplyScalar(0.62), `<span style="color:${EIGEN_COLOR}">λ = ${fmt(lambda, 3)}</span>`, keep);
    });
    if (loop && eigen.complex) {
      const { re, im } = eigen.complex.lambda;
      this.label('eigen-c', loop.top, `<span style="color:${EIGEN_COLOR}">λ = ${fmt(re, 3)} ± ${fmt(im, 3)}·i</span>`, keep);
    }
  }

  private syncSingular(sim: MatricesSim, on: boolean, keep: Set<string>): void {
    this.singularLines.object.visible = on;
    if (!on) return;
    const { V, sigma } = sim.analysis().svd;
    const seg: number[] = [];
    for (const j of [0, 1, 2] as const) {
      const w = mulVec3(this.D, column(V, j));
      seg.push(-w[0], -w[1], -w[2], w[0], w[1], w[2]);
      if (Math.hypot(...w) < LEFT_REGION * this.L) this.label(`sigma-${j}`, v3(w), `<span style="color:${SINGULAR_COLOR}">σ${'₁₂₃'[j]} = ${fmt(sigma[j], 3)}</span>`, keep, 14);
    }
    this.singularLines.set(seg, plain(seg, SINGULAR_COLOR));
  }

  private syncChallenge(sim: MatricesSim, keep: Set<string>): void {
    const ch = sim.challenge ? CHALLENGES[sim.challenge] : undefined;
    const T = ch?.target;
    this.targetLines.object.visible = !!T;
    if (T && this.targetLines.object.userData.key !== sim.challenge) {
      this.targetLines.object.userData.key = sim.challenge;
      const seg: number[] = [];
      for (let i = 0; i < CUBE_EDGES.positions.length; i += 3) seg.push(...mulVec3(T, CUBE_EDGES.positions.slice(i, i + 3) as Vec3));
      this.targetLines.set(seg, plain(seg, TARGET_COLOR));
    }
    if (T) this.label('target', v3(mulVec3(T, [0.5, 0.5, 0.5])), `<span style="color:${TARGET_COLOR}">target</span>`, keep);
    const mark = ch?.mark;
    this.markSource.group.visible = this.markImage.group.visible = !!mark;
    if (mark) {
      const origin = new THREE.Vector3();
      const w = v3(mulVec3(this.D, mark));
      this.markSource.set(origin, v3(mark));
      this.markImage.set(origin, w);
      this.label('mark', w, `<span style="color:${TARGET_COLOR}">marked arrow</span>`, keep, 16);
    }
  }

  // ------------------------------------------------------------------ flow particles
  private syncParticles(sim: MatricesSim, on: boolean): void {
    this.points.visible = this.streaks.visible = on;
    if (!on) return;
    const x = sim.positions;
    const total = sim.stopAt.length;
    const geo = this.points.geometry;
    const sgeo = this.streaks.geometry;
    if (geo.getAttribute('position')?.count !== total) {
      for (const [g, n] of [[geo, total], [sgeo, 2 * total]] as const) {
        g.dispose();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * n), 3).setUsage(THREE.DynamicDrawUsage));
        g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(3 * n), 3).setUsage(THREE.DynamicDrawUsage));
      }
    }
    const n = Math.floor(total * Math.min(1, this.detail.drawFraction));
    geo.setDrawRange(0, n);
    sgeo.setDrawRange(0, 2 * n);
    const A = sim.matrix();
    this.speedMax = niceCeil(sim.analysis().svd.sigma[0] * this.L);
    const lut = linearLUT();
    const last = lut.length / 3 - 1;
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    const c = geo.getAttribute('color') as THREE.BufferAttribute;
    const sp = sgeo.getAttribute('position') as THREE.BufferAttribute;
    const sc = sgeo.getAttribute('color') as THREE.BufferAttribute;
    const pa = p.array as Float32Array;
    const ca = c.array as Float32Array;
    const spa = sp.array as Float32Array;
    const sca = sc.array as Float32Array;
    for (let i = 0; i < n; i++) {
      const k = 3 * i;
      const a = x[k]!;
      const b = x[k + 1]!;
      const e = x[k + 2]!;
      const vx = A[0] * a + A[1] * b + A[2] * e;
      const vy = A[3] * a + A[4] * b + A[5] * e;
      const vz = A[6] * a + A[7] * b + A[8] * e;
      const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
      const stopped = sim.stopAt[i]! >= 0;
      // log scale over SPEED_DECADES below the maximum
      const t = 1 + Math.log10(Math.max(speed, 1e-30) / this.speedMax) / SPEED_DECADES;
      const j = 3 * Math.round(last * (SPEED_CMAP_FROM + (1 - SPEED_CMAP_FROM) * Math.min(1, Math.max(0, t))));
      // a particle that left the region is stopped at its edge: only a trace of it stays
      const w = stopped ? 0.06 : 0.85;
      pa[k] = a;
      pa[k + 1] = b;
      pa[k + 2] = e;
      ca[k] = lut[j]! * w;
      ca[k + 1] = lut[j + 1]! * w;
      ca[k + 2] = lut[j + 2]! * w;
      const q = 2 * k;
      const back = stopped ? 0 : STREAK_TIME;
      spa[q] = a;
      spa[q + 1] = b;
      spa[q + 2] = e;
      spa[q + 3] = a - vx * back;
      spa[q + 4] = b - vy * back;
      spa[q + 5] = e - vz * back;
      sca[q] = ca[k]!;
      sca[q + 1] = ca[k + 1]!;
      sca[q + 2] = ca[k + 2]!;
      sca[q + 3] = sca[q + 4] = sca[q + 5] = 0;
    }
    p.needsUpdate = c.needsUpdate = sp.needsUpdate = sc.needsUpdate = true;
  }

  // ------------------------------------------------------------------ emphasis
  /** Single out what a formula term acts on (null: everything back to normal). */
  emphasize(term: string | null): void {
    this.emph = term && TERM_FAMILIES[term] ? term : null;
  }

  private applyEmphasis(): void {
    const lit = this.emph ? new Set(TERM_FAMILIES[this.emph]) : null;
    const f = (family: Family): number => (!lit || lit.has(family) ? 1 : DIMMED);
    this.basis.forEach((a, j) => (a.material.opacity = f(`basis${j}` as Family)));
    this.basisGhost.forEach((a, j) => (a.material.opacity = 0.35 * f(`basis${j}` as Family)));
    this.latticeLines.material.opacity = LATTICE_OPACITY[this.latticeKind ?? 'off'] * (lit?.has('lattice') ? 2 : f('lattice'));
    this.eigenLines.material.opacity = 0.55 * f('eigen');
    this.eigenMarks.material.opacity = 0.9 * f('eigen');
    this.singularLines.material.opacity = f('singular');
    this.targetLines.material.opacity = f('target');
    this.markImage.material.opacity = f('target');
    this.markSource.material.opacity = 0.5 * f('target');
    (this.points.material as THREE.PointsMaterial).opacity = f('particles');
    (this.streaks.material as THREE.LineBasicMaterial).opacity = 0.6 * f('particles');
    const set = (o: THREE.Object3D, k: number): void =>
      o.traverse((c) => {
        const m = (c as THREE.Mesh).material as THREE.Material | undefined;
        if (m && !Array.isArray(m)) m.opacity = ((m.userData.base as number | undefined) ?? 1) * k;
      });
    for (const v of this.objects.values()) {
      set(v.image, f('bodies'));
      set(v.ghost, f('ghosts'));
    }
  }

  // ------------------------------------------------------------------ rays
  localRay(ray: THREE.Ray): THREE.Ray {
    return localRay(this.root, ray);
  }

  planePoint(ray: THREE.Ray, h: number): THREE.Vector3 | null {
    return planePointLocal(this.root, ray, h);
  }

  /** What lies under a world ray, as currently shown. */
  pick(ray: THREE.Ray): MPick | null {
    return pick(this.localRay(ray), { objects: this.pickable, D: this.D, columns: this.columns, ghosts: this.ghostsShown });
  }

  // ------------------------------------------------------------------ host
  setDetail(d: MatricesDetail): void {
    this.detail = d;
  }

  resize(w: number, h: number, pixelWidth: number, pixelHeight: number): void {
    this.width = w;
    this.height = h;
    this.px = { w: pixelWidth, h: pixelHeight, dpr: pixelWidth / Math.max(1, w) };
    for (const l of this.allLines()) l.setResolution(pixelWidth, pixelHeight, this.px.dpr);
    for (const v of this.objects.values()) {
      for (const x of v.disposables) if (x instanceof FatLines) x.setResolution(pixelWidth, pixelHeight, this.px.dpr);
    }
  }

  updateLabels(camera: THREE.Camera): void {
    this.labels.update(camera, this.width, this.height);
  }

  dispose(): void {
    for (const id of [...this.objects.keys()]) this.removeObject(id);
    this.labels.dispose();
    this.res.disposeAll();
  }
}

export const KIND_NAMES: Record<MObject['kind'], string> = { cube: 'cube', sphere: 'sphere', cloud: 'point cloud', vector: 'vector' };

// ------------------------------------------------------------------ geometry
const rgb = (hex: string): [number, number, number] => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

/** One colour for every vertex of `positions`. */
function plain(positions: number[], hex: string): number[] {
  const c = rgb(hex);
  const out: number[] = [];
  for (let i = 0; i < positions.length; i += 3) out.push(...c);
  return out;
}

/** The 12 edges of the unit cube around the origin, coloured by the basis direction they run along. */
const CUBE_EDGES = (() => {
  const positions: number[] = [];
  const colors: number[] = [];
  for (let axis = 0; axis < 3; axis++) {
    const c = rgb(BASIS_COLORS[axis]!);
    for (const a of [-0.5, 0.5]) {
      for (const b of [-0.5, 0.5]) {
        for (const s of [-0.5, 0.5]) {
          const p = [0, 0, 0];
          p[axis] = s;
          p[(axis + 1) % 3] = a;
          p[(axis + 2) % 3] = b;
          positions.push(...p);
          colors.push(...c);
        }
      }
    }
  }
  return { positions, colors };
})();

/** Circles on the unit sphere as segments: `f` gives the point at an angle. */
function circle(f: (t: number) => Vec3, n = 72): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(...f((2 * Math.PI * i) / n), ...f((2 * Math.PI * (i + 1)) / n));
  return out;
}
const GREAT_CIRCLES: number[] = [
  ...circle((t) => [Math.cos(t), Math.sin(t), 0]),
  ...circle((t) => [Math.cos(t), 0, Math.sin(t)]),
  ...circle((t) => [0, Math.cos(t), Math.sin(t)]),
];
/** Meridians every 30° and parallels every 30°. */
const GRATICULE: number[] = [
  ...[0, 1, 2, 3, 4, 5].flatMap((k) => {
    const a = (k * Math.PI) / 6;
    return circle((t) => [Math.cos(a) * Math.cos(t), Math.sin(t), Math.sin(a) * Math.cos(t)]);
  }),
  ...[-60, -30, 0, 30, 60].flatMap((deg) => {
    const b = (deg * Math.PI) / 180;
    return circle((t) => [Math.cos(b) * Math.cos(t), Math.sin(b), Math.cos(b) * Math.sin(t)]);
  }),
];

/** Lattice lines one unit apart, coloured by the basis direction they run along. */
function latticeGeometry(kind: Lattice): { positions: number[]; colors: number[] } {
  const positions: number[] = [];
  const colors: number[] = [];
  const N = LATTICE[kind];
  if (kind === 'off') return { positions, colors };
  const line = (axis: number, a: number, b: number, p: [number, number, number]): void => {
    const q = [...p];
    p[axis] = a;
    q[axis] = b;
    positions.push(...p, ...q);
    const c = rgb(BASIS_COLORS[axis]!);
    colors.push(...c, ...c);
  };
  if (kind === 'plane') {
    // the x–y plane, the one most presets act in
    for (let i = -N; i <= N; i++) {
      line(0, -N, N, [0, i, 0]);
      line(1, -N, N, [i, 0, 0]);
    }
    return { positions, colors };
  }
  for (let axis = 0; axis < 3; axis++) {
    for (let i = -N; i <= N; i++) {
      for (let j = -N; j <= N; j++) {
        const p: [number, number, number] = [0, 0, 0];
        p[(axis + 1) % 3] = i;
        p[(axis + 2) % 3] = j;
        line(axis, -N, N, p);
      }
    }
  }
  return { positions, colors };
}

/**
 * The ellipse a complex pair λ = a ± i·b turns points along: re·cos θ − im·sin θ (θ grows with time in
 * the flow, and by arg λ under the map), with two chevrons showing the sense. `top` is its highest point.
 */
function turningEllipse(re: Vec3, im: Vec3, size: number): { segments: number[]; top: THREE.Vector3 } {
  const k = size / Math.max(Math.hypot(...re), Math.hypot(...im));
  const at = (t: number): THREE.Vector3 =>
    new THREE.Vector3(re[0] * Math.cos(t) - im[0] * Math.sin(t), re[1] * Math.cos(t) - im[1] * Math.sin(t), re[2] * Math.cos(t) - im[2] * Math.sin(t)).multiplyScalar(k);
  const segments: number[] = circle((t) => at(t).toArray() as Vec3);
  let top = at(0);
  for (let i = 1; i < 72; i++) {
    const p = at((2 * Math.PI * i) / 72);
    if (p.y > top.y) top = p;
  }
  for (const t of [0, Math.PI]) {
    const tip = at(t);
    const back = at(t - 0.1);
    const out = tip.clone().sub(back);
    for (const f of [0.94, 1.06]) segments.push(tip.x, tip.y, tip.z, ...tip.clone().sub(out).multiplyScalar(f).toArray());
  }
  return { segments, top };
}

let lutCache: Float32Array | null = null;
/** The sequential colour map in linear light, for writing vertex colours without a Color object per particle. */
function linearLUT(): Float32Array {
  lutCache ??= colormapLUT('sequential').map((x) => srgbDecode(x));
  return lutCache;
}

/** A round soft dot for points. */
function dotTexture(): THREE.DataTexture {
  const n = 32;
  const data = new Uint8Array(4 * n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const r = (2 * Math.hypot(i + 0.5 - n / 2, j + 0.5 - n / 2)) / n;
      const k = 4 * (j * n + i);
      data[k] = data[k + 1] = data[k + 2] = 255;
      data[k + 3] = Math.round(255 * Math.min(1, Math.max(0, (1 - r) / 0.45)));
    }
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
