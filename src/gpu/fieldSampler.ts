import type * as THREE from 'three';
import type { Vec3 } from '../physics/core/vec3';
import type { Constants, FieldSources } from '../physics/vectors/types';
import { FIELD_GLSL, createFieldUniforms, packFieldUniforms, type FieldUniforms } from './fieldsGLSL';
import { ComputePass, computeMaterial, createFloatDataTexture, createFloatTarget, readRows } from './gpgpu';

const SAMPLE_FRAGMENT = /* glsl */ `
precision highp float;
${FIELD_GLSL}
uniform highp sampler2D uPoints;
layout(location = 0) out vec4 outE; // xyz = E, w = φ
layout(location = 1) out vec4 outB;
void main() {
  vec3 p = texelFetch(uPoints, ivec2(gl_FragCoord.xy), 0).xyz;
  outE = vec4(fieldE(p), potential(p));
  outB = vec4(fieldB(p), 0.0);
}
`;

export interface FieldSamples {
  E: Vec3[];
  B: Vec3[];
  phi: number[];
}

/** Evaluates fieldE, fieldB and potential of FIELD_GLSL at a batch of points (float32). */
export class FieldSampler {
  private renderer: THREE.WebGLRenderer;
  private pass = new ComputePass();
  private fields: FieldUniforms = createFieldUniforms();
  private mat: THREE.ShaderMaterial;
  static readonly WIDTH = 64;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    this.mat = computeMaterial(SAMPLE_FRAGMENT, { ...this.fields, uPoints: { value: null } });
  }

  setFields(src: FieldSources, k: Constants): void {
    packFieldUniforms(src, k, this.fields);
  }

  async sample(points: Vec3[]): Promise<FieldSamples> {
    const w = FieldSampler.WIDTH;
    const h = Math.max(1, Math.ceil(points.length / w));
    const data = new Float32Array(w * h * 4);
    points.forEach((p, i) => data.set([p[0], p[1], p[2], 1], i * 4));
    const input = createFloatDataTexture(data, w, h);
    const target = createFloatTarget(w, h, 2);
    this.mat.uniforms.uPoints!.value = input;
    this.pass.run(this.renderer, this.mat, target);
    this.mat.uniforms.uPoints!.value = null;
    const e = await readRows(this.renderer, target, 0, 0, h);
    const b = await readRows(this.renderer, target, 1, 0, h);
    input.dispose();
    target.dispose();
    const out: FieldSamples = { E: [], B: [], phi: [] };
    for (let i = 0; i < points.length; i++) {
      out.E.push([e[i * 4]!, e[i * 4 + 1]!, e[i * 4 + 2]!]);
      out.phi.push(e[i * 4 + 3]!);
      out.B.push([b[i * 4]!, b[i * 4 + 1]!, b[i * 4 + 2]!]);
    }
    return out;
  }

  dispose(): void {
    this.pass.dispose();
    this.mat.dispose();
  }
}
