import * as THREE from 'three/webgpu';
import { int, vec4 } from 'three/tsl';
import { Weave, Worldsheet } from '../modes/strings/worldsheet';
import { ComputeKernel, Vec4Buffer } from './gpgpu';
import { SHEET_ROWS, sheetFrames, sheetPoints, sheetRows, type SheetCheck } from './sheetCases';

/** The veil behind the strings: its points in a compute kernel, and a picture of which moments it shows. For `tests/gpu/veil.spec.ts`. */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

const MOST = 8192;

export async function sheetCheck(renderer: THREE.WebGPURenderer): Promise<SheetCheck> {
  const weave = new Weave();
  const input = new Vec4Buffer(MOST);
  const output = new Vec4Buffer(3 * MOST);
  const kernel = new ComputeKernel(MOST, (i: AnyNode) => {
    const which: AnyNode = input.node.element(i).toVar();
    const p = weave.point(int(which.x), int(which.y), int(which.z));
    output.node.element(i.mul(3)).assign(vec4(p.at, p.age));
    output.node.element(i.mul(3).add(1)).assign(vec4(p.u, p.v, p.facing, p.weight));
    output.node.element(i.mul(3).add(2)).assign(vec4(p.since, p.left, 0, 0));
  });
  const frames: SheetCheck['frames'] = [];
  for (const f of sheetFrames()) {
    weave.sync(f.swept, f.reach, f.up, f.lift, new THREE.Vector3(...f.eye));
    const { shown, deep } = weave;
    const points = sheetPoints(shown, deep);
    input.upload(new Float32Array(points.flatMap((p) => [...p, 0])));
    kernel.run(renderer, points.length);
    frames.push({ shown, deep, points: Array.from(await output.read(renderer, 0, 3 * points.length)) });
  }
  kernel.dispose();
  input.dispose();
  output.dispose();
  weave.dispose();
  const rows: SheetCheck['rows'] = [];
  for (const reach of SHEET_ROWS.reaches) rows.push(await rowCheck(renderer, reach));
  return { frames, rows };
}

async function rowCheck(renderer: THREE.WebGPURenderer, reach: number): Promise<number[][]> {
  const { width, height, half, ages } = SHEET_ROWS;
  const sheet = new Worldsheet();
  const camera = new THREE.OrthographicCamera(-half, half, reach / 2 + 1, -reach / 2 - 1, 0.1, 100);
  camera.position.set(50, 0, 0);
  camera.lookAt(0, 0, 0);
  sheet.sync(sheetRows(), reach, 1, reach / 2, camera.position);
  const scene = new THREE.Scene();
  scene.add(sheet.object);
  const target = new THREE.RenderTarget(width, height, { type: THREE.HalfFloatType });
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  const px = (await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height)) as Uint16Array;
  const wide = width / ages.length;
  const rows = Array.from({ length: height }, (_, y) =>
    ages.map((_age, s) => {
      let light = 0;
      for (let x = s * wide; x < (s + 1) * wide; x++) for (let c = 0; c < 3; c++) light += THREE.DataUtils.fromHalfFloat(px[4 * (y * width + x) + c]!);
      return light;
    }));
  target.dispose();
  sheet.dispose();
  return rows;
}
