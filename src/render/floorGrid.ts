import * as THREE from 'three';

/**
 * The floor grid of a sim region: 1 cm and 5 cm lines and the two axes on the plane y = 0, fading out
 * towards the region's edge at half-size `L` (cm). A host places it inside the region's group; the
 * pattern is shaded from the plane's own coordinates, so it moves and scales with that group.
 */
export function makeFloorGrid(L: number): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uExtent: { value: L } },
    // the plane lies in x–y and is turned −90° about x, so its point (x, y) sits at local (x, 0, −y)
    vertexShader: 'varying vec2 vL; void main(){ vL = vec2(position.x, -position.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 vL; uniform float uExtent;
      float gridLine(vec2 p, float s) { vec2 g = abs(fract(p / s - 0.5) - 0.5) / fwidth(p / s); return 1.0 - min(min(g.x, g.y), 1.0); }
      void main() {
        vec2 p = vL;
        float minor = gridLine(p, 1.0) * 0.07;
        float major = gridLine(p, 5.0) * 0.16;
        float axis = (1.0 - min(abs(p.x) / fwidth(p.x), 1.0)) * 0.28 + (1.0 - min(abs(p.y) / fwidth(p.y), 1.0)) * 0.28;
        float fade = 1.0 - smoothstep(uExtent * 0.75, uExtent, max(abs(p.x), abs(p.y)));
        float a = max(max(minor, major), axis) * fade;
        gl_FragColor = vec4(vec3(0.55, 0.68, 0.82) * a, a);
      }`,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2 * L, 2 * L), mat);
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = -1;
  return m;
}
