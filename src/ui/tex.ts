import katex from 'katex';

const OPTIONS = {
  throwOnError: false,
  strict: false,
  // \htmlData marks hoverable terms and draggable numbers in formulas.
  trust: (ctx: { command: string }) => ctx.command === '\\htmlData' || ctx.command === '\\htmlClass',
  output: 'html' as const,
};

export function renderTex(el: HTMLElement, tex: string, display = false): void {
  katex.render(tex, el, { ...OPTIONS, displayMode: display });
}

export function texToHtml(tex: string, display = false): string {
  return katex.renderToString(tex, { ...OPTIONS, displayMode: display });
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Render prose with inline `$…$` and display `$$…$$` TeX. Blank lines split paragraphs;
 * `**bold**` is supported for emphasis. A block whose lines begin with `- ` is a list.
 */
export function renderRichText(el: HTMLElement, text: string): void {
  const paragraphs = text.trim().split(/\n\s*\n/);
  const inline = (p: string): string =>
    p
      .split(/(\$\$[\s\S]+?\$\$|\$[^$]+?\$)/g)
      .map((part) => {
        if (part.startsWith('$$')) return texToHtml(part.slice(2, -2), true);
        if (part.startsWith('$') && part.endsWith('$') && part.length > 1) return texToHtml(part.slice(1, -1));
        return escapeHtml(part).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
      })
      .join('');
  el.innerHTML = paragraphs
    .map((p) => {
      if (p.startsWith('- ')) return `<ul class="list">${p.slice(2).split(/\n- /).map((i) => `<li>${inline(i)}</li>`).join('')}</ul>`;
      const html = inline(p);
      return /^\s*\$\$[\s\S]*\$\$\s*$/.test(p) ? `<div class="tex-display">${html}</div>` : `<p>${html}</p>`;
    })
    .join('');
}
