/**
 * The atom, as one group placed by the sim's region: a glowing cloud whose brightness follows |ψ|² and whose hue is the phase. The atom's z axis
 * points up (x → x, y → −z of the group, like the sheet of the wave lab). The cloud is computed for every point of every line of sight from one
 * table of the orbitals over (r, θ), so there is no grid to see, however close the camera gets.
 */
import * as THREE from 'three/webgpu';
import {
  Break, Fn, If, Loop, atan, cameraPosition, cos, dot, exp, float, fract, interleavedGradientNoise, max, min, mix, modelWorldMatrixInverse, normalize, positionLocal,
  screenCoordinate, screenUV, select, sin, smoothstep, sqrt, texture, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import type { Vec3 } from '../../physics/core/vec3';
import { hydrogenEnergy, meanPosition } from '../../physics/quantum/hydrogen';
import { BOHR_NM } from '../../physics/quantum/units';
import { phaseTexture } from '../../render/colormapTexture';
import { Dots } from '../../render/dots';
import { LabelLayer } from '../../render/labels';
import { FatLines } from '../../render/lines';
import { placeRoot } from '../../render/regionRoot';
import { EDGE_COLOR, HIT_COLOR, LAUNCH_COLOR } from './colors';
import { fastest } from './sim/atomModel';
import type { AtomSim } from './sim/atomSim';
import { TABLE_POLE, TABLE_R, atomTable } from './sim/atomTable';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

export interface AtomDisplay {
  gamma: number;
  /** How strongly the cloud glows and hides what is behind it. */
  glow: number;
  phase: boolean;
  /** Mean position with its path. */
  mean: boolean;
  /** Everything beyond this vertical plane is left out: direction (radians, from +x towards −z of the group) and distance as a part of the radius. */
  cut: { angle: number; offset: number } | null;
}

export interface AtomDetail {
  /** Points per line of sight. */
  steps: number;
  /** Resolution of the cloud as a part of the screen's. */
  fraction: number;
}

/** Atom coordinates (z up) in the group. */
const toView = (p: Vec3, s = 1): THREE.Vector3 => new THREE.Vector3(p[0] * s, p[2] * s, -p[1] * s);

/** The step along the ray grows with the distance from the nucleus; within this part of the radius it no longer shrinks. */
const CORE = 0.08;

export class AtomView {
  readonly root = new THREE.Group();
  private readonly labels: LabelLayer;
  /** The ball with the cloud, in a scene of its own, and the small picture it is drawn into. */
  private readonly cloud: THREE.Mesh;
  private readonly cloudScene = new THREE.Scene();
  private readonly small = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private fraction = 0.5;
  /** The same ball in the main scene: shows that picture. */
  private readonly screen: THREE.Mesh;
  private readonly face: THREE.Mesh;
  private readonly table: THREE.DataTexture;
  private readonly hue = phaseTexture();
  private readonly hits = new Dots({ size: 3.5, vertexColors: true, transparent: true, opacity: 0.95 });
  private readonly marks = new Dots({ size: 7, vertexColors: true, transparent: true, opacity: 1 });
  private readonly lines = new FatLines({ width: 1.6, opacity: 0.95 });
  private readonly thin = new FatLines({ width: 1, opacity: 0.4 });
  private readonly u = {
    re: uniform(new THREE.Vector4()),
    im: uniform(new THREE.Vector4()),
    m: uniform(new THREE.Vector4()),
    gamma: uniform(0.5),
    glow: uniform(6),
    phase: uniform(1),
    steps: uniform(96, 'int'),
    normal: uniform(new THREE.Vector3(0, 0, 1)),
    offset: uniform(2),
  };
  private scale: number[] = [1, 1, 1, 1];
  private states = '';
  private synced = { revision: -1, cut: '' };
  /** Bohr radii that fill the region, as drawn: follows the sim's within a few tenths of a second. */
  private shown = 0;
  private width = 1;
  private heightPx = 1;

  constructor(host: { overlay: HTMLElement }, private readonly region: AtomSim['region']) {
    this.labels = new LabelLayer(host.overlay);
    placeRoot(this.root, region);
    this.table = new THREE.DataTexture(new Uint16Array(4 * TABLE_R * TABLE_POLE), TABLE_R, TABLE_POLE, THREE.RGBAFormat, THREE.HalfFloatType);
    this.table.minFilter = THREE.LinearFilter;
    this.table.magFilter = THREE.LinearFilter;
    const ball = new THREE.SphereGeometry(1.02, 48, 32);
    this.cloud = new THREE.Mesh(ball, this.makeCloud());
    this.cloud.matrixAutoUpdate = false;
    this.cloud.matrixWorldAutoUpdate = false;
    this.cloud.frustumCulled = false;
    this.cloudScene.add(this.cloud);
    const show = this.base();
    show.side = THREE.BackSide;
    show.fragmentNode = texture(this.small.texture, screenUV);
    this.screen = new THREE.Mesh(ball, show);
    this.face = new THREE.Mesh(new THREE.CircleGeometry(1, 96), this.makeFace());
    this.face.frustumCulled = false; // the shader moves the vertices
    for (const m of [this.screen, this.face]) m.raycast = () => {};
    this.screen.renderOrder = 2;
    this.thin.object.renderOrder = 1;
    this.hits.object.renderOrder = 3;
    this.marks.object.renderOrder = 4;
    this.lines.object.renderOrder = 4;
    for (const m of [this.hits.material, this.marks.material, this.lines.material]) m.depthTest = false;
    this.root.add(this.thin.object, this.screen, this.face, this.hits.object, this.lines.object, this.marks.object);
  }

  setDetail(d: AtomDetail): void {
    this.u.steps.value = d.steps;
    this.fraction = d.fraction;
  }

  // ------------------------------------------------------------------ shader
  /** ψ/√(density of full brightness) at q, a point of the unit ball that is the picture. */
  private psi(q: AnyNode): AnyNode {
    const { u } = this;
    const rho = sqrt(max(q.x.mul(q.x).add(q.z.mul(q.z)), 1e-12)).toVar();
    const r = sqrt(rho.mul(rho).add(q.y.mul(q.y)));
    const v = q.y.div(q.y.abs().add(rho));
    // texel centres hold the samples: 0 … N − 1 maps to (0.5 … N − 0.5)/N
    const uv = vec2(sqrt(r).mul(TABLE_R - 1).add(0.5).div(TABLE_R), v.mul(0.5).add(0.5).mul(TABLE_POLE - 1).add(0.5).div(TABLE_POLE));
    const f: AnyNode = (texture(this.table, uv) as AnyNode).level(0).toVar();
    // on the axis itself the direction is of no account: every state with m ≠ 0 is 0 there
    const turns = atan(q.z.negate(), select(q.x.abs().add(q.z.abs()).lessThan(1e-9), float(1), q.x)).div(2 * Math.PI);
    // m·φ folded back into [−π, π], where sin and cos are specified
    const a: AnyNode = fract(u.m.mul(turns).add(0.5)).sub(0.5).mul(2 * Math.PI).toVar();
    const [c, s]: AnyNode[] = [cos(a).toVar(), sin(a).toVar()];
    return vec2(dot(f, u.re.mul(c).sub(u.im.mul(s))), dot(f, u.re.mul(s).add(u.im.mul(c))));
  }

  private color(psi: AnyNode): AnyNode {
    const at = psi.div(max(max(psi.x.abs(), psi.y.abs()), 1e-9)).mul(0.45).add(0.5);
    return mix(vec3(0.5, 0.74, 1), (texture(this.hue, at) as AnyNode).level(0).rgb, this.u.phase);
  }

  private base(): THREE.NodeMaterial {
    const mat = new THREE.NodeMaterial();
    mat.transparent = true;
    mat.depthWrite = false;
    mat.depthTest = false;
    mat.fog = false;
    mat.lights = false;
    // the shader's colours are already multiplied by their opacity
    mat.blending = THREE.CustomBlending;
    mat.blendSrc = THREE.OneFactor;
    mat.blendDst = THREE.OneMinusSrcAlphaFactor;
    return mat;
  }

  /** The light of the cloud along each line of sight, and how much it hides. Drawn into the small picture. */
  private makeCloud(): THREE.NodeMaterial {
    const mat = this.base();
    mat.side = THREE.BackSide; // the far side of the ball: also there when the camera is inside
    const { u } = this;
    const eye: AnyNode = varying(modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz);
    const end: AnyNode = varying(positionLocal);
    mat.fragmentNode = Fn(() => {
      const ray = normalize(end.sub(eye)).toVar();
      const near = dot(eye, ray).negate().toVar(); // where the ray comes closest to the nucleus
      const b2 = max(dot(eye, eye).sub(near.mul(near)), 0).toVar();
      b2.greaterThan(1).discard();
      const half = sqrt(max(float(1).sub(b2), 0)).toVar();
      const t0 = max(near.sub(half), 0).toVar();
      const t1 = near.add(half).toVar();
      // the cut takes away everything on the far side of its plane, seen from the nucleus
      const toward = dot(u.normal, ray).toVar();
      const meet = u.offset.sub(dot(u.normal, eye)).div(select(toward.abs().lessThan(1e-6), float(1e-6), toward)).toVar();
      // braces matter in these branches: a returned node would become a `return` of the shader
      If(toward.lessThan(0), () => {
        t0.assign(max(t0, meet));
      }).Else(() => {
        t1.assign(min(t1, meet));
      });
      t1.lessThanEqual(t0).discard();

      const light = vec3(0).toVar();
      const through = float(1).toVar(); // share of the light from behind that still gets through
      // steps of equal length in asinh(distance/h): short near the nucleus, long outside
      const h = sqrt(b2.add(CORE * CORE)).toVar();
      const asinh = (x: AnyNode): AnyNode => select(x.lessThan(0), float(-1), float(1)).mul(x.abs().add(sqrt(x.mul(x).add(1))).log());
      const w0 = asinh(t0.sub(near).div(h)).toVar();
      const dw = asinh(t1.sub(near).div(h)).sub(w0).div(float(u.steps)).toVar();
      const e = exp(w0.add(dw.mul(interleavedGradientNoise(screenCoordinate.xy)))).toVar(); // e^w at the present step
      const grow = exp(dw).toVar();
      const half0 = h.mul(0.5).toVar();
      Loop({ start: 0, end: u.steps, type: 'int' }, () => {
        const back = e.reciprocal().toVar();
        const ds = half0.mul(e.add(back)).mul(dw);
        const p = eye.add(ray.mul(near.add(half0.mul(e.sub(back))))).toVar();
        const v = this.psi(p).toVar();
        // thinned out over the last fifth of the radius: the ball ends there, the atom does not, and a rim would look like part of it
        const g = v.dot(v).pow(u.gamma).mul(smoothstep(0.64, 1, p.dot(p)).oneMinus()).toVar();
        const cover = float(1).sub(exp(min(g, 1.5).mul(u.glow).mul(ds).negate())).toVar();
        // dense parts also shine more, or everything thick would have one flat brightness
        light.addAssign(this.color(v).mul(mix(0.04, 1.1, min(g, 1))).mul(cover).mul(through));
        through.mulAssign(cover.oneMinus());
        If(through.lessThan(0.01), () => {
          Break();
        });
        e.mulAssign(grow);
      });
      return vec4(light, through.oneMinus());
    })() as AnyNode;
    return mat;
  }

  /** The cut face: a picture of |ψ|² in the plane, nearly opaque, so that dark shells look dark. */
  private makeFace(): THREE.NodeMaterial {
    const mat = this.base();
    mat.side = THREE.DoubleSide;
    mat.forceSinglePass = true;
    const { u } = this;
    // the disc is modelled in the plane z = 0 and turned in the vertex stage
    const across: AnyNode = vec3(u.normal.z, 0, u.normal.x.negate());
    const q: AnyNode = across.mul(positionLocal.x).add(vec3(0, positionLocal.y, 0)).mul(sqrt(max(float(1).sub(u.offset.mul(u.offset)), 0))).add(u.normal.mul(u.offset));
    mat.positionNode = q;
    const at: AnyNode = varying(q);
    mat.fragmentNode = Fn(() => {
      const w = this.psi(at).toVar();
      return vec4(this.color(w).mul(min(w.dot(w).pow(u.gamma), 1)), 0.92);
    })() as AnyNode;
    return mat;
  }

  /**
   * Render the cloud into its small picture. It is soft everywhere, so a part of the resolution is enough; what is sharp (the cut face, lines, dots)
   * is drawn in full. Call before the scene is rendered.
   */
  prerender(renderer: THREE.WebGPURenderer, camera: THREE.Camera, size: { width: number; height: number }): void {
    const w = Math.max(1, Math.round(size.width * this.fraction));
    const h = Math.max(1, Math.round(size.height * this.fraction));
    if (w !== this.small.width || h !== this.small.height) this.small.setSize(w, h);
    this.root.updateMatrixWorld();
    this.cloud.matrixWorld.copy(this.screen.matrixWorld);
    const before = renderer.getRenderTarget();
    const alpha = renderer.getClearAlpha();
    renderer.setClearAlpha(0); // where there is no cloud, nothing is hidden
    renderer.setRenderTarget(this.small);
    renderer.render(this.cloudScene, camera);
    renderer.setRenderTarget(before);
    renderer.setClearAlpha(alpha);
  }

  // ------------------------------------------------------------------ what follows the sim
  /** `ahead`: the fraction of a step the picture is past the last whole one. */
  sync(sim: AtomSim, d: AtomDisplay, ahead: number, realSeconds: number): void {
    const { u } = this;
    const extent = sim.extent();
    const states = `${sim.components.map((c) => `${c.n} ${c.l} ${c.m}`).join('|')} ${extent}`;
    if (states !== this.states) {
      const t = atomTable(sim.components, extent);
      const half = this.table.image.data as unknown as Uint16Array;
      for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(t.data[i]!);
      this.table.needsUpdate = true;
      this.scale = t.scale;
      this.states = states;
    }
    const time = sim.time() + ahead * sim.dt;
    const present = sim.present();
    const k = 1 / Math.sqrt(sim.exposure());
    const m = [0, 0, 0, 0];
    const re = [0, 0, 0, 0];
    const im = [0, 0, 0, 0];
    sim.components.forEach((c, i) => {
      m[i] = c.m;
      const p = present.find((o) => o.n === c.n && o.l === c.l && o.m === c.m);
      if (!p) return;
      const a = -hydrogenEnergy(c.n) * time;
      re[i] = k * this.scale[i]! * (p.re * Math.cos(a) - p.im * Math.sin(a));
      im[i] = k * this.scale[i]! * (p.re * Math.sin(a) + p.im * Math.cos(a));
    });
    u.re.value.fromArray(re);
    u.im.value.fromArray(im);
    u.m.value.fromArray(m);
    u.gamma.value = d.gamma;
    u.glow.value = d.glow;
    u.phase.value = d.phase ? 1 : 0;
    u.normal.value.set(d.cut ? Math.cos(d.cut.angle) : 0, 0, d.cut ? -Math.sin(d.cut.angle) : 1);
    u.offset.value = d.cut ? d.cut.offset : 2;

    // another atom size: the old one shrinks or grows into the new one
    this.shown = this.shown === 0 ? extent : this.shown * (extent / this.shown) ** (1 - Math.exp(-realSeconds / 0.12));
    if (Math.abs(this.shown / extent - 1) < 1e-3) this.shown = extent;
    const size = (this.region.halfSize * extent) / this.shown;
    this.screen.scale.setScalar(size);
    this.face.scale.setScalar(size);
    this.face.visible = d.cut !== null && Math.abs(d.cut.offset) < 1;
    const perBohr = this.region.halfSize / this.shown;
    const cut = JSON.stringify(d.cut);
    if (sim.revision !== this.synced.revision || cut !== this.synced.cut) this.syncHits(sim, d.cut);
    this.hits.object.scale.setScalar(perBohr);
    this.syncOverlay(sim, d, time, perBohr);
    this.synced = { revision: sim.revision, cut };
  }

  settled(sim: AtomSim): boolean {
    return sim.revision === this.synced.revision && this.shown === sim.extent();
  }

  private syncHits(sim: AtomSim, cut: AtomDisplay['cut']): void {
    const kept = sim.hits.map((p) => toView(p)).filter((v) => !cut || v.x * Math.cos(cut.angle) - v.z * Math.sin(cut.angle) <= cut.offset * sim.extent());
    const c = new THREE.Color(HIT_COLOR).multiplyScalar(kept.length > 1500 ? 0.5 : 0.8);
    this.hits.set(Float32Array.from(kept.flatMap((v) => [v.x, v.y, v.z])), Float32Array.from(kept.flatMap(() => [c.r, c.g, c.b])));
  }

  private syncOverlay(sim: AtomSim, d: AtomDisplay, time: number, perBohr: number): void {
    const keep = new Set<string>();
    const [pos, col, thinPos, thinCol, dotPos, dotCol]: number[][] = [[], [], [], [], [], []];
    const add = (a: THREE.Vector3, b: THREE.Vector3, color: string, thin = false): void => {
      const c = new THREE.Color(color);
      (thin ? thinPos! : pos!).push(a.x, a.y, a.z, b.x, b.y, b.z);
      (thin ? thinCol! : col!).push(c.r, c.g, c.b, c.r, c.g, c.b);
    };
    const mark = (p: THREE.Vector3, color: string): void => {
      const c = new THREE.Color(color);
      dotPos!.push(p.x, p.y, p.z);
      dotCol!.push(c.r, c.g, c.b);
    };
    const label = (id: string, at: THREE.Vector3, html: string, offsetY = -14): void => {
      this.labels.set(id, this.root.localToWorld(at), html, { offsetY });
      keep.add(id);
    };
    const R = this.region.halfSize;
    add(new THREE.Vector3(0, -1.1 * R, 0), new THREE.Vector3(0, 1.1 * R, 0), EDGE_COLOR, true);
    label('z', new THREE.Vector3(0, 1.1 * R, 0), '<span class="dim">z</span>');
    for (let i = 0; i < 96; i++) {
      const p = (k: number): THREE.Vector3 => new THREE.Vector3(R * Math.cos((k * Math.PI) / 48), 0, R * Math.sin((k * Math.PI) / 48));
      add(p(i), p(i + 1), EDGE_COLOR, true);
    }
    mark(new THREE.Vector3(), '#ffffff');
    label('nucleus', new THREE.Vector3(), '<span class="dim">nucleus</span>', 16);
    const nm = roundLength((0.6 * this.shown) * BOHR_NM);
    const half = (nm / BOHR_NM / 2) * perBohr;
    const y = -1.12 * R;
    const [a, b] = [new THREE.Vector3(-half, y, 0), new THREE.Vector3(half, y, 0)];
    add(a, b, '#dfe6ee');
    for (const e of [a, b]) add(e.clone().setY(y - 0.12), e.clone().setY(y + 0.12), '#dfe6ee');
    label('ruler', new THREE.Vector3(0, y, 0), `${nm} nm`, 14);
    if (d.mean) {
      const now = toView(meanPosition(sim.present(), time), perBohr);
      if (now.length() > 0.01 * R) {
        add(new THREE.Vector3(), now, LAUNCH_COLOR);
        mark(now, LAUNCH_COLOR);
      }
      if (now.length() > 0.04 * R) label('mean', now, `<span style="color:${LAUNCH_COLOR}">mean position</span>`, -16);
      // where it was during the last beat
      const T = (2 * Math.PI) / fastest(sim.components);
      let before = now;
      for (let i = 1; i <= 64; i++) {
        const next = toView(meanPosition(sim.present(), time - (T * i) / 64), perBohr);
        add(before, next, LAUNCH_COLOR, true);
        before = next;
      }
    }
    this.lines.set(pos!, col!);
    this.thin.set(thinPos!, thinCol!);
    this.marks.set(Float32Array.from(dotPos!), Float32Array.from(dotCol!));
    this.labels.prune(keep);
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.heightPx = height;
  }

  /** Call when the camera has moved. */
  updateLabels(camera: THREE.Camera): void {
    // seen from the side that was taken away the face is in front of the cloud, otherwise behind it
    const n = this.u.normal.value;
    const eye = this.root.worldToLocal(camera.position.clone());
    this.face.renderOrder = eye.dot(n) > this.u.offset.value * this.screen.scale.x ? 2.5 : 1.5;
    this.labels.update(camera, this.width, this.heightPx);
  }

  dispose(): void {
    this.labels.dispose();
    for (const m of [this.cloud, this.screen, this.face]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.small.dispose();
    this.table.dispose();
    this.hue.dispose();
    this.hits.dispose();
    this.marks.dispose();
    this.lines.dispose();
    this.thin.dispose();
  }
}

/** The largest of 1, 2, 5 times a power of ten that is not above x. */
function roundLength(x: number): number {
  const p = 10 ** Math.floor(Math.log10(x));
  const f = [5, 2, 1].find((k) => k * p <= x * (1 + 1e-9)) ?? 1;
  return Number((f * p).toPrecision(1));
}
