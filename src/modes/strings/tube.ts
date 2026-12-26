/** A tube of glass: a direction of space that is rolled up, along one that is not. One unit in radius and in height, its axis is y. */
import {
  Fn, abs, cameraWorldMatrix, dFdx, dFdy, dot, float, fract, frontFacing, fwidth, length, max, mix, normalView, normalize, positionView, pow, reflect, select, smoothstep, uv, vec3, vec4,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import { starSky } from '../../render/starlight';

// TSL's node types do not follow arithmetic
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

/** Lines along the tube. */
const LINES = 12;

export class GlassTube {
  readonly object: THREE.Mesh<THREE.CylinderGeometry, THREE.NodeMaterial>;

  /** `table`: colours of the stars it mirrors. `circles`: so many rings are drawn on it, evenly from its lower to its upper end, faded out there. */
  constructor(table: THREE.Texture, circles: number) {
    const mat = new THREE.NodeMaterial();
    mat.transparent = true;
    mat.depthWrite = false;
    mat.fog = mat.lights = false;
    mat.side = THREE.DoubleSide;
    mat.forceSinglePass = true;
    mat.blending = THREE.AdditiveBlending;
    mat.fragmentNode = Fn(() => {
      const n: AnyNode = normalize(normalView as AnyNode).toVar();
      const to: AnyNode = normalize(positionView as AnyNode).toVar();
      const front: AnyNode = select(frontFacing, float(1), float(0)).toVar();
      const edge = abs(dot(n, to)).oneMinus().toVar();
      const rim = pow(edge, 3).toVar();
      // a pixel wide, and gone where they would be closer than a few pixels
      const line = (x: AnyNode): AnyNode => {
        const px = (fwidth(x) as AnyNode).max(1e-5).toVar();
        return smoothstep(1.3, 0.3, abs(fract(x.add(0.5)).sub(0.5)).div(px)).mul(smoothstep(0.3, 0.08, px));
      };
      const at: AnyNode = uv();
      const net = max(line(at.x.mul(LINES)), line(at.y.mul(circles))).mul(mix(0.05, 0.13, front));
      const mirrored = normalize((cameraWorldMatrix as AnyNode).mul(vec4(reflect(to, n) as AnyNode, 0)).xyz).toVar();
      const foot = max(length(dFdx(mirrored)).max(length(dFdy(mirrored))).mul(0.5), 1e-4);
      const sky = starSky(table, mirrored, float(1), foot).mul(pow(edge, 4).mul(0.9).add(0.06)).mul(front).mul(1.4);
      const body = vec3(0.3, 0.42, 1).mul(rim.mul(mix(0.3, 0.75, front)).add(0.014));
      const ends = smoothstep(0, 0.09, at.y).mul(smoothstep(1, 0.91, at.y));
      return vec4(body.add(vec3(0.5, 0.62, 1).mul(net)).add(sky).mul(ends), 1);
    })() as AnyNode;
    this.object = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 96, 1, true), mat);
    this.object.frustumCulled = false;
    this.object.raycast = () => {};
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}
