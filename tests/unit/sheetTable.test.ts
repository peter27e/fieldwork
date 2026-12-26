import { describe, expect, it } from 'vitest';
import { addScaled, distance, norm, sub, type Vec3 } from '../../src/physics/core/vec3';
import { driftOf, lengthOf, periodOf, position, type Strand } from '../../src/physics/strings/strand';
import { MOTION_PRESETS, MOTION_PRESET_ORDER, strandOf } from '../../src/modes/strings/sim/motionModel';
import { nodesOf, outlineOf, SHEET, woven, wovenSwing } from '../../src/modes/strings/sheetTable';
import { VIBRATION_PRESET_ORDER } from '../../src/modes/strings/sim/vibrationModel';
import { VIBRATION_REGION, VibrationSim } from '../../src/modes/strings/sim/vibrationSim';
import { mulberry32 } from '../physics/helpers';

const strands: [string, Strand][] = MOTION_PRESET_ORDER.map((id) => [id, strandOf(MOTION_PRESETS[id]!)]);

describe('table of the surface a string sweeps', () => {
  it('has a node on every corner of a wave, and nearly even steps', () => {
    for (const [name, s] of strands) {
      for (const w of [s.left, s.right]) {
        const u = nodesOf(w);
        expect(u).toHaveLength(SHEET);
        const h = w.period / SHEET;
        // a node moves by at most half a step, so a step is between nothing and two
        u.forEach((x, i) => expect(Math.abs(x - i * h), name).toBeLessThanOrEqual(h / 2 + 1e-12));
        for (const c of w.corners()) expect(Math.min(...u.map((x) => Math.min(Math.abs(x - c), Math.abs(x + w.period - c)))), name).toBeLessThan(1e-12);
      }
    }
  });

  it('gives points of the string itself, also many periods away', () => {
    const rand = mulberry32(801);
    for (const [name, s] of strands) {
      const w = woven(s);
      expect([w.period, w.mean, w.at, w.open, w.key]).toEqual([s.left.period, driftOf(s), s.at, s.open, s]);
      const data = w.table();
      expect(data).toHaveLength(16 * SHEET);
      const P = s.left.period;
      /** As the shader does it: whole periods aside, the rest from the table. */
      const read = (part: number, i: number): { at: Vec3; u: number } => {
        const k = Math.floor(i / SHEET);
        const j = 4 * (part * SHEET + i - k * SHEET);
        return { at: addScaled([data[j]!, data[j + 1]!, data[j + 2]!], driftOf(s), k * P), u: data[j + 3]! + k * P };
      };
      for (let i = 0; i < 200; i++) {
        const [m, n] = [0, 0].map(() => Math.floor(rand() * 8 * SHEET) - 4 * SHEET) as [number, number];
        const [a, b] = [read(0, m), read(2, n)];
        const at = addScaled(addScaled(s.at, a.at, 0.5), b.at, -0.5);
        // float32: 6e-8 of numbers up to one period in the table
        expect(distance(at, position(s, (a.u - b.u) / 2, (a.u + b.u) / 2)), `${name} ${m} ${n}`).toBeLessThan(4e-7 * P);
      }
      // directions have length 1
      for (const part of [1, 3]) for (let i = 0; i < SHEET; i += 7) expect(Math.abs(norm([0, 1, 2].map((k) => data[4 * (part * SHEET + i) + k]!) as Vec3) - 1)).toBeLessThan(1e-6);
    }
  });

  it('gives points of a vibrating string: x, the hidden direction upwards, −y, in units of its size', () => {
    const sim = new VibrationSim(VIBRATION_REGION);
    for (const id of VIBRATION_PRESET_ORDER) {
      sim.loadPreset(id);
      const { vibrations, open } = sim.setup;
      const w = wovenSwing(sim.setup, vibrations, open, 1.7);
      expect([w.key, w.open, w.period, w.mean, w.at]).toEqual([sim.setup, open, 2 * Math.PI, [0, 0, 0], [0, 0, 0]]);
      const data = w.table();
      const read = (part: number, i: number): Vec3 => [0, 1, 2].map((k) => data[4 * (part * SHEET + i) + k]!) as Vec3;
      for (let step = 0; step < 3; step++) {
        for (let m = 0; m < SHEET; m += 11) {
          for (let n = 0; n < SHEET; n += 13) {
            const [u, v] = [data[4 * m + 3]!, data[4 * (2 * SHEET + n) + 3]!];
            // the clock of the sim shows the angle t = (u − v)/2 after so many steps
            const [x, y, h] = sim.place((u + v) / 2, ((u - v) / 2 / (2 * Math.PI)) * 1024);
            expect(distance(addScaled(addScaled([0, 0, 0], read(0, m), 0.5), read(2, n), -0.5), [x / 1.7, h / 1.7, -y / 1.7]), `${id} ${m} ${n}`).toBeLessThan(2e-6);
          }
        }
      }
      // the second and the fourth list are the slopes of the first and the third
      const step = (2 * Math.PI) / SHEET;
      for (const part of [0, 2]) {
        for (let i = 1; i < SHEET - 1; i += 5) {
          const slope = sub(read(part, i + 1), read(part, i - 1)).map((q) => q / (2 * step)) as Vec3;
          // third derivative at most n³·size with n ≤ 4, times step²/6; float32 over 2·step
          expect(distance(slope, read(part + 1, i)), `${id} slope`).toBeLessThan((4 ** 3 * 4 * step ** 2) / 6 + 4e-5);
        }
      }
    }
  });
});

describe('outline of a string', () => {
  it('runs once along it, with every corner of the string on it', () => {
    for (const [name, s] of strands) {
      for (const t of [0, 1e-12, -1e-12, 0.4, 3.7, -2.1]) {
        const at = outlineOf(s, t, 200);
        const L = lengthOf(s);
        expect([at[0], at.at(-1)], name).toEqual([0, L]);
        at.forEach((x, i) => expect(i === 0 || x > at[i - 1]!, `${name}: in order`).toBe(true));
        expect(Math.max(...at.map((x, i) => (i ? x - at[i - 1]! : 0)))).toBeLessThanOrEqual(L / 200 + 1e-12);
        // in the middle between two of its points the string of straight pieces is as straight as the line
        if (name !== 'square') continue;
        for (let i = 1; i < at.length; i++) {
          const [a, m, b] = [at[i - 1]!, (at[i - 1]! + at[i]!) / 2, at[i]!].map((x) => position(s, t, x)) as [Vec3, Vec3, Vec3];
          expect(norm(sub(m, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]))).toBeLessThan(1e-12 * periodOf(s));
        }
      }
    }
  });
});
