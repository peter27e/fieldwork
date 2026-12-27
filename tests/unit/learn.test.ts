import { describe, expect, it } from 'vitest';
import katex from 'katex';
import { MODES } from '../../src/modes/registry';
import { START_CHAPTER } from '../../src/modes/home/learn';
import { PRESET_ORDER as VECTORS_PRESETS } from '../../src/modes/vectors/sim/presets';
import { PRESET_ORDER as MATRICES_PRESETS } from '../../src/modes/matrices/sim/model';
import { ATOM_PRESET_ORDER } from '../../src/modes/quantum/sim/atomModel';
import { SPIN_PRESET_ORDER } from '../../src/modes/quantum/sim/spinModel';
import { COURSE_ORDER } from '../../src/modes/relativity/sim/flightModel';
import { HOLE_ORDER } from '../../src/modes/relativity/sim/holeModel';
import { MASSES_ORDER } from '../../src/modes/relativity/sim/massesModel';
import { BODY_PRESET_ORDER } from '../../src/modes/tensors/sim/bodyModel';
import { STRESS_PRESET_ORDER } from '../../src/modes/tensors/sim/stressModel';
import { SURFACE_PRESET_ORDER } from '../../src/modes/tensors/sim/surfaceModel';
import { WAVE_PRESET_ORDER } from '../../src/modes/quantum/sim/waveModel';
import { CIRCLE_PRESET_ORDER } from '../../src/modes/strings/sim/circleModel';
import { MOTION_PRESET_ORDER } from '../../src/modes/strings/sim/motionModel';
import { SHAPE_PRESET_ORDER } from '../../src/modes/strings/sim/shapeModel';
import { VIBRATION_PRESET_ORDER } from '../../src/modes/strings/sim/vibrationModel';

const QUANTUM_PRESETS = [...WAVE_PRESET_ORDER, ...ATOM_PRESET_ORDER, ...SPIN_PRESET_ORDER];
const PRESETS: Record<string, string[]> = { vectors: VECTORS_PRESETS, matrices: MATRICES_PRESETS, quantum: QUANTUM_PRESETS, relativity: [...COURSE_ORDER, ...HOLE_ORDER, ...MASSES_ORDER], tensors: [...STRESS_PRESET_ORDER, ...BODY_PRESET_ORDER, ...SURFACE_PRESET_ORDER], strings: [...MOTION_PRESET_ORDER, ...VIBRATION_PRESET_ORDER, ...CIRCLE_PRESET_ORDER, ...SHAPE_PRESET_ORDER] };
const chapters = [START_CHAPTER, ...MODES.flatMap((m) => m.learn ?? [])];

describe('Learn pages', () => {
  it('every built mode has a chapter of its own, unbuilt modes have none', () => {
    for (const m of MODES) expect(m.learn?.id, m.id).toBe(m.built ? m.id : undefined);
  });

  it.each(chapters.map((c) => [c.title, c] as const))('%s: distinct pages, presets that exist, dots inside their picture', (_, c) => {
    expect(new Set(c.pages.map((p) => p.id)).size).toBe(c.pages.length);
    for (const p of c.pages) {
      if (p.tryIt) expect(PRESETS[c.id], `${c.id}/${p.id}`).toContain(p.tryIt.preset);
      for (const m of p.picture?.markers ?? []) {
        for (const v of [m.x, m.y]) {
          expect(v, m.title).toBeGreaterThan(0);
          expect(v, m.title).toBeLessThan(100);
        }
      }
    }
  });

  it('all formulas are valid TeX, and no dollar sign is left over', () => {
    for (const p of chapters.flatMap((c) => c.pages)) {
      const parts = p.text.split(/(\$\$[\s\S]+?\$\$|\$[^$]+?\$)/g);
      for (const s of parts) {
        if (s.startsWith('$')) expect(() => katex.renderToString(s.replace(/^\$+|\$+$/g, ''), { throwOnError: true, strict: false }), s).not.toThrow();
        else expect(s, p.id).not.toContain('$');
      }
    }
  });
});
