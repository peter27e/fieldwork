import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';

// PROMPT.md: `physics/` is pure TypeScript with no rendering imports. We enforce the
// stronger rule that physics files import only other files inside src/physics/.
const ROOT = resolve(__dirname, '../../src/physics');

function listTs(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listTs(full));
    else if (name.endsWith('.ts')) out.push(full);
  }
  return out;
}

const importRe = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|import\s*['"]([^'"]+)['"]/g;

// VISION.md: a simulation runs and answers queries with no view, DOM, camera or app state, so a game
// can reuse it. Each mode keeps that part in `src/modes/<mode>/sim/`, which may import only
// src/physics/ and its own sim/ folder (no packages: no three, no DOM helpers).
const MODES = resolve(__dirname, '../../src/modes');

function simOffenders(): string[] {
  const offenders: string[] = [];
  for (const mode of readdirSync(MODES)) {
    const simDir = join(MODES, mode, 'sim');
    if (!statSync(join(MODES, mode)).isDirectory() || !existsSync(simDir)) continue;
    for (const file of listTs(simDir)) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(importRe)) {
        const spec = m[1] ?? m[2] ?? m[3] ?? '';
        const where = relative(MODES, file);
        if (!spec.startsWith('.')) {
          offenders.push(`${where} imports package '${spec}'`);
          continue;
        }
        const target = resolve(dirname(file), spec);
        if (!target.startsWith(ROOT + '/') && !target.startsWith(simDir + '/')) offenders.push(`${where} imports '${spec}'`);
      }
    }
  }
  return offenders;
}

describe('layering', () => {
  it('src/modes/*/sim imports only src/physics and its own sim folder', () => {
    expect(simOffenders()).toEqual([]);
  });

  it('src/physics imports nothing from outside src/physics', () => {
    const offenders: string[] = [];
    for (const file of listTs(ROOT)) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(importRe)) {
        const spec = m[1] ?? m[2] ?? m[3] ?? '';
        if (!spec.startsWith('.')) {
          offenders.push(`${relative(ROOT, file)} imports package '${spec}'`);
          continue;
        }
        const target = resolve(dirname(file), spec);
        if (!target.startsWith(ROOT)) offenders.push(`${relative(ROOT, file)} imports '${spec}'`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
