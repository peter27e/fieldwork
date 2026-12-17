import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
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

describe('layering', () => {
  it('src/physics imports nothing from outside src/physics', () => {
    const offenders: string[] = [];
    const importRe = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
    for (const file of listTs(ROOT)) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(importRe)) {
        const spec = m[1] ?? m[2] ?? '';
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
