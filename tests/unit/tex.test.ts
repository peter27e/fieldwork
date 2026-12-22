import { describe, expect, it } from 'vitest';
import { renderRichText } from '../../src/ui/tex';
import { ATOM_INFO } from '../../src/modes/quantum/atomContent';
import { SPIN_INFO } from '../../src/modes/quantum/spinContent';
import { WAVE_INFO } from '../../src/modes/quantum/waveContent';
import * as matrices from '../../src/modes/matrices/content';
import * as vectors from '../../src/modes/vectors/content';
import type { InfoContent } from '../../src/modes/mode';

const html = (text: string): string => {
  const el = { innerHTML: '' };
  renderRichText(el as unknown as HTMLElement, text);
  return el.innerHTML;
};

describe('prose in the panels', () => {
  it('lines that begin with "- " are a list, with bold text and TeX inside', () => {
    expect(html('Try:\n\n- **one** thing\n- another < that')).toBe('<p>Try:</p><ul class="list"><li><strong>one</strong> thing</li><li>another &lt; that</li></ul>');
    expect(html('- the number $n$')).toMatch(/^<ul class="list"><li>the number <span class="katex">.*<\/li><\/ul>$/s);
  });

  it('a hyphen or minus inside a paragraph is left alone', () => {
    expect(html('well-known\nand 3 - 2 = 1')).toBe('<p>well-known\nand 3 - 2 = 1</p>');
  });

  it('no explanation shows a list as running text', () => {
    const isInfo = (x: unknown): x is InfoContent => !!x && typeof x === 'object' && 'levels' in x;
    const infos = [ATOM_INFO, SPIN_INFO, WAVE_INFO, ...[...Object.values(matrices), ...Object.values(vectors)].flatMap((x) => (isInfo(x) ? [x] : Object.values((x ?? {}) as object).filter(isInfo)))];
    expect(infos.length).toBeGreaterThan(4);
    let lists = 0;
    for (const i of infos) {
      for (const text of Object.values(i.levels)) {
        const out = html(text);
        expect(out, i.title).not.toMatch(/(<p>|\n)- /);
        if (out.includes('<ul')) lists++;
      }
    }
    expect(lists).toBeGreaterThan(4);
  });
});
