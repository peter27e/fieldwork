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
 * `**bold**` is supported for emphasis.
 */
export function renderRichText(el: HTMLElement, text: string): void {
  const paragraphs = text.trim().split(/\n\s*\n/);
  el.innerHTML = paragraphs
    .map((p) => {
      const parts = p.split(/(\$\$[\s\S]+?\$\$|\$[^$]+?\$)/g);
      const html = parts
        .map((part) => {
          if (part.startsWith('$$')) return texToHtml(part.slice(2, -2), true);
          if (part.startsWith('$') && part.endsWith('$') && part.length > 1) return texToHtml(part.slice(1, -1));
          return escapeHtml(part).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
        })
        .join('');
      return /^\s*\$\$[\s\S]*\$\$\s*$/.test(p) ? `<div class="tex-display">${html}</div>` : `<p>${html}</p>`;
    })
    .join('');
}
