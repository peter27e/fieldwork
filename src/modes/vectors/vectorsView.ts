import { makeFloorGrid } from '../../render/floorGrid';
import * as THREE from 'three';
import { choosePick, type RayHit } from './pickRule';
import type { Vec3 } from '../../physics/core/vec3';
import { norm, normalize } from '../../physics/core/vec3';
import type { Constants, FieldSources } from '../../physics/vectors/types';
import { electricField, magneticField } from '../../physics/vectors/fields';
import { surfacePoint, surfaceNormalArea } from '../../physics/vectors/gauss';
import { loopPoint, loopTangent } from '../../physics/vectors/ampere';
import { PARTICLES } from '../../physics/vectors/units';
import { ResourceTracker } from '../../app/resources';
import { GpuSwarm } from '../../gpu/gpuSwarm';
import { FlowTracers } from '../../gpu/flowTracers';
import { SliceOverlayView } from './sliceOverlay';
import { TRAP_RADIUS } from './sim/presets';
import type { Region } from '../../physics/core/region';
import { FatLines } from '../../render/lines';
import { LabelLayer } from '../../render/labels';
import { sampleColormap, colormapTexture } from '../../render/colormapTexture';
import type { FieldResponse, LineBundle } from './sim/fieldCompute';
import { MAX_GUNS, type VObject, type ViewSettings, type SurfaceObj, type LoopObj, type GunObj } from './sim/model';
import type { VectorsSim } from './sim/vectorsSim';
import type { SimParticle } from './sim/particlesSim';

export type Part = 'body' | 'handle';
/** An object under a ray; `point` in the sim's local cm. */
export interface Pick {
  id: string;
  part: Part;
  point: THREE.Vector3;
}

const UP = new THREE.Vector3(0, 1, 0);
const tmpC = new THREE.Color();

/** Linear colour for the sign of a charge: diverging map ends (warm +, cool −). */
export function signColor(sign: number, out = new THREE.Color()): THREE.Color {
  return sampleColormap('diverging', sign > 0 ? 1 : 0, out);
}

const v3 = (p: Vec3): THREE.Vector3 => new THREE.Vector3(p[0], p[1], p[2]);

interface Visual {
  group: THREE.Group;
  kind: VObject['kind'];
  /** Rebuilt geometry key, so we only rebuild meshes when shape parameters change. */
  key: string;
  handle?: THREE.Mesh;
}

/** Log-scaled magnitude → [0, 1] with a fixed range. */
export interface MagRange {
  lo: number;
  hi: number;
}

const logT = (m: number, r: MagRange): number =>
  r.hi > r.lo ? (Math.log10(Math.max(m, 1e-30)) - Math.log10(r.lo)) / (Math.log10(r.hi) - Math.log10(r.lo)) : 0.5;

/** Field lines sit on black: their colour map starts here, where it is already visibly lit. */
export const LINE_CMAP_FROM = 0.3;

/** GPU beam slots at simScale = 1 (side² = 16 384) and flow tracers (side² = 5184). */
const SWARM_SIDE = 128;
const TRACER_SIDE = 72;

/** Place a sim's visuals in the world: its local cm cube at `center`, scaled by `worldPerUnit`. */
export function placeRoot(root: THREE.Object3D, r: Region): void {
  root.position.set(r.center[0], r.center[1], r.center[2]);
  root.scale.setScalar(r.worldPerUnit);
}

/** A world ray in the local cm of the region group `root` (Three keeps the direction a unit vector). */
export function localRay(root: THREE.Object3D, ray: THREE.Ray): THREE.Ray {
  return ray.clone().applyMatrix4(root.matrixWorld.clone().invert());
}

/** Where a world ray meets the horizontal plane y = h of the region group `root`, in local cm. */
export function planePointLocal(root: THREE.Object3D, ray: THREE.Ray, h: number): THREE.Vector3 | null {
  const out = new THREE.Vector3();
  return localRay(root, ray).intersectPlane(new THREE.Plane(UP, -h), out) ? out : null;
}

/**
 * How much detail the visuals get. The host chooses it (from the app's quality setting, or lower for
 * a sim far away); neither the sim nor the view reads app state.
 */
export interface VectorsDetail {
  /** Scales the GPU beam's and the flow tracers' particle counts (the side by √simScale). */
  simScale: number;
  /** Grid points per axis for the equipotential surfaces. */
  isoResolution: number;
}

export interface ViewContext {
  renderer: THREE.WebGLRenderer;
  /** DOM layer above the canvas for labels. */
  overlay: HTMLElement;
}

/**
 * All Three.js visuals of Vectors mode, in one group (`root`) that the host adds to its scene. Inside
 * `root` everything is in the sim's local cm; `placeRoot` puts it in the world. It reads the sim's
 * state and never changes it; the camera, controls and rendering belong to the host.
 */
/** At most this many GPU beam steps per frame; past it the beam lags the clock (shown in the diagnostics). */
export const GPU_STEPS_CAP = 480;

export class VectorsView {
  readonly root = new THREE.Group();
  readonly labels: LabelLayer;
  /** GPU beam (float32 Boris), flow tracers (illustration) and the slice heat map. */
  readonly slice: SliceOverlayView;
  readonly swarm: GpuSwarm;
  readonly tracers: FlowTracers;
  readonly trapSphere: THREE.LineSegments;
  private res = new ResourceTracker();
  private visuals = new Map<string, Visual>();
  private objectsRoot = new THREE.Group();
  readonly eLines = new FatLines({ width: 1.6 });
  readonly bLines = new FatLines({ width: 1.5, dashed: true, dashSize: 0.32, gapSize: 0.22 });
  private trails = new FatLines({ width: 1.8, additive: true });
  private forces = new FatLines({ width: 2.2 });
  private velocities = new FatLines({ width: 1.6, opacity: 0.85 });
  private isoGroup = new THREE.Group();
  private arrows: THREE.InstancedMesh;
  private particleDots: THREE.InstancedMesh;
  private grid: THREE.Mesh;
  private sphereGeo: THREE.SphereGeometry;
  private haloTex: THREE.Texture;
  private emph: string | null = null;
  eRange: MagRange = { lo: 1e-3, hi: 1 };
  bRange: MagRange = { lo: 1e-4, hi: 1e-1 };
  width = 1;
  height = 1;

  /** Half-size of the sim's cube in cm. */
  private L: number;
  /** Sim state the GPU systems were last brought up to date with (see `sync`). */
  private synced = { revision: -1, epoch: -1, forwardSteps: 0 };
  private gunKey = '';
  /** Forward sim steps the GPU beam still has to take. */
  private beamPending = 0;
  /** Upper end of the beam's β colour map (see `syncGuns`); the legend shows the same range. */
  betaMax = 1;
  /** The last frame had more beam steps due than GPU_STEPS_CAP: the beam runs slower than the clock. */
  beamLagging = false;

  constructor(ctx: ViewContext, region: Readonly<Region>) {
    this.L = region.halfSize;
    placeRoot(this.root, region);
    this.root.updateMatrixWorld();
    this.labels = new LabelLayer(ctx.overlay);
    this.sphereGeo = this.res.track(new THREE.SphereGeometry(1, 32, 16));
    this.haloTex = this.res.track(haloTexture());
    this.grid = this.makeGrid();
    this.root.add(this.grid, this.objectsRoot, this.isoGroup);
    for (const l of [this.eLines, this.bLines, this.trails, this.forces, this.velocities]) {
      this.res.track(l);
      this.root.add(l.object);
    }
    this.arrows = this.makeArrows();
    this.root.add(this.arrows);
    this.particleDots = new THREE.InstancedMesh(this.sphereGeo, this.res.track(new THREE.MeshBasicMaterial({ color: 0xffffff })), 64);
    this.particleDots.count = 0;
    this.particleDots.frustumCulled = false;
    this.root.add(this.particleDots);
    this.root.add(this.makeBoundsBox());
    // created in this order before the split too (Three breaks sorting ties by creation order)
    this.slice = new SliceOverlayView(192, this.L);
    this.root.add(this.slice.mesh);
    // Both GPU systems are sized for simScale = 1; setQuality scales the side by √simScale.
    this.swarm = new GpuSwarm(ctx.renderer, { side: SWARM_SIDE, colormap: this.lut('sequential'), bounds: this.L });
    this.tracers = new FlowTracers(ctx.renderer, { side: TRACER_SIDE, bounds: this.L });
    this.root.add(this.swarm.points, this.tracers.points);
    this.trapSphere = new THREE.LineSegments(
      new THREE.WireframeGeometry(new THREE.SphereGeometry(TRAP_RADIUS, 24, 12)),
      new THREE.LineBasicMaterial({ color: 0x7fe0c0, transparent: true, opacity: 0.18, depthWrite: false }),
    );
    this.trapSphere.visible = false;
    this.root.add(this.trapSphere);
  }

  // ------------------------------------------------------------ static scenery
  private makeGrid(): THREE.Mesh {
    const m = makeFloorGrid(this.L);
    this.res.track(m.geometry);
    this.res.track(m.material as THREE.Material);
    return m;
  }

  private makeBoundsBox(): THREE.LineSegments {
    const geo = this.res.track(new THREE.EdgesGeometry(new THREE.BoxGeometry(2 * this.L, 2 * this.L, 2 * this.L)));
    return new THREE.LineSegments(geo, this.res.track(new THREE.LineBasicMaterial({ color: 0x1c242e })));
  }

  private makeArrows(): THREE.InstancedMesh {
    const shaft = new THREE.CylinderGeometry(0.025, 0.025, 0.7, 6);
    shaft.translate(0, 0.35, 0);
    const head = new THREE.ConeGeometry(0.09, 0.3, 10);
    head.translate(0, 0.85, 0);
    const geo = this.res.track(mergeGeometries([shaft, head]));
    shaft.dispose();
    head.dispose();
    const mesh = new THREE.InstancedMesh(geo, this.res.track(new THREE.MeshBasicMaterial({ color: 0xffffff })), 400);
    mesh.count = 0;
    mesh.frustumCulled = false;
    return mesh;
  }

  // ------------------------------------------------------------ objects
  syncObjects(objects: VObject[], selected: string | null, src: FieldSources, k: Constants): void {
    const keep = new Set<string>();
    const labelKeep = new Set<string>();
    for (const o of objects) {
      keep.add(o.id);
      let vis = this.visuals.get(o.id);
      const key = this.shapeKey(o);
      if (!vis || vis.key !== key) {
        if (vis) this.removeVisual(o.id);
        vis = this.buildVisual(o, src, k);
        vis.key = key;
        this.visuals.set(o.id, vis);
        this.objectsRoot.add(vis.group);
      }
      this.placeVisual(o, vis, o.id === selected);
      const label = this.labelFor(o, src, k);
      if (label) {
        this.labels.set(o.id, this.root.localToWorld(v3(label.pos)), label.html, { offsetY: label.dy });
        labelKeep.add(o.id);
      }
    }
    for (const id of [...this.visuals.keys()]) if (!keep.has(id)) this.removeVisual(id);
    this.labels.prune(labelKeep);
  }

  private shapeKey(o: VObject): string {
    switch (o.kind) {
      case 'charge':
        return `c${Math.sign(o.q)}`;
      case 'surface':
        return `s${o.radius}|${o.axes.join(',')}|${JSON.stringify(o.bumps)}`;
      case 'loop':
        return `l${o.radius}|${o.stretch.join(',')}|${JSON.stringify(o.bumps)}`;
      case 'gate':
        return `g${o.radius}`;
      case 'particle':
      case 'gun':
        return `${o.kind}${PARTICLES[o.species].q > 0 ? '+' : '-'}`;
      default:
        return o.kind;
    }
  }

  private removeVisual(id: string): void {
    const v = this.visuals.get(id);
    if (!v) return;
    this.objectsRoot.remove(v.group);
    v.group.traverse((c) => {
      const m = c as THREE.Mesh;
      if (m.geometry && m.geometry !== this.sphereGeo) m.geometry.dispose();
      const mat = m.material as THREE.Material | undefined;
      if (mat && !Array.isArray(mat)) mat.dispose();
    });
    this.visuals.delete(id);
  }

  private basic(color: THREE.ColorRepresentation | THREE.Color, opts: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({ color, ...opts });
  }

  private handleMesh(id: string): THREE.Mesh {
    const h = new THREE.Mesh(this.sphereGeo, this.basic(0xffffff, { transparent: true, opacity: 0.9 }));
    h.scale.setScalar(0.16);
    h.userData = { objId: id, part: 'handle' };
    return h;
  }

  private buildVisual(o: VObject, src: FieldSources, k: Constants): Visual {
    const group = new THREE.Group();
    group.userData = { objId: o.id };
    const vis: Visual = { group, kind: o.kind, key: '' };
    const tag = (m: THREE.Object3D, part: Part = 'body'): void => {
      m.userData = { objId: o.id, part };
    };
    switch (o.kind) {
      case 'charge': {
        const col = signColor(o.q).multiplyScalar(1.6);
        const core = new THREE.Mesh(this.sphereGeo, this.basic(col));
        tag(core);
        core.name = 'core';
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.haloTex, color: signColor(o.q), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        halo.name = 'halo';
        group.add(halo, core);
        break;
      }
      case 'wire': {
        const len = this.L * 3.6;
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, len, 12, 1, true), this.basic(0x6f6658, { transparent: true, opacity: 0.85 }));
        rod.name = 'rod';
        tag(rod);
        const chev = new THREE.Group();
        chev.name = 'chevrons';
        const coneGeo = new THREE.ConeGeometry(0.16, 0.42, 12);
        for (let i = -8; i <= 8; i++) {
          const c = new THREE.Mesh(coneGeo, this.basic(0xe8e0d0));
          c.position.y = i * 2.2;
          tag(c);
          chev.add(c);
        }
        const axis = new THREE.Group();
        axis.name = 'axis';
        axis.add(rod, chev);
        vis.handle = this.handleMesh(o.id);
        group.add(axis, vis.handle);
        break;
      }
      case 'uniformE':
      case 'uniformB': {
        const color = o.kind === 'uniformE' ? 0xffd9a0 : 0xa8e6ff;
        const arrow = new THREE.Group();
        arrow.name = 'arrow';
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 10), this.basic(color));
        shaft.position.y = 1.1;
        const head = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.55, 16), this.basic(color));
        head.position.y = 2.45;
        const base = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.03, 8, 40), this.basic(color));
        base.rotation.x = Math.PI / 2;
        if (o.kind === 'uniformB') {
          const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.02, 8, 40), this.basic(color));
          ring2.rotation.x = Math.PI / 2;
          ring2.position.y = 0.9;
          arrow.add(ring2);
          tag(ring2);
        }
        for (const m of [shaft, head, base]) tag(m);
        arrow.add(shaft, head, base);
        vis.handle = this.handleMesh(o.id);
        group.add(arrow, vis.handle);
        break;
      }
      case 'particle': {
        const sign = PARTICLES[o.species].q;
        const launcher = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), this.basic(signColor(sign).multiplyScalar(0.9), { wireframe: true }));
        launcher.name = 'launcher';
        tag(launcher);
        vis.handle = this.handleMesh(o.id);
        group.add(launcher, vis.handle);
        break;
      }
      case 'gun': {
        const sign = PARTICLES[o.species].q;
        const barrel = new THREE.Group();
        barrel.name = 'barrel';
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 1.1, 16, 1, true), this.basic(signColor(sign).multiplyScalar(0.7), { side: THREE.DoubleSide }));
        body.position.y = 0.2;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.035, 8, 32), this.basic(signColor(sign).multiplyScalar(1.6)));
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.75;
        for (const m of [body, ring]) tag(m);
        barrel.add(body, ring);
        vis.handle = this.handleMesh(o.id);
        group.add(barrel, vis.handle);
        break;
      }
      case 'surface': {
        const mesh = this.surfaceMesh(o);
        mesh.name = 'surface';
        tag(mesh);
        const wire = this.surfaceWire(o);
        wire.name = 'wire';
        group.add(mesh, wire);
        break;
      }
      case 'loop': {
        const tube = this.loopMesh(o);
        tube.name = 'tube';
        tag(tube);
        vis.handle = this.handleMesh(o.id);
        group.add(tube, vis.handle);
        break;
      }
      case 'gate': {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(o.radius, 0.07, 12, 64), this.basic(new THREE.Color(0.6, 1.4, 1.0)));
        ring.name = 'ring';
        tag(ring);
        const disc = new THREE.Mesh(new THREE.CircleGeometry(o.radius, 48), this.basic(0x7fe0c0, { transparent: true, opacity: 0.06, side: THREE.DoubleSide, depthWrite: false }));
        disc.name = 'disc';
        group.add(ring, disc);
        break;
      }
      case 'target': {
        const g = new THREE.Group();
        const mat = this.basic(new THREE.Color(1.4, 1.4, 1.4));
        for (const ax of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)]) {
          const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.9, 6), mat);
          bar.quaternion.setFromUnitVectors(UP, ax);
          tag(bar);
          g.add(bar);
        }
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.015, 8, 48), mat);
        tag(ring);
        g.add(ring);
        group.add(g);
        break;
      }
    }
    void src;
    void k;
    return vis;
  }

  private placeVisual(o: VObject, vis: Visual, selected: boolean): void {
    const g = vis.group;
    const sel = selected ? 1 : 0;
    switch (o.kind) {
      case 'charge': {
        g.position.copy(v3(o.pos));
        const r = Math.max(o.radius, 0.2);
        const core = g.getObjectByName('core') as THREE.Mesh;
        core.scale.setScalar(r);
        const halo = g.getObjectByName('halo') as THREE.Sprite;
        halo.scale.setScalar(r * (5 + Math.min(4, Math.abs(o.q))) * (1 + 0.25 * sel));
        break;
      }
      case 'wire': {
        g.position.copy(v3(o.point));
        const axis = g.getObjectByName('axis')!;
        const d = v3(o.dir).normalize();
        axis.quaternion.setFromUnitVectors(UP, o.current >= 0 ? d : d.clone().negate());
        const rod = g.getObjectByName('rod') as THREE.Mesh;
        const rr = Math.max(o.radius, 0.06);
        rod.scale.set(rr, 1, rr);
        (rod.material as THREE.MeshBasicMaterial).color.setHex(selected ? 0xa89a84 : 0x6f6658);
        vis.handle!.position.copy(d.multiplyScalar(3));
        vis.handle!.visible = selected;
        break;
      }
      case 'uniformE':
      case 'uniformB': {
        g.position.copy(v3(o.pos));
        const arrow = g.getObjectByName('arrow')!;
        const d = v3(o.dir).normalize();
        arrow.quaternion.setFromUnitVectors(UP, d);
        arrow.scale.setScalar(1 + 0.15 * sel);
        vis.handle!.position.copy(d.multiplyScalar(2.75));
        vis.handle!.visible = selected;
        break;
      }
      case 'particle': {
        g.position.copy(v3(o.pos));
        const d = v3(o.dir).normalize();
        vis.handle!.position.copy(d.multiplyScalar(0.6 + 2.4 * Math.sqrt(o.speed)));
        vis.handle!.visible = selected;
        (g.getObjectByName('launcher') as THREE.Mesh).scale.setScalar(1 + 0.4 * sel);
        break;
      }
      case 'gun': {
        g.position.copy(v3(o.pos));
        const d = v3(o.dir).normalize();
        g.getObjectByName('barrel')!.quaternion.setFromUnitVectors(UP, d);
        vis.handle!.position.copy(d.multiplyScalar(1.6));
        vis.handle!.visible = selected;
        break;
      }
      case 'surface': {
        g.position.set(0, 0, 0);
        const wire = g.getObjectByName('wire') as THREE.LineSegments;
        (wire.material as THREE.LineBasicMaterial).opacity = selected ? 0.5 : 0.22;
        break;
      }
      case 'loop': {
        g.position.set(0, 0, 0);
        vis.handle!.position.copy(v3(o.center).add(v3(o.normal).normalize().multiplyScalar(o.radius * 0.8 + 0.8)));
        vis.handle!.visible = selected;
        break;
      }
      case 'gate': {
        g.position.copy(v3(o.center));
        g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), v3(o.normal).normalize());
        break;
      }
      case 'target': {
        g.position.copy(v3(o.pos));
        break;
      }
    }
  }

  private labelFor(o: VObject, src: FieldSources, k: Constants): { pos: Vec3; html: string; dy: number } | null {
    void src;
    void k;
    switch (o.kind) {
      case 'charge': {
        const s = o.q >= 0 ? '+' : '−';
        return { pos: o.pos, html: `${s}${Math.abs(o.q).toFixed(Math.abs(o.q) < 10 ? 2 : 1)} nC`, dy: -34 };
      }
      default:
        return null;
    }
  }

  /** Update field-dependent colouring of Gauss surfaces and Ampère loops. */
  colorIntegrals(objects: VObject[], src: FieldSources, k: Constants): void {
    for (const o of objects) {
      const vis = this.visuals.get(o.id);
      if (!vis) continue;
      if (o.kind === 'surface') this.paintSurface(vis.group.getObjectByName('surface') as THREE.Mesh, o, src, k);
      if (o.kind === 'loop') this.paintLoop(vis.group.getObjectByName('tube') as THREE.Mesh, o, src, k);
    }
  }

  private static readonly ST = 48;
  private static readonly SP = 96;

  private surfaceMesh(o: SurfaceObj): THREE.Mesh {
    const nt = VectorsView.ST;
    const np = VectorsView.SP;
    const pos = new Float32Array((nt + 1) * (np + 1) * 3);
    const idx: number[] = [];
    const p: Vec3 = [0, 0, 0];
    for (let i = 0; i <= nt; i++) {
      for (let j = 0; j <= np; j++) {
        surfacePoint(o, (i / nt) * Math.PI, (j / np) * 2 * Math.PI, p);
        pos.set(p, (i * (np + 1) + j) * 3);
      }
    }
    for (let i = 0; i < nt; i++) {
      for (let j = 0; j < np; j++) {
        const a = i * (np + 1) + j;
        const b = a + np + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.length), 3));
    geo.setIndex(idx);
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    return new THREE.Mesh(geo, mat);
  }

  private surfaceWire(o: SurfaceObj): THREE.LineSegments {
    const pts: number[] = [];
    const p: Vec3 = [0, 0, 0];
    const q: Vec3 = [0, 0, 0];
    const n = 96;
    for (let i = 1; i < 8; i++) {
      const th = (i / 8) * Math.PI;
      for (let j = 0; j < n; j++) {
        surfacePoint(o, th, (j / n) * 2 * Math.PI, p);
        surfacePoint(o, th, ((j + 1) / n) * 2 * Math.PI, q);
        pts.push(...p, ...q);
      }
    }
    for (let j = 0; j < 12; j++) {
      const ph = (j / 12) * 2 * Math.PI;
      for (let i = 0; i < n / 2; i++) {
        surfacePoint(o, (i / (n / 2)) * Math.PI, ph, p);
        surfacePoint(o, ((i + 1) / (n / 2)) * Math.PI, ph, q);
        pts.push(...p, ...q);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x9fb4c8, transparent: true, opacity: 0.22, depthWrite: false }));
  }

  /** Colour by the local flux density E·n̂ (diverging: outward warm, inward cool). */
  private paintSurface(mesh: THREE.Mesh, o: SurfaceObj, src: FieldSources, k: Constants): void {
    const nt = VectorsView.ST;
    const np = VectorsView.SP;
    const col = mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    const E: Vec3 = [0, 0, 0];
    const p: Vec3 = [0, 0, 0];
    const nrm: Vec3 = [0, 0, 0];
    const vals = new Float64Array((nt + 1) * (np + 1));
    let maxAbs = 0;
    for (let i = 0; i <= nt; i++) {
      const th = Math.min(Math.PI - 1e-4, Math.max(1e-4, (i / nt) * Math.PI));
      for (let j = 0; j <= np; j++) {
        const ph = (j / np) * 2 * Math.PI;
        surfacePoint(o, th, ph, p);
        surfaceNormalArea(o, th, ph, nrm);
        electricField(src, k, p, E);
        const nn = norm(nrm) || 1;
        const v = (E[0] * nrm[0] + E[1] * nrm[1] + E[2] * nrm[2]) / nn;
        vals[i * (np + 1) + j] = v;
        maxAbs = Math.max(maxAbs, Math.abs(v));
      }
    }
    // symmetric log mapping so weak and strong regions both read
    const ref = maxAbs * 1e-3 || 1;
    const top = Math.log1p(maxAbs / ref) || 1;
    for (let i = 0; i < vals.length; i++) {
      const v = vals[i]!;
      const t = 0.5 + 0.5 * Math.sign(v) * (Math.log1p(Math.abs(v) / ref) / top);
      sampleColormap('diverging', t, tmpC);
      col.setXYZ(i, tmpC.r * 0.8, tmpC.g * 0.8, tmpC.b * 0.8);
    }
    col.needsUpdate = true;
  }

  private loopMesh(o: LoopObj): THREE.Mesh {
    const n = 160;
    const pts: THREE.Vector3[] = [];
    const p: Vec3 = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      loopPoint(o, (i / n) * 2 * Math.PI, p);
      pts.push(v3(p));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true);
    const geo = new THREE.TubeGeometry(curve, n, 0.07, 8, true);
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.getAttribute('position').count * 3), 3));
    return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true }));
  }

  /** Colour by B·t̂ along the loop (diverging). */
  private paintLoop(mesh: THREE.Mesh, o: LoopObj, src: FieldSources, k: Constants): void {
    const n = 160;
    const radial = 9; // TubeGeometry: (radialSegments + 1) vertices per ring, n + 1 rings
    const col = mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    const B: Vec3 = [0, 0, 0];
    const p: Vec3 = [0, 0, 0];
    const t: Vec3 = [0, 0, 0];
    const vals: number[] = [];
    let maxAbs = 0;
    for (let i = 0; i <= n; i++) {
      const s = (i / n) * 2 * Math.PI;
      loopPoint(o, s, p);
      loopTangent(o, s, t);
      magneticField(src, k, p, B);
      const v = (B[0] * t[0] + B[1] * t[1] + B[2] * t[2]) / (norm(t) || 1);
      vals.push(v);
      maxAbs = Math.max(maxAbs, Math.abs(v));
    }
    for (let i = 0; i <= n; i++) {
      const v = vals[i]!;
      const tt = maxAbs > 0 ? 0.5 + 0.5 * (v / maxAbs) : 0.5;
      sampleColormap('diverging', tt, tmpC);
      const boost = 1.3;
      for (let j = 0; j < radial; j++) {
        const vi = i * radial + j;
        if (vi < col.count) col.setXYZ(vi, tmpC.r * boost + 0.08, tmpC.g * boost + 0.08, tmpC.b * boost + 0.08);
      }
    }
    col.needsUpdate = true;
  }

  // ------------------------------------------------------------ field geometry
  setFieldGeometry(r: FieldResponse, view: ViewSettings): void {
    this.applyLines(this.eLines, r.e, view.eLines, 'e');
    this.applyLines(this.bLines, r.b, view.bLines, 'b');
    for (const c of [...this.isoGroup.children]) {
      const m = c as THREE.Mesh;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      this.isoGroup.remove(m);
    }
    if (view.equipotentials && r.isoScale > 0) {
      for (const s of r.iso) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(s.positions, 3));
        geo.setIndex(new THREE.BufferAttribute(s.indices, 1));
        geo.computeVertexNormals();
        sampleColormap('diverging', isoColorT(s.level / r.isoScale), tmpC);
        const mat = new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          uniforms: { uColor: { value: tmpC.clone() } },
          vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
          fragmentShader: 'uniform vec3 uColor; varying vec3 vN; varying vec3 vV; void main(){ float f = 1.0 - abs(dot(normalize(vN), vV)); float a = 0.035 + 0.32 * f * f * f; gl_FragColor = vec4(uColor * a * 1.6, a); }',
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.renderOrder = 1;
        this.isoGroup.add(mesh);
      }
    }
  }

  private applyLines(lines: FatLines, b: LineBundle | null, on: boolean, which: 'e' | 'b'): void {
    if (!b || !on) {
      lines.set([], []);
      return;
    }
    const mags = b.magnitudes;
    const range = robustRange(mags);
    if (which === 'e') this.eRange = range;
    else this.bRange = range;
    const colors = new Float32Array(mags.length * 3);
    for (let i = 0; i < mags.length; i++) {
      sampleColormap('sequential', LINE_CMAP_FROM + (1 - LINE_CMAP_FROM) * logT(mags[i]!, range), tmpC);
      colors[i * 3] = tmpC.r;
      colors[i * 3 + 1] = tmpC.g;
      colors[i * 3 + 2] = tmpC.b;
    }
    lines.set(b.positions, colors);
  }

  /** Arrow grid on the horizontal slice. */
  updateArrows(src: FieldSources, k: Constants, view: ViewSettings): void {
    if (!view.arrows) {
      this.arrows.count = 0;
      return;
    }
    const n = 17;
    const span = this.L * 0.9;
    const E: Vec3 = [0, 0, 0];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const dir = new THREE.Vector3();
    let c = 0;
    const range = this.eRange;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const x = -span + (2 * span * i) / (n - 1);
        const z = -span + (2 * span * j) / (n - 1);
        electricField(src, k, [x, view.sliceHeight, z], E);
        const mag = norm(E);
        if (mag === 0) continue;
        dir.set(E[0] / mag, E[1] / mag, E[2] / mag);
        const t = Math.min(1, Math.max(0, logT(mag, range)));
        q.setFromUnitVectors(UP, dir);
        const len = 0.35 + 0.85 * t;
        s.set(len, len, len);
        p.set(x, view.sliceHeight, z);
        m.compose(p, q, s);
        this.arrows.setMatrixAt(c, m);
        sampleColormap('sequential', 0.15 + 0.85 * t, tmpC);
        this.arrows.setColorAt(c, tmpC);
        c++;
      }
    }
    this.arrows.count = c;
    this.arrows.instanceMatrix.needsUpdate = true;
    if (this.arrows.instanceColor) this.arrows.instanceColor.needsUpdate = true;
  }

  // ------------------------------------------------------------ particles
  updateParticles(sims: SimParticle[], src: FieldSources, k: Constants, view: ViewSettings, paused: boolean, objects: VObject[], selected: string | null): void {
    const m = new THREE.Matrix4();
    let n = 0;
    const tpos: number[] = [];
    const tcol: number[] = [];
    const fpos: number[] = [];
    const fcol: number[] = [];
    for (const sp of sims) {
      const p = sp.s.pos;
      const inside = Math.abs(p[0]) < this.L && Math.abs(p[1]) < this.L && Math.abs(p[2]) < this.L;
      const sign = sp.s.q > 0 ? 1 : -1;
      signColor(sign, tmpC);
      if (inside && n < 64) {
        m.makeScale(0.13, 0.13, 0.13).setPosition(p[0], p[1], p[2]);
        this.particleDots.setMatrixAt(n, m);
        this.particleDots.setColorAt(n, tmpC.clone().multiplyScalar(2.2));
        n++;
      }
      if (view.trails) {
        const tr = sp.trail;
        const cnt = tr.length / 3;
        for (let i = 1; i < cnt; i++) {
          const a = tr.slice((i - 1) * 3, i * 3);
          const b = tr.slice(i * 3, i * 3 + 3);
          if (Math.max(Math.abs(b[0]!), Math.abs(b[1]!), Math.abs(b[2]!)) > this.L) continue;
          tpos.push(...a, ...b);
          const fa = 0.15 + 0.85 * ((i - 1) / cnt) ** 1.5;
          const fb = 0.15 + 0.85 * (i / cnt) ** 1.5;
          tcol.push(tmpC.r * fa, tmpC.g * fa, tmpC.b * fa, tmpC.r * fb, tmpC.g * fb, tmpC.b * fb);
        }
        if (cnt > 0 && inside) {
          tpos.push(tr[(cnt - 1) * 3]!, tr[(cnt - 1) * 3 + 1]!, tr[(cnt - 1) * 3 + 2]!, p[0], p[1], p[2]);
          tcol.push(tmpC.r, tmpC.g, tmpC.b, tmpC.r, tmpC.g, tmpC.b);
        }
      }
      if (view.forces && inside) {
        this.forceArrows(sp, src, k, fpos, fcol);
      }
    }
    this.particleDots.count = n;
    this.particleDots.instanceMatrix.needsUpdate = true;
    if (this.particleDots.instanceColor) this.particleDots.instanceColor.needsUpdate = true;
    this.trails.set(tpos, tcol);
    this.forces.set(fpos, fcol);
    // launch velocity arrows (when paused at the start, or for the selected launcher)
    const vpos: number[] = [];
    const vcol: number[] = [];
    for (const o of objects) {
      if (o.kind !== 'particle' && o.kind !== 'gun') continue;
      if (!(paused || o.id === selected)) continue;
      const len = 0.6 + 2.4 * Math.sqrt(o.speed);
      const a = v3(o.pos);
      const d = v3(o.dir).normalize();
      const b = a.clone().addScaledVector(d, len);
      pushArrow(vpos, a, b, 0.22);
    }
    while (vcol.length < vpos.length) vcol.push(0.85, 0.9, 1.0);
    this.velocities.set(vpos, vcol);
  }

  private forceArrows(sp: SimParticle, src: FieldSources, k: Constants, pos: number[], col: number[]): void {
    const E: Vec3 = [0, 0, 0];
    const B: Vec3 = [0, 0, 0];
    electricField(src, k, sp.s.pos, E);
    magneticField(src, k, sp.s.pos, B);
    const q = sp.s.q;
    const g = Math.sqrt(1 + (sp.s.u[0] ** 2 + sp.s.u[1] ** 2 + sp.s.u[2] ** 2) / (k.c * k.c));
    const v: Vec3 = [sp.s.u[0] / g, sp.s.u[1] / g, sp.s.u[2] / g];
    const fe: Vec3 = [q * E[0], q * E[1], q * E[2]];
    const fb: Vec3 = [q * (v[1] * B[2] - v[2] * B[1]), q * (v[2] * B[0] - v[0] * B[2]), q * (v[0] * B[1] - v[1] * B[0])];
    const fmax = Math.max(norm(fe), norm(fb));
    if (fmax === 0) return;
    const a = v3(sp.s.pos);
    for (const [f, c] of [
      [fe, [1.0, 0.78, 0.45]],
      [fb, [0.45, 0.9, 1.0]],
    ] as [Vec3, number[]][]) {
      const m = norm(f);
      if (m < fmax * 1e-3) continue;
      // length: log-scaled relative to the larger force, so both stay readable
      const len = 0.5 + 1.4 * (1 + Math.log10(m / fmax) / 3);
      const b = a.clone().add(v3(f).multiplyScalar(len / m));
      const before = pos.length;
      pushArrow(pos, a, b, 0.2);
      for (let i = before; i < pos.length; i += 3) col.push(c[0]!, c[1]!, c[2]!);
    }
  }

  // ------------------------------------------------------------ picking & helpers
  private raycaster = new THREE.Raycaster();

  /** A world ray in the sim's local cm (Three keeps the direction a unit vector). */
  localRay(ray: THREE.Ray): THREE.Ray {
    return localRay(this.root, ray);
  }

  /**
   * Object under the cursor. Gauss surfaces enclose other objects, so by default a hit
   * on anything else wins over a surface in front of it; `preferSurface` (Alt-drag) inverts that.
   */
  pick(ray: THREE.Ray, camera: THREE.Camera, preferSurface = false): Pick | null {
    this.raycaster.set(ray.origin, ray.direction);
    // sprites (the charges' halos) face the camera, so raycasting them needs it
    this.raycaster.camera = camera;
    this.raycaster.params.Line = { threshold: 0.1 };
    const hits = this.raycaster.intersectObject(this.objectsRoot, true);
    const rayHits: RayHit<Pick>[] = [];
    for (const h of hits) {
      if (!h.object.visible || (h.object as THREE.LineSegments).isLineSegments) continue;
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.objId) o = o.parent;
      if (!o || !o.visible) continue;
      const id = o.userData.objId as string;
      const part = (h.object.userData.part as Part | undefined) ?? 'body';
      rayHits.push({ pick: { id, part, point: this.root.worldToLocal(h.point.clone()) }, id, surface: this.visuals.get(id)?.kind === 'surface', distance: h.distance });
    }
    return choosePick(rayHits, preferSurface);
  }

  /** Where a world ray meets the sim's horizontal plane y = h, in local cm. */
  planePoint(ray: THREE.Ray, h: number): THREE.Vector3 | null {
    return planePointLocal(this.root, ray, h);
  }

  // ------------------------------------------------------------ emphasis (formula hover)
  emphasize(term: string | null): void {
    this.emph = term;
    const groups: Record<string, string[]> = {
      'e-field': ['eLines', 'arrows'],
      charges: ['charge'],
      distance: ['charge', 'eLines'],
      eps0: ['eLines'],
      'uniform-e': ['uniformE'],
      'b-field': ['bLines'],
      'wire-current': ['wire'],
      rho: ['wire', 'bLines'],
      mu0: ['bLines'],
      lorentz: ['particles', 'forces'],
      'force-e': ['forces'],
      'force-b': ['forces'],
      momentum: ['particles'],
      flux: ['surface'],
      'q-enc': ['surface', 'charge'],
      circulation: ['loop'],
      'i-enc': ['loop', 'wire'],
    };
    const on = term ? new Set(groups[term] ?? []) : null;
    const dim = (key: string): boolean => !!on && !on.has(key);
    this.eLines.material.opacity = dim('eLines') ? 0.12 : 1;
    this.bLines.material.opacity = dim('bLines') ? 0.12 : 1;
    this.trails.material.opacity = dim('particles') ? 0.15 : 1;
    this.forces.material.opacity = dim('forces') ? 0.15 : 1;
    this.forces.setWidth(on?.has('forces') ? 3.6 : 2.2);
    this.eLines.setWidth(on?.has('eLines') ? 2.6 : 1.6);
    this.bLines.setWidth(on?.has('bLines') ? 2.5 : 1.5);
    for (const vis of this.visuals.values()) {
      const kindKey = vis.kind;
      vis.group.traverse((c) => {
        const mat = (c as THREE.Mesh).material as THREE.Material | undefined;
        if (!mat || Array.isArray(mat)) return;
        if (c.userData.baseOpacity === undefined) c.userData.baseOpacity = mat.opacity;
        mat.transparent = true;
        mat.opacity = dim(kindKey) ? 0.15 * c.userData.baseOpacity : c.userData.baseOpacity;
      });
      const pulse = on?.has(kindKey) ? 1.25 : 1;
      vis.group.scale.setScalar(pulse);
      if (vis.kind === 'surface' || vis.kind === 'loop' || vis.kind === 'wire') vis.group.scale.setScalar(1);
    }
  }

  get emphasis(): string | null {
    return this.emph;
  }

  // ------------------------------------------------------------ following the sim
  /**
   * Brings the GPU systems up to date with the sim (blueprint 6.1: the view updates itself from the sim,
   * so no host copies GPU glue). Cheap when nothing changed. Returns true when the scene (objects or
   * constants) changed since the last call, so the host can refresh what depends on its own settings.
   */
  sync(sim: VectorsSim): boolean {
    if (sim.epoch !== this.synced.epoch) {
      // loaded or reset: the beam's emitted particles cannot be stepped back, it starts empty
      this.synced.epoch = sim.epoch;
      this.synced.forwardSteps = sim.forwardSteps;
      // (the guns themselves persist through swarm.reset(); only a changed gun set rebuilds them)
      this.beamPending = 0;
      this.swarm.reset();
    }
    this.beamPending += sim.forwardSteps - this.synced.forwardSteps;
    this.synced.forwardSteps = sim.forwardSteps;
    if (sim.revision === this.synced.revision) return false;
    this.synced.revision = sim.revision;
    this.swarm.setFields(sim.src, sim.k);
    this.tracers.setFields(sim.src, sim.k);
    this.syncGuns(sim);
    return true;
  }

  private syncGuns(sim: VectorsSim): void {
    const guns = sim.objects.filter((o): o is GunObj => o.kind === 'gun').slice(0, MAX_GUNS);
    const key = JSON.stringify([guns, sim.k]);
    if (key === this.gunKey) return;
    this.gunKey = key;
    this.swarm.setGuns(
      guns.map((g) => ({ pos: g.pos, dir: normalize([...g.dir] as Vec3), speed: g.speed, q: PARTICLES[g.species].q, m: PARTICLES[g.species].m, spread: g.spread })),
    );
    // Colour range of the beam speed β: twice the fastest launch speed (fields can accelerate the
    // beam), capped at 1.
    this.betaMax = Math.min(1, 2 * Math.max(0.005, ...guns.map((g) => g.speed)));
    this.swarm.setBetaRange(0, this.betaMax);
    this.swarm.points.visible = guns.length > 0;
  }

  /**
   * Per-frame visual steps: the GPU beam catches up with the sim's forward steps (at most GPU_STEPS_CAP),
   * the flow tracers (an illustration, not particles) move by `seconds` of real time. Call after `sync`.
   */
  advance(seconds: number, tracers: ViewSettings['tracers'], dt: number): void {
    if (this.beamPending > 0) {
      this.beamLagging = this.beamPending > GPU_STEPS_CAP;
      this.swarm.step(Math.min(this.beamPending, GPU_STEPS_CAP), dt);
      this.beamPending = 0;
    }
    this.tracers.points.visible = tracers !== 'off';
    if (tracers !== 'off') {
      this.tracers.setField(tracers);
      this.tracers.update(seconds);
    }
  }

  /** The GPU systems hold the sim's current state (used by tests and screenshots to wait). */
  syncedWith(sim: VectorsSim): boolean {
    return sim.revision === this.synced.revision && sim.epoch === this.synced.epoch && sim.forwardSteps === this.synced.forwardSteps && this.beamPending === 0;
  }

  // ------------------------------------------------------------ frame
  /** CSS size of the view and the size in device pixels it is rendered at (line widths are in pixels). */
  resize(w: number, h: number, pixelWidth: number, pixelHeight: number): void {
    this.width = w;
    this.height = h;
    const dpr = pixelWidth / Math.max(1, w);
    for (const l of [this.eLines, this.bLines, this.trails, this.forces, this.velocities]) l.setResolution(pixelWidth, pixelHeight, dpr);
  }

  setDetail(d: VectorsDetail): void {
    this.swarm.setQuality(d.simScale);
    this.tracers.setQuality(d.simScale);
  }

  /** Pin the DOM labels to their objects as seen by `camera`. */
  updateLabels(camera: THREE.Camera): void {
    this.labels.update(camera, this.width, this.height);
  }

  /** Colormap texture for a legend or shader. */
  lut(kind: 'sequential' | 'diverging' | 'cyclic'): THREE.DataTexture {
    return this.res.track(colormapTexture(kind));
  }

  dispose(): void {
    for (const id of [...this.visuals.keys()]) this.removeVisual(id);
    for (const c of [...this.isoGroup.children]) {
      const m = c as THREE.Mesh;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.swarm.dispose();
    this.tracers.dispose();
    this.slice.dispose();
    this.trapSphere.geometry.dispose();
    (this.trapSphere.material as THREE.Material).dispose();
    this.labels.dispose();
    this.res.disposeAll();
  }
}

/**
 * Position on the diverging map of the equipotential at φ = f·s (s the worker's reference potential,
 * levels |f| = 0.25 … 4): a signed logarithm, |f| = 4 at the ends and |f| = 1/8 at the centre.
 */
export function isoColorT(f: number): number {
  return 0.5 + 0.5 * Math.sign(f) * ((Math.log2(Math.abs(f)) + 3) / 5);
}

/** Arrow as line segments: shaft a→b plus a two-stroke head. */
export function pushArrow(out: number[], a: THREE.Vector3, b: THREE.Vector3, head: number): void {
  out.push(a.x, a.y, a.z, b.x, b.y, b.z);
  const d = b.clone().sub(a);
  const len = d.length();
  if (len < 1e-6) return;
  d.divideScalar(len);
  const side = new THREE.Vector3().crossVectors(d, Math.abs(d.y) < 0.9 ? UP : new THREE.Vector3(1, 0, 0)).normalize();
  const hl = Math.min(head, len * 0.4);
  for (const s of [1, -1]) {
    const p = b.clone().addScaledVector(d, -hl).addScaledVector(side, s * hl * 0.5);
    out.push(b.x, b.y, b.z, p.x, p.y, p.z);
  }
}

/** 2nd and 98th percentile of positive magnitudes, for log colour scaling. */
function robustRange(m: Float32Array): MagRange {
  const vals: number[] = [];
  const stride = Math.max(1, Math.floor(m.length / 4000));
  for (let i = 0; i < m.length; i += stride) if (m[i]! > 0 && Number.isFinite(m[i]!)) vals.push(m[i]!);
  if (vals.length < 2) return { lo: 1e-3, hi: 1 };
  vals.sort((a, b) => a - b);
  const lo = vals[Math.floor(vals.length * 0.02)]!;
  const hi = vals[Math.floor(vals.length * 0.98)]!;
  return hi > lo * 1.01 ? { lo, hi } : { lo: lo / 3, hi: hi * 3 };
}

function haloTexture(): THREE.DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const dx = (i + 0.5) / n - 0.5;
      const dy = (j + 0.5) / n - 0.5;
      const r = Math.sqrt(dx * dx + dy * dy) * 2;
      const a = Math.max(0, 1 - r) ** 2.4 * 0.9;
      const k = (j * n + i) * 4;
      data[k] = data[k + 1] = data[k + 2] = 255;
      data[k + 3] = Math.round(a * 255);
    }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.needsUpdate = true;
  return t;
}

/** Minimal merge of non-indexed/indexed geometries with position only. */
function mergeGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const g of geos) {
    const ng = g.index ? g.toNonIndexed() : g;
    const a = ng.getAttribute('position');
    for (let i = 0; i < a.count; i++) pos.push(a.getX(i), a.getY(i), a.getZ(i));
    if (ng !== g) ng.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return out;
}
