import * as THREE from 'three/webgpu';
import { abs, float, fract, fwidth, max, min, positionLocal, smoothstep, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

/** 1 on a line of the square grid with spacing s through the origin, fading over one pixel (fwidth). */
function gridLine(p: AnyNode, s: number): AnyNode {
  const q = p.div(s);
  const g: AnyNode = abs(fract(q.sub(0.5)).sub(0.5)).div(fwidth(q));
  return float(1).sub(min(min(g.x, g.y), 1));
}

/**
 * The floor grid of a sim region: 1 cm and 5 cm lines and the two axes on the plane y = 0, fading out
 * towards the region's edge at half-size `L` (cm). A host places it inside the region's group; the
 * pattern is shaded from the plane's own coordinates, so it moves and scales with that group.
 */
export function makeFloorGrid(L: number): THREE.Mesh {
  const mat = new THREE.NodeMaterial();
  mat.transparent = true;
  mat.depthWrite = false;
  mat.side = THREE.DoubleSide;
  mat.forceSinglePass = true;
  mat.fog = false;
  mat.lights = false;
  const extent = uniform(L);
  // the plane lies in x–y and is turned −90° about x, so its point (x, y) sits at local (x, 0, −y)
  const p: AnyNode = varying(vec2(positionLocal.x, positionLocal.y.negate()));
  const minor = gridLine(p, 1).mul(0.07);
  const major = gridLine(p, 5).mul(0.16);
  const axis = float(1)
    .sub(min(abs(p.x).div(fwidth(p.x)), 1))
    .mul(0.28)
    .add(float(1).sub(min(abs(p.y).div(fwidth(p.y)), 1)).mul(0.28));
  const fade = float(1).sub(smoothstep(extent.mul(0.75), extent, max(abs(p.x), abs(p.y))));
  const a = max(max(minor, major), axis).mul(fade);
  // straight colour and alpha as the shader writes them, blended with the usual (non-premultiplied) alpha
  mat.fragmentNode = vec4(vec3(0.55, 0.68, 0.82).mul(a), a);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2 * L, 2 * L), mat);
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = -1;
  return m;
}
