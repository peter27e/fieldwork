import type { ModeId } from '../modes/mode';
import { mountDemo } from './demoKit';
import { clear, h } from './dom';
import type { LearnChapter, LearnPage, LearnPicture, QuizQuestion } from './learnTypes';
import { renderRichText } from './tex';

const DONE_KEY = 'fieldwork.learn.done';

/** What the user has achieved: `vectors/field:left` for a goal, `vectors/field:q0` for a question. */
class Progress {
  private done = new Set<string>();

  constructor() {
    try {
      const v: unknown = JSON.parse(localStorage.getItem(DONE_KEY) ?? '[]');
      if (Array.isArray(v)) for (const x of v) if (typeof x === 'string') this.done.add(x);
    } catch {
      // storage blocked or damaged: start with nothing done
    }
  }

  has(key: string): boolean {
    return this.done.has(key);
  }

  add(key: string): void {
    this.done.add(key);
    this.save();
  }

  remove(keys: string[]): void {
    for (const key of keys) this.done.delete(key);
    this.save();
  }

  private save(): void {
    try {
      localStorage.setItem(DONE_KEY, JSON.stringify([...this.done]));
    } catch {
      // storage blocked: the ticks last until the page is closed
    }
  }
}

/** The Learn reader on the home screen: a few short, illustrated pages per subject. */
export class Learn {
  readonly root: HTMLDialogElement;
  private nav = h('nav.lnav', { 'aria-label': 'Pages' });
  private page = h('article.lpage', { tabindex: '-1' });
  private where = h('span.lwhere');
  private prevBtn = h('button.lstep', { onclick: () => this.go(this.index - 1) }, '← Back');
  private nextBtn = h('button.lstep', { onclick: () => this.go(this.index + 1) }, 'Next →');
  private pages: { chapter: LearnChapter; page: LearnPage }[];
  /** Kept while closed, so the reader opens where it was left. */
  private index = 0;
  private progress = new Progress();
  /** What a page consists of, by page: its goals and questions. */
  private parts: string[][] = [];
  /** Takes the running demo down. */
  private stopDemo: (() => void) | null = null;

  constructor(
    parent: HTMLElement,
    private chapters: LearnChapter[],
    private onTry: (id: ModeId, preset: string) => void,
  ) {
    this.pages = chapters.flatMap((chapter) => chapter.pages.map((page) => ({ chapter, page })));
    this.parts = this.pages.map(({ chapter, page }) => {
      const at = `${chapter.id}/${page.id}`;
      return [...(page.demo?.().tasks ?? []).map((t) => `${at}:${t.id}`), ...(page.quiz ?? []).map((_, i) => `${at}:q${i}`)];
    });
    // a modal <dialog> keeps the focus inside, disables what is behind it and closes with Escape
    this.root = h(
      'dialog.learn.panel',
      { 'aria-label': 'Learn' },
      h('div.panel-head', {}, h('span.label', {}, 'Learn'), h('span', { style: 'flex:1' }), h('button.icon-btn', { title: 'Close (Esc)', html: '×', onclick: () => this.close() })),
      h('div.lmain', {}, this.nav, this.page),
      h('div.lfoot', {}, this.prevBtn, this.where, this.nextBtn),
    );
    // Escape closes the dialog without calling close()
    this.root.addEventListener('close', () => this.endDemo());
    // a click on the dimmed background lands on the dialog element itself
    this.root.addEventListener('pointerdown', (e) => {
      if (e.target !== this.root) return;
      const r = this.root.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) this.close();
    });
    parent.append(this.root);
  }

  get isOpen(): boolean {
    return this.root.open;
  }

  open(): void {
    if (this.root.open) return;
    this.root.showModal();
    this.go(this.index);
  }

  close(): void {
    this.root.close();
  }

  onKey(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowRight') this.go(this.index + 1);
    else if (e.key === 'ArrowLeft') this.go(this.index - 1);
    else if (e.key === 'l' || e.key === 'L') this.close();
  }

  private go(i: number): void {
    const at = this.pages[i];
    if (!at) return;
    this.index = i;
    const { chapter, page } = at;
    this.endDemo();
    this.root.dataset.mode = chapter.id; // the subject's accent colour
    this.buildNav();
    clear(this.page);
    const text = h('div.ltext');
    renderRichText(text, page.text);
    this.page.append(h('h2', {}, page.title));
    // a page of numbered parts explains its picture; elsewhere the picture illustrates the text
    if (page.picture?.markers) this.page.append(text, picture(page.picture));
    else this.page.append(...(page.picture ? [picture(page.picture)] : []), text);
    const key = `${chapter.id}/${page.id}`;
    if (page.demo) {
      const box = h('div.demo');
      this.page.append(h('section', { 'aria-label': 'Try it yourself' }, h('h3', {}, 'Try it yourself'), box));
      this.stopDemo = mountDemo(
        box,
        page.demo(),
        (task) => this.progress.has(`${key}:${task}`),
        (task) => this.achieve(`${key}:${task}`),
      );
    }
    if (page.quiz) this.page.append(this.quiz(page.quiz, key));
    const t = page.tryIt;
    if (t && chapter.id !== 'start') {
      const id = chapter.id;
      this.page.append(h('button.ltry', { onclick: () => this.onTry(id, t.preset) }, `${t.label} →`));
    }
    this.showWhere();
    this.prevBtn.disabled = i === 0;
    this.nextBtn.disabled = i === this.pages.length - 1;
    this.page.scrollTop = 0;
    this.page.focus({ preventScroll: true }); // so the arrow and page keys scroll the text
  }

  /** The questions of a page, with a button that clears its answers; the goals of the experiment stay. */
  private quiz(questions: QuizQuestion[], key: string): HTMLElement {
    const keys = questions.map((_, i) => `${key}:q${i}`);
    const list = h('div');
    const reset = h('button.small-btn', {
      onclick: () => {
        this.progress.remove(keys);
        build();
        this.buildNav();
        this.showWhere();
        this.page.focus({ preventScroll: true }); // the button that had the focus is gone
      },
    }, 'Reset answers');
    const build = (): void => {
      clear(list);
      // shown as soon as there is something to clear, a wrong answer included
      reset.hidden = !keys.some((k) => this.progress.has(k));
      questions.forEach((q, i) => list.append(question(q, this.progress.has(keys[i]!), () => (reset.hidden = false), () => this.achieve(keys[i]!))));
    };
    build();
    return h('section.quiz', { 'aria-label': 'Check yourself' }, h('div.qhead', {}, h('h3', {}, 'Check yourself'), reset), list);
  }

  private endDemo(): void {
    this.stopDemo?.();
    this.stopDemo = null;
  }

  private achieve(key: string): void {
    if (this.progress.has(key)) return;
    this.progress.add(key);
    this.buildNav();
    this.showWhere();
  }

  private showWhere(): void {
    const { chapter, page } = this.pages[this.index]!;
    const parts = this.parts[this.index]!;
    const done = parts.filter((p) => this.progress.has(p)).length;
    this.where.textContent = `${chapter.title} · page ${chapter.pages.indexOf(page) + 1} of ${chapter.pages.length}${parts.length ? ` · ${done} of ${parts.length} done` : ''}`;
  }

  private buildNav(): void {
    clear(this.nav);
    let i = 0;
    for (const c of this.chapters) {
      this.nav.append(h('div.label', {}, c.title));
      for (const p of c.pages) {
        const k = i++;
        const on = k === this.index;
        const parts = this.parts[k]!;
        const done = parts.length > 0 && parts.every((x) => this.progress.has(x));
        this.nav.append(h('button', { class: on ? 'on' : '', 'aria-current': on ? 'page' : null, onclick: () => this.go(k) }, p.title, done ? h('span.lok', { 'aria-label': 'done' }, '✓') : null));
      }
    }
  }
}

/** A question: every answer explains itself, and you may try again until it is right. */
function question(q: QuizQuestion, solved: boolean, onAnswer: () => void, onRight: () => void): HTMLElement {
  const why = h('p.qwhy', { 'aria-live': 'polite' });
  const buttons = q.options.map((o) =>
    h(
      'button.qopt',
      {
        class: solved && o.right ? 'right' : '',
        onclick: () => {
          for (const b of buttons) b.classList.remove('wrong');
          const b = buttons[q.options.indexOf(o)]!;
          b.classList.add(o.right ? 'right' : 'wrong');
          why.textContent = `${o.right ? 'Right.' : 'Not quite.'} ${o.why}`;
          why.className = `qwhy ${o.right ? 'right' : 'wrong'}`;
          onAnswer();
          if (o.right) onRight();
        },
      },
      o.text,
    ),
  );
  return h('div.question', { role: 'group', 'aria-label': q.question }, h('p.qq', {}, q.question), h('div.qopts', {}, ...buttons), why);
}

function picture(p: LearnPicture): HTMLElement {
  const frame = h('div.lframe', { class: p.markers ? '' : 'wide' }, h('img', { src: p.src, alt: p.alt, width: p.width, height: p.height }));
  const fig = h('figure', {}, frame);
  if (!p.markers) return fig;
  const list = h('ol.lmarks');
  p.markers.forEach((m, i) => {
    const dot = h('span.lmark', { style: `left:${m.x}%;top:${m.y}%`, 'aria-hidden': 'true' }, String(i + 1));
    const item = h('li', {}, h('span.lmark', { 'aria-hidden': 'true' }, String(i + 1)), h('div', {}, h('b', {}, m.title), h('p', {}, m.text)));
    for (const el of [dot, item]) {
      const light = (on: boolean) => () => {
        dot.classList.toggle('on', on);
        item.classList.toggle('on', on);
      };
      el.addEventListener('mouseenter', light(true));
      el.addEventListener('mouseleave', light(false));
    }
    frame.append(dot);
    list.append(item);
  });
  fig.append(list);
  return fig;
}
