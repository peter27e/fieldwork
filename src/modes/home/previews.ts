import * as THREE from 'three';
import type { ModeId } from '../mode';
import { ResourceTracker } from '../../app/resources';
import { FixedSteps } from '../../app/clock';
import { sampleColormap, colormapTexture } from '../../render/colormapTexture';
import type { FieldSources, ParticleState, PointCharge } from '../../physics/vectors/types';
import { OUR_UNIVERSE } from '../../physics/vectors/types';
import { electricField } from '../../physics/vectors/fields';
import { traceFieldLine } from '../../physics/vectors/fieldLines';
import { borisInit, borisStep } from '../../physics/vectors/boris';
import { expm2, type Mat2 } from '../../physics/previews/linear2d';
import { rigidBodyStep, type RigidBodyState } from '../../physics/previews/rigidBody';
import { createWave1D, setGaussian, waveStep, type Wave1D } from '../../physics/previews/wave1d';
import { stringPosition, stringVelocity, type StringLoop } from '../../physics/previews/stringLoop';
import { norm } from '../../physics/core/vec3';

/** A small live simulation shown inside a home-screen portal. */
export interface Preview {
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
  /** `pointer` is in portal-local coordinates [−1, 1]², or null when the portal is not hovered. */
  update(dt: number, t: number, pointer: { x: number; y: number } | null): void;
  dispose(): void;
}

const ortho = (): THREE.OrthographicCamera => {
  const c = new THREE.OrthographicCamera(-1, 1, 1, -1, -10, 10);
  c.position.z = 5;
  return c;
};

// ---------------------------------------------------------------- Vectors
class VectorsPreview implements Preview {
  scene = new THREE.Scene();
  camera = ortho();
  private res = new ResourceTracker();
  private src: FieldSources;
  private mover: PointCharge;
  private lines: THREE.LineSegments;
  private chargeDots: THREE.Points;
  private particles: { s: ParticleState; trail: number[]; age: number }[] = [];
  private trails: THREE.LineSegments;
  private target: [number, number] = [0.35, 0.45];
  private dirty = true;
  /** Boris step in natural units; the particles run at 1.6 time units per real second. */
  private static readonly H = 0.004;
  private clock = new FixedSteps(1.6 / VectorsPreview.H);

  constructor() {
    this.mover = { pos: [0.35, 0.45, 0], q: 1.2, radius: 0.035 };
    this.src = {
      charges: [
        { pos: [-0.4, 0.05, 0], q: 1.6, radius: 0.035 },
        { pos: [0.25, -0.35, 0], q: -2, radius: 0.035 },
        this.mover,
      ],
      wires: [],
      uniformE: [0, 0, 0],
      uniformB: [0, 0, 0],
    };
    const lg = this.res.track(new THREE.BufferGeometry());
    this.lines = new THREE.LineSegments(lg, this.res.track(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95 })));
    const dg = this.res.track(new THREE.BufferGeometry());
    this.chargeDots = new THREE.Points(
      dg,
      this.res.trackMaterial(new THREE.PointsMaterial({ size: 14, vertexColors: true, sizeAttenuation: false, map: this.res.track(dotTexture()), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })),
    );
    const tg = this.res.track(new THREE.BufferGeometry());
    this.trails = new THREE.LineSegments(tg, this.res.track(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
    this.scene.add(this.lines, this.trails, this.chargeDots);
    for (let i = 0; i < 3; i++) this.spawn(i * 1.7);
  }

  private spawn(age = 0): void {
    const y = -0.8 + Math.random() * 1.6;
    const s: ParticleState = { pos: [-1.1, y, 0], u: [0.32 + Math.random() * 0.12, (Math.random() - 0.5) * 0.08, 0], q: -0.05, m: 0.25 };
    borisInit(s, this.src, OUR_UNIVERSE, VectorsPreview.H);
    this.particles.push({ s, trail: [], age });
  }

  update(dt: number, _t: number, pointer: { x: number; y: number } | null): void {
    if (pointer) this.target = [pointer.x * 0.95, pointer.y * 0.95];
    const p = this.mover.pos;
    const k = 1 - Math.exp(-dt * 10);
    const nx = p[0] + (this.target[0] - p[0]) * k;
    const ny = p[1] + (this.target[1] - p[1]) * k;
    if (Math.abs(nx - p[0]) + Math.abs(ny - p[1]) > 1e-5) this.dirty = true;
    p[0] = nx;
    p[1] = ny;
    if (this.dirty) this.rebuildLines();
    this.dirty = false;
    // test particles under the Lorentz force (Boris), with fading trails
    const steps = this.clock.take(dt);
    for (const prt of this.particles) {
      for (let i = 0; i < steps; i++) borisStep(prt.s, this.src, OUR_UNIVERSE, VectorsPreview.H);
      prt.age += dt;
      prt.trail.push(prt.s.pos[0], prt.s.pos[1]);
      if (prt.trail.length > 160) prt.trail.splice(0, 2);
    }
    this.particles = this.particles.filter((q) => Math.abs(q.s.pos[0]) < 1.3 && Math.abs(q.s.pos[1]) < 1.3 && q.age < 9);
    while (this.particles.length < 3) this.spawn();
    this.writeTrails();
  }

  private rebuildLines(): void {
    const pos: number[] = [];
    const col: number[] = [];
    const c = new THREE.Color();
    const E: [number, number, number] = [0, 0, 0];
    const addLine = (pts: Float64Array, count: number): void => {
      for (let i = 0; i + 1 < count; i++) {
        for (const j of [i, i + 1]) {
          const x = pts[j * 3]!;
          const y = pts[j * 3 + 1]!;
          pos.push(x, y, 0);
          electricField(this.src, OUR_UNIVERSE, [x, y, 0], E);
          const t = (Math.log10(norm(E) + 1e-9) + 0.6) / 2.6;
          sampleColormap('sequential', 0.15 + 0.85 * t, c);
          col.push(c.r, c.g, c.b);
        }
      }
    };
    for (const ch of this.src.charges) {
      const n = Math.round(Math.abs(ch.q) * 9);
      const dir = ch.q > 0 ? 1 : -1;
      for (let i = 0; i < n; i++) {
        const a = ((i + 0.5) / n) * Math.PI * 2;
        const start: [number, number, number] = [ch.pos[0] + Math.cos(a) * ch.radius * 1.05, ch.pos[1] + Math.sin(a) * ch.radius * 1.05, 0];
        const line = traceFieldLine(this.src, OUR_UNIVERSE, start, { field: 'E', direction: dir, maxLength: 5, tol: 1e-5, bounds: 1.3, maxPoints: 400 });
        if (dir < 0 && line.end !== 'bounds') continue; // drawn already from the positive end
        addLine(line.points, line.count);
      }
    }
    const g = this.lines.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const dpos: number[] = [];
    const dcol: number[] = [];
    for (const ch of this.src.charges) {
      dpos.push(ch.pos[0], ch.pos[1], 0.1);
      sampleColormap('diverging', ch.q > 0 ? 1 : 0, c);
      dcol.push(c.r * 1.6, c.g * 1.6, c.b * 1.6);
    }
    this.chargeDots.geometry.setAttribute('position', new THREE.Float32BufferAttribute(dpos, 3));
    this.chargeDots.geometry.setAttribute('color', new THREE.Float32BufferAttribute(dcol, 3));
  }

  private writeTrails(): void {
    const pos: number[] = [];
    const col: number[] = [];
    for (const p of this.particles) {
      const n = p.trail.length / 2;
      for (let i = 0; i + 1 < n; i++) {
        pos.push(p.trail[i * 2]!, p.trail[i * 2 + 1]!, 0.05, p.trail[i * 2 + 2]!, p.trail[i * 2 + 3]!, 0.05);
        const a = i / n;
        const b = (i + 1) / n;
        col.push(0.9 * a, 0.95 * a, 1.0 * a, 0.9 * b, 0.95 * b, 1.0 * b);
      }
    }
    const g = this.trails.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  }

  dispose(): void {
    this.res.disposeAll();
  }
}

// ---------------------------------------------------------------- Matrices
class MatricesPreview implements Preview {
  scene = new THREE.Scene();
  camera = ortho();
  private res = new ResourceTracker();
  private n = 1400;
  private xs = new Float64Array(this.n * 2);
  private points: THREE.Points;
  private A: Mat2 = [-0.18, -1.3, 0.75, -0.18];
  private axes: THREE.LineSegments;

  constructor() {
    for (let i = 0; i < this.n; i++) this.respawn(i, true);
    const g = this.res.track(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.n * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.n * 3), 3));
    this.points = new THREE.Points(
      g,
      this.res.trackMaterial(new THREE.PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })),
    );
    const ag = this.res.track(new THREE.BufferGeometry());
    ag.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 0, -1, 0, 0, 1, 0], 3));
    this.axes = new THREE.LineSegments(ag, this.res.track(new THREE.LineBasicMaterial({ color: 0x2a3440 })));
    this.scene.add(this.axes, this.points);
  }

  private respawn(i: number, anywhere = false): void {
    const stable = this.A[0] + this.A[3] < 0;
    const r = anywhere ? Math.sqrt(Math.random()) * 1.35 : stable ? 1.3 + Math.random() * 0.1 : 0.02 + Math.random() * 0.05;
    const a = Math.random() * Math.PI * 2;
    this.xs[i * 2] = r * Math.cos(a);
    this.xs[i * 2 + 1] = r * Math.sin(a);
  }

  update(dt: number, _t: number, pointer: { x: number; y: number } | null): void {
    if (pointer) {
      const sigma = -0.3 + 0.45 * (pointer.x + 1) * 0.5;
      const w = 0.4 + 1.6 * (pointer.y + 1) * 0.5;
      this.A = [sigma, -w, 0.6 * w, sigma];
    }
    const M = expm2(this.A, dt);
    const pos = this.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = this.points.geometry.getAttribute('color') as THREE.BufferAttribute;
    const c = new THREE.Color();
    for (let i = 0; i < this.n; i++) {
      const x = this.xs[i * 2]!;
      const y = this.xs[i * 2 + 1]!;
      let nx = M[0] * x + M[1] * y;
      let ny = M[2] * x + M[3] * y;
      const r = Math.hypot(nx, ny);
      if (r < 0.015 || r > 1.45) {
        this.respawn(i);
        nx = this.xs[i * 2]!;
        ny = this.xs[i * 2 + 1]!;
      }
      this.xs[i * 2] = nx;
      this.xs[i * 2 + 1] = ny;
      pos.setXYZ(i, nx, ny, 0);
      const vx = this.A[0] * nx + this.A[1] * ny;
      const vy = this.A[2] * nx + this.A[3] * ny;
      sampleColormap('sequential', 0.2 + 0.8 * Math.min(1, Math.hypot(vx, vy) / 1.4), c);
      col.setXYZ(i, c.r, c.g, c.b);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
  }

  dispose(): void {
    this.res.disposeAll();
  }
}

// ---------------------------------------------------------------- Tensors
class TensorsPreview implements Preview {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
  private res = new ResourceTracker();
  private body = new THREE.Group();
  private I: [number, number, number];
  private state: RigidBodyState;
  private axis = 1;
  private arrow: THREE.ArrowHelper;
  /** Splitting step; the body turns in real time. */
  private static readonly H = 0.004;
  private clock = new FixedSteps(1 / TensorsPreview.H);

  constructor() {
    const dims: [number, number, number] = [0.25, 0.6, 1.0];
    const [a, b, c] = dims;
    this.I = [b * b + c * c, a * a + c * c, a * a + b * b];
    this.state = { L: [0, 0, 0], q: [1, 0, 0, 0] };
    this.spinAbout(1);
    const geo = this.res.track(new THREE.BoxGeometry(a, b, c));
    const faces = new THREE.Mesh(geo, this.res.track(new THREE.MeshBasicMaterial({ color: 0x0c1a22, transparent: true, opacity: 0.85 })));
    const edges = new THREE.LineSegments(this.res.track(new THREE.EdgesGeometry(geo)), this.res.track(new THREE.LineBasicMaterial({ color: new THREE.Color(0.95, 0.72, 0.42) })));
    this.body.add(faces, edges);
    this.arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 0.8, 0x7ee0ff, 0.12, 0.07);
    this.res.trackObject(this.arrow);
    this.scene.add(this.body, this.arrow);
    this.camera.position.set(2.2, 1.4, 2.6);
    this.camera.lookAt(0, 0, 0);
  }

  private spinAbout(axis: number): void {
    this.axis = axis;
    const L: [number, number, number] = [0.02, 0.02, 0.02];
    L[axis] = 3.0;
    this.state = { L, q: [1, 0, 0, 0] };
  }

  update(dt: number, _t: number, pointer: { x: number; y: number } | null): void {
    if (pointer) {
      const axis = pointer.x < -0.33 ? 0 : pointer.x < 0.33 ? 1 : 2;
      if (axis !== this.axis) this.spinAbout(axis);
    }
    const steps = this.clock.take(dt);
    for (let i = 0; i < steps; i++) rigidBodyStep(this.state, this.I, TensorsPreview.H);
    const [w, x, y, z] = this.state.q;
    this.body.quaternion.set(x, y, z, w);
    const L = this.state.L;
    const omega = new THREE.Vector3(L[0] / this.I[0], L[1] / this.I[1], L[2] / this.I[2]).applyQuaternion(this.body.quaternion);
    const len = omega.length();
    if (len > 1e-9) this.arrow.setDirection(omega.clone().normalize());
    this.arrow.setLength(0.35 + 0.18 * len, 0.12, 0.07);
  }

  dispose(): void {
    this.res.disposeAll();
  }
}

// ---------------------------------------------------------------- Relativity
const LENS_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec2 uLens;
uniform float uThetaE;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 stars(vec2 b) {
  vec3 col = vec3(0.0);
  vec2 cell = floor(b * 22.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 c = cell + vec2(float(i), float(j));
    float h = hash(c);
    if (h < 0.55) continue;
    vec2 sp = (c + vec2(hash(c + 3.1), hash(c + 7.7))) / 22.0;
    float d = length(b - sp);
    float br = pow(hash(c + 1.3), 3.0) * 1.8 + 0.15;
    vec3 tint = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.8, 0.6), hash(c + 9.2));
    col += tint * br * exp(-d * d / (2.0 * 0.0045 * 0.0045));
  }
  // a faint galaxy fixed in the source plane: shows an Einstein ring when aligned
  vec2 g = b - vec2(0.12, -0.08);
  col += vec3(0.55, 0.6, 0.9) * 0.9 * exp(-dot(g, g) / (2.0 * 0.05 * 0.05));
  return col;
}
void main() {
  vec2 th = vUv * 2.0 - 1.0 - uLens;
  float r2 = max(dot(th, th), 1e-8);
  vec2 beta = th - uThetaE * uThetaE * th / r2;   // lens equation (weak field)
  vec3 col = stars(beta + uLens);
  float r = sqrt(r2);
  col += vec3(0.35, 0.55, 0.8) * 0.12 * exp(-pow((r - uThetaE) / 0.004, 2.0));
  gl_FragColor = vec4(col, 1.0);
}`;

class RelativityPreview implements Preview {
  scene = new THREE.Scene();
  camera = ortho();
  private res = new ResourceTracker();
  private mat: THREE.ShaderMaterial;
  private lens = new THREE.Vector2(0.2, 0.0);

  constructor() {
    this.mat = this.res.track(
      new THREE.ShaderMaterial({
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: LENS_FRAG,
        uniforms: { uLens: { value: this.lens }, uThetaE: { value: 0.16 } },
        depthTest: false,
      }),
    );
    const quad = new THREE.Mesh(this.res.track(new THREE.PlaneGeometry(2, 2)), this.mat);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  update(dt: number, t: number, pointer: { x: number; y: number } | null): void {
    const target = pointer ? new THREE.Vector2(pointer.x, pointer.y) : new THREE.Vector2(0.45 * Math.cos(t * 0.21), 0.3 * Math.sin(t * 0.33));
    this.lens.lerp(target, 1 - Math.exp(-dt * (pointer ? 8 : 1.5)));
  }

  dispose(): void {
    this.res.disposeAll();
  }
}

// ---------------------------------------------------------------- Quantum
class QuantumPreview implements Preview {
  scene = new THREE.Scene();
  camera = ortho();
  private res = new ResourceTracker();
  private w: Wave1D;
  private V0 = 1.4;
  private width = 1.0;
  private curve: THREE.Mesh;
  private barrier: THREE.LineSegments;
  private age = 0;
  private phaseTex: THREE.DataTexture;
  /** Split-step Fourier step; the packet runs at 3.5 time units per real second. */
  private static readonly H = 0.01;
  private clock = new FixedSteps(3.5 / QuantumPreview.H);

  constructor() {
    this.w = createWave1D(512, 48);
    this.setPotential();
    this.launch();
    const n = this.w.n;
    const g = this.res.track(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3));
    g.setAttribute('phase', new THREE.BufferAttribute(new Float32Array(n * 2), 1));
    g.setAttribute('amp', new THREE.BufferAttribute(new Float32Array(n * 2), 1));
    const idx: number[] = [];
    for (let i = 0; i + 1 < n; i++) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
    g.setIndex(idx);
    this.phaseTex = this.res.track(colormapTexture('cyclic'));
    const mat = this.res.track(
      new THREE.ShaderMaterial({
        uniforms: { uPhase: { value: this.phaseTex } },
        vertexShader: 'attribute float phase; attribute float amp; varying float vP; varying float vA; void main(){ vP = phase; vA = amp; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform sampler2D uPhase; varying float vP; varying float vA; void main(){ vec3 c = texture2D(uPhase, vec2(vP, 0.5)).rgb; gl_FragColor = vec4(c * (0.25 + 0.95 * vA), 1.0); }',
        side: THREE.DoubleSide,
      }),
    );
    this.curve = new THREE.Mesh(g, mat);
    this.barrier = new THREE.LineSegments(this.res.track(new THREE.BufferGeometry()), this.res.track(new THREE.LineBasicMaterial({ color: 0x8c96a3 })));
    this.scene.add(this.barrier, this.curve);
    this.drawBarrier();
  }

  private setPotential(): void {
    const { x, V } = this.w;
    for (let i = 0; i < x.length; i++) V[i] = Math.abs(x[i]! - 2) < this.width / 2 ? this.V0 : 0;
  }

  private launch(): void {
    setGaussian(this.w, -9, 1.6, 1.65);
    this.w.t = 0;
    this.age = 0;
  }

  private drawBarrier(): void {
    const sx = 2 / this.w.L;
    const x0 = (2 - this.width / 2) * sx;
    const x1 = (2 + this.width / 2) * sx;
    const y0 = -0.75;
    const y1 = y0 + this.V0 * 0.55;
    this.barrier.geometry.setAttribute('position', new THREE.Float32BufferAttribute([x0, y0, 0, x0, y1, 0, x0, y1, 0, x1, y1, 0, x1, y1, 0, x1, y0, 0, -1, y0, 0, 1, y0, 0], 3));
  }

  update(dt: number, _t: number, pointer: { x: number; y: number } | null): void {
    if (pointer) {
      const v = 0.5 + 1.8 * (pointer.y + 1) * 0.5;
      if (Math.abs(v - this.V0) > 0.02) {
        this.V0 = v;
        this.setPotential();
        this.drawBarrier();
      }
    }
    const steps = this.clock.take(dt);
    for (let i = 0; i < steps; i++) waveStep(this.w, QuantumPreview.H);
    this.age += dt;
    if (this.age > 11) this.launch();
    const { n, re, im, L } = this.w;
    const pos = this.curve.geometry.getAttribute('position') as THREE.BufferAttribute;
    const ph = this.curve.geometry.getAttribute('phase') as THREE.BufferAttribute;
    const am = this.curve.geometry.getAttribute('amp') as THREE.BufferAttribute;
    const y0 = -0.75;
    for (let i = 0; i < n; i++) {
      const p = re[i]! * re[i]! + im[i]! * im[i]!;
      const X = (this.w.x[i]! * 2) / L;
      const Y = y0 + p * 3.2;
      const phase = (Math.atan2(im[i]!, re[i]!) / (2 * Math.PI) + 1) % 1;
      const a = Math.min(1, p * 4);
      pos.setXYZ(2 * i, X, y0, 0);
      pos.setXYZ(2 * i + 1, X, Y, 0);
      ph.setX(2 * i, phase);
      ph.setX(2 * i + 1, phase);
      am.setX(2 * i, a * 0.2);
      am.setX(2 * i + 1, a);
    }
    pos.needsUpdate = true;
    ph.needsUpdate = true;
    am.needsUpdate = true;
  }

  dispose(): void {
    this.res.disposeAll();
  }
}

// ---------------------------------------------------------------- Strings
class StringsPreview implements Preview {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  private res = new ResourceTracker();
  private loop: StringLoop = { m: 1, n: 1, psi: 1.1 };
  private line: THREE.LineLoop;
  private n = 480;
  private time = 0;
  private tilt = 0.5;

  constructor() {
    const g = this.res.track(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.n * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.n * 3), 3));
    this.line = new THREE.LineLoop(g, this.res.track(new THREE.LineBasicMaterial({ vertexColors: true })));
    this.scene.add(this.line);
    this.placeCamera();
  }

  private placeCamera(): void {
    this.camera.position.set(0, Math.sin(this.tilt) * 4.2, Math.cos(this.tilt) * 4.2);
    this.camera.lookAt(0, 0, 0);
  }

  update(dt: number, _t: number, pointer: { x: number; y: number } | null): void {
    if (pointer) {
      this.loop.psi = 0.15 + 2.8 * (pointer.x + 1) * 0.5;
      this.tilt = 0.2 + 1.0 * (pointer.y + 1) * 0.5;
      this.placeCamera();
    }
    this.time += dt * 0.9;
    const pos = this.line.geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = this.line.geometry.getAttribute('color') as THREE.BufferAttribute;
    const c = new THREE.Color();
    const X: [number, number, number] = [0, 0, 0];
    const V: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < this.n; i++) {
      const s = (i / this.n) * Math.PI * 2;
      stringPosition(this.loop, this.time, s, X);
      stringVelocity(this.loop, this.time, s, V);
      pos.setXYZ(i, X[0] * 1.6, X[1] * 1.6, X[2] * 1.6);
      const speed = norm(V);
      // Colour = local speed |∂X/∂t| (≤ c = 1; its square averages ½ over the loop). Start above the
      // map's dark end so the slow parts stay visible on black; near-c points (cusps) glow.
      sampleColormap('sequential', 0.3 + 0.7 * speed * speed, c);
      const boost = speed > 0.985 ? 2.5 : 1;
      col.setXYZ(i, c.r * boost, c.g * boost, c.b * boost);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
  }

  dispose(): void {
    this.res.disposeAll();
  }
}

let dotTex: THREE.DataTexture | null = null;
function dotTexture(): THREE.DataTexture {
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const dx = (i + 0.5) / n - 0.5;
      const dy = (j + 0.5) / n - 0.5;
      const r = Math.sqrt(dx * dx + dy * dy) * 2;
      const a = Math.max(0, 1 - r) ** 1.5;
      const k = (j * n + i) * 4;
      data[k] = data[k + 1] = data[k + 2] = 255;
      data[k + 3] = Math.round(a * 255);
    }
  dotTex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  dotTex.needsUpdate = true;
  return dotTex;
}

export function createPreview(id: ModeId): Preview {
  switch (id) {
    case 'vectors':
      return new VectorsPreview();
    case 'matrices':
      return new MatricesPreview();
    case 'tensors':
      return new TensorsPreview();
    case 'relativity':
      return new RelativityPreview();
    case 'quantum':
      return new QuantumPreview();
    case 'strings':
      return new StringsPreview();
  }
}

/** Badges for the previews (what each portal's mini simulation is). */
export const PREVIEW_BADGES: Record<ModeId, string> = {
  vectors: 'EXACT fields · NUMERICAL particles (Boris)',
  matrices: 'EXACT: x(t) = e^(A·t)·x₀',
  tensors: 'NUMERICAL: Euler equations, splitting',
  relativity: 'APPROXIMATION: weak-field point lens',
  quantum: 'NUMERICAL: split-step Fourier, periodic box',
  strings: 'EXACT: classical closed string',
};
