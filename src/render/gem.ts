import * as THREE from 'three/webgpu';
import {
  Break, Fn, If, Loop, abs, attribute, cameraProjectionMatrix, dot, float, int, max, min, mix, modelViewMatrix, normalize, positionGeometry, reflect, refract, select, smoothstep, sqrt, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { convexFaces } from '../physics/core/convex';
import { BEYOND, LEAVE_STEPS, brilliantPlanes, sectorPlanes } from './stone';

// TSL's node types do not follow arithmetic
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

/** Refractive index of diamond for red, green and blue light: that they differ makes its colours. */
const INDEX = [2.408, 2.427, 2.452] as const;
/** So often the light is followed from facet to facet, at the most. */
const TURNS = 5;
const SECTOR = sectorPlanes();
const pick3 = (v: AnyNode, c: number): AnyNode => [v.x, v.y, v.z][c];

/** Lamps around the stone: direction, half its width in degrees, brightness, colour. */
const LAMPS: [number, number, number, number, number, string][] = [
  [-0.55, 0.75, 0.6, 9, 3, '#ffffff'],
  [0.8, 0.55, 0.35, 6, 4, '#cfe0ff'],
  [0.15, 0.95, -0.5, 8, 3, '#ffffff'],
  [-0.9, 0.1, -0.45, 7, 3, '#a9b8ff'],
  [0.5, -0.15, 0.95, 5, 2.5, '#ffe9d2'],
  [0.7, -0.6, -0.5, 9, 2.2, '#b18cff'],
  [-0.35, -0.85, 0.3, 10, 2, '#6fa8ff'],
];

/**
 * A cut diamond, 1 wide, y up. The light that reaches the eye is followed backwards through the stone, straight from facet to facet, and at each one partly out into the surroundings (a few lamps before a dark sky), in three colours:
 * total reflection, refraction and dispersion follow the real laws; the lamps are made up.
 */
export class Gem {
  readonly object: THREE.Mesh;
  readonly light = uniform(1);
  private readonly turns = uniform(TURNS, 'int');
  private readonly eye = uniform(new THREE.Vector3());
  /** Directions of the lamps, and upwards, in the frame of the stone. */
  private readonly lamps = LAMPS.map(() => uniform(new THREE.Vector3()));
  private readonly up = uniform(new THREE.Vector3());
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material = new THREE.NodeMaterial();

  constructor() {
    const planes = brilliantPlanes();
    const pos: number[] = [];
    const nor: number[] = [];
    for (const { plane, corners } of convexFaces(planes)) {
      for (let i = 2; i < corners.length; i++) {
        pos.push(...corners[0]!, ...corners[i - 1]!, ...corners[i]!);
        for (let k = 0; k < 3; k++) nor.push(...planes[plane]!.n);
      }
    }
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    this.build();
    this.object = new THREE.Mesh(this.geometry, this.material);
    this.object.raycast = () => {};
  }

  private build(): void {
    const mat = this.material;
    mat.fog = mat.lights = false;
    mat.vertexNode = (cameraProjectionMatrix as AnyNode).mul((modelViewMatrix as AnyNode).mul(vec4(positionGeometry, 1)));
    const place: AnyNode = varying(positionGeometry);
    const normal: AnyNode = varying(attribute('normal', 'vec3'));
    const n3 = vec3(...INDEX);
    const each = [0, 1, 2] as const;
    const tint = LAMPS.map(([, , , , light, hex]) => {
      const c = new THREE.Color(hex);
      return [c.r * light, c.g * light, c.b * light] as const;
    });

    /** Light of the surroundings from three directions, red from the first one, green from the second, blue from the third. */
    const around = (d: AnyNode[]): AnyNode => {
      const part = (c: 0 | 1 | 2): AnyNode => {
        // a wide pale light above, dark all around: neighbouring facets show one or the other
        let sum: AnyNode = mix([0.004, 0.006, 0.02][c]!, [0.5, 0.6, 1][c]!, smoothstep(0.55, 0.98, dot(d[c], this.up)));
        LAMPS.forEach(([, , , size], i) => {
          const a = (size * Math.PI) / 180;
          sum = sum.add(smoothstep(Math.cos(a), Math.cos(0.6 * a), dot(d[c], this.lamps[i]!)).mul(tint[i]![c]));
        });
        return sum;
      };
      return vec3(part(0), part(1), part(2));
    };
    /** Share of the light that a surface throws back; `cos` on the side of the index n, `out` on the other. */
    const thrown = (cos: AnyNode, out: AnyNode): AnyNode => {
      const s = n3.mul(cos).sub(out).div(n3.mul(cos).add(out));
      const p = n3.mul(out).sub(cos).div(n3.mul(out).add(cos));
      return s.mul(s).add(p.mul(p)).mul(0.5);
    };

    mat.fragmentNode = Fn(() => {
      const n: AnyNode = normalize(normal).toVar();
      const from: AnyNode = normalize(place.sub(this.eye)).toVar();
      const cos: AnyNode = max(dot(from, n).negate(), 1e-3).toVar();
      const inside: AnyNode = sqrt(cos.mul(cos).oneMinus().div(n3.mul(n3)).oneMinus());
      const share: AnyNode = thrown(inside, cos).toVar();
      const mirror: AnyNode = reflect(from, n).toVar();
      const color: AnyNode = around([mirror, mirror, mirror]).mul(share).toVar();
      const left: AnyNode = share.oneMinus().toVar();
      // the three colours part by less than a degree inside: they take the way of the green one, each in its own direction
      const d: AnyNode[] = INDEX.map((index) => (refract(from, n, float(1 / index)) as AnyNode).toVar());
      const p: AnyNode = place.toVar();
      Loop({ start: int(0), end: this.turns, type: 'int', condition: '<' }, () => {
        // see `leaveStone`
        const way: AnyNode = float(BEYOND).toVar();
        const facet: AnyNode = vec3(0, 1, 0).toVar();
        Loop(LEAVE_STEPS, () => {
          const at: AnyNode = p.xz.add(d[1].xz.mul(way)).toVar();
          const size: AnyNode = abs(at).toVar();
          const [ax, bx]: AnyNode[] = [vec2(select(at.x.lessThan(0), -1, 1), 0), vec2(0, select(at.y.lessThan(0), -1, 1))].map((v) => v.toVar());
          const swap: AnyNode = size.y.greaterThan(size.x).toVar();
          const [a, b]: AnyNode[] = [select(swap, bx, ax), select(swap, ax, bx)].map((v) => (v as AnyNode).toVar());
          const beyond: AnyNode = min(size.x, size.y).greaterThan(max(size.x, size.y).mul(Math.tan(Math.PI / 8))).toVar();
          const [u, v]: AnyNode[] = [select(beyond, a.add(b).mul(Math.SQRT1_2), a), select(beyond, a.sub(b).mul(Math.SQRT1_2), b)].map((x) => (x as AnyNode).toVar());
          const local = (x: AnyNode): AnyNode => vec3(dot(x.xz, u), x.y, dot(x.xz, v)).toVar();
          const [q, e] = [local(p), local(d[1])];
          const x: AnyNode = q.add(e.mul(way)).toVar();
          const most: AnyNode = float(-1e3).toVar();
          const plane: AnyNode = vec4(0, 1, 0, 0).toVar();
          for (const s of SECTOR) {
            const out: AnyNode = dot(vec3(...s.n), x).sub(s.w).toVar();
            plane.assign(select(out.greaterThan(most), vec4(...s.n, s.w), plane));
            most.assign(max(most, out));
          }
          way.assign(plane.w.sub(dot(plane.xyz, q)).div(dot(plane.xyz, e)));
          facet.assign(vec3(u.x.mul(plane.x).add(v.x.mul(plane.z)), plane.y, u.y.mul(plane.x).add(v.y.mul(plane.z))));
        });
        p.addAssign(d[1].mul(way));
        const cosIn: AnyNode = max(vec3(dot(facet, d[0]), dot(facet, d[1]), dot(facet, d[2])), 0).toVar();
        const rest: AnyNode = cosIn.mul(cosIn).oneMinus().mul(n3.mul(n3)).oneMinus().toVar();
        // some of the light gets out here
        If(max(rest.x, max(rest.y, rest.z)).greaterThan(0), () => {
          const out: AnyNode = sqrt(max(rest, 0)).toVar();
          const back: AnyNode = select(rest.greaterThan(0), thrown(cosIn, out), vec3(1)).toVar();
          const bend: AnyNode = out.sub(n3.mul(cosIn)).toVar();
          color.addAssign(around(each.map((c) => d[c].mul(INDEX[c]).add(facet.mul(pick3(bend, c))))).mul(left).mul(back.oneMinus()));
          left.mulAssign(back);
        });
        If(max(left.x, max(left.y, left.z)).lessThan(0.02), () => {
          Break();
        });
        for (const c of each) d[c].subAssign(facet.mul(pick3(cosIn, c).mul(2)));
      });
      return vec4(color.mul(this.light), 1);
    })() as AnyNode;
  }

  /** Call once its place is set, before drawing. `depth` 0 … 1: how much of the way of the light is followed; less does where the stone fills the picture and moves fast. */
  sync(camera: THREE.Camera, depth = 1): void {
    this.turns.value = Math.max(1, Math.round(TURNS * depth));
    this.object.updateWorldMatrix(true, false);
    this.object.worldToLocal(this.eye.value.setFromMatrixPosition(camera.matrixWorld));
    const back = this.object.getWorldQuaternion(new THREE.Quaternion()).invert();
    this.up.value.set(0, 1, 0).applyQuaternion(back);
    LAMPS.forEach(([x, y, z], i) => this.lamps[i]!.value.set(x, y, z).normalize().applyQuaternion(back));
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
