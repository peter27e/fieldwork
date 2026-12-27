import type { GuideAction, Mode, ParamSpec, ParamGroup, Diagnostic, LegendSpec, ToolSpec } from '../modes/mode';
import type { SimClock } from '../app/clock';
import { SPEEDS } from '../app/clock';
import { QUALITY_PRESETS, type QualityPreset } from '../app/quality';
import { buildColormap } from '../render/colormaps';
import { h, clear } from './dom';
import { fmt, superscript } from '../physics/core/format';
import { ICONS } from './icons';
import { createSlider, type SliderHandle } from './slider';
import { createCounters } from './counters';
import { createMatrixInput } from './matrixInput';
import { renderRichText, renderTex } from './tex';
import { effect } from './signals';
import { GuideProgress, guides, splitKeys } from './guide';

export interface ModeUIHost {
  goHome(): void;
  commit(label: string): void;
  /** Put another scene in the place of the open one; Undo brings the old one back exactly as it was. */
  replace(label: string, change: (mode: Mode) => void): void;
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  share(): void;
  save(): void;
  load(): void;
  switchScene(id: string): void;
  quality(): QualityPreset;
  setQuality(p: QualityPreset): void;
  /** Smoothed frame rate and the current render-resolution scale, for the read-out. */
  perf(): { fps: number; renderScale: number };
  resetSim(): void;
  clock: SimClock;
  setUiBusy(b: boolean): void;
}

type Tab = 'controls' | 'whatif' | 'presets' | 'challenges';

const iconBtn = (icon: string, title: string, onclick: () => void): HTMLButtonElement =>
  h('button.icon-btn', { title, html: icon, onclick: () => onclick() });

const formatSpeed = (s: number): string => (s >= 1 ? `×${s}` : `×1/${Math.round(1 / s)}`);

/** All shared panels for an active mode. Rebuilt on attach; refreshed by tick(). */
/** Size of the formulas (`.ftex` in styles.css). */
const FORMULA_PX = 15;

export class ModeUI {
  readonly root: HTMLElement;
  private mode: Mode | null = null;
  private disposers: (() => void)[] = [];
  private sliders: SliderHandle[] = [];
  private refreshers: (() => void)[] = [];
  private legendKey = '';
  private tab: Tab = 'controls';
  private builtTab: Tab | null = null;
  private showInfo = false;
  private showGuide = false;
  /** The mode for which the guide was opened or left closed. Undo and redo re-attach the mode, and so does another scene of it. */
  private guideFor: Mode['id'] | null = null;
  /** Progress in the guide of each scene, while its mode is open. */
  private readonly guides = new Map<string, GuideProgress>();
  private guideSteps = new GuideProgress([]);
  /** The step whose text is open. */
  private guideOpen: string | null = null;
  private showFormula = true;
  private readonly formulaHint = h('span.label');
  private probeOn = true;
  private depth: 'intuition' | 'equation' | 'derivation' = 'intuition';
  private lastSlow = 0;
  private lastFps = 0;
  private fpsEl = h('span.fps');
  private lastTex = new Map<string, string>();
  private pointer: { x: number; y: number; over: boolean } = { x: 0, y: 0, over: false };
  private dragItem: string | null = null;

  // regions
  private top = h('div.topbar.ui-region');
  private rail = h('div.rail.panel.ui-region');
  private right = h('div.side-column.ui-region');
  private tabsPanel = h('div.panel.tabs-panel');
  private tabsBar = h('div.tabs');
  private tabBody = h('div.tab-body');
  private diag = h('div.panel.diag');
  private diagBody = h('div.diag-body');
  private legend = h('div.panel.legend');
  private legendBody = h('div.legend-body');
  private timebar = h('div.timebar.panel.ui-region');
  private note = h('div.mode-note');
  private formula = h('div.formula.panel.ui-region');
  private formulaBody = h('div.fbody');
  private termNote = h('div.term-note');
  // hidden from the start: what stands in the scene makes room for them (`.spacetime` in styles.css), also while flying in
  private info = h('div.info.panel.ui-region', { style: 'display: none' });
  private guide = h('div.guide.panel.ui-region', { style: 'display: none' });
  private probeEl = h('div.probe.panel');
  private ghost: HTMLElement | null = null;

  // dynamic bits
  private badgeEl = h('span.badge');
  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;
  private playBtn!: HTMLButtonElement;
  private revBtn!: HTMLButtonElement;
  private backBtn!: HTMLButtonElement;
  private speedEl = h('span.speed');
  private clockEl = h('span.clock');
  private infoBtn!: HTMLButtonElement;
  private guideBtn!: HTMLButtonElement;
  private formulaBtn!: HTMLButtonElement;
  private probeBtn!: HTMLButtonElement;
  private diagRows = new Map<string, { row: HTMLElement; k: HTMLElement; v: HTMLElement; drift: HTMLElement; bar: HTMLElement }>();
  private universeEl: HTMLElement | null = null;
  private whatIfParams: ParamSpec[] = [];
  private challengeProgressEl: HTMLElement | null = null;
  /** Scroll the active challenge's live progress into sight once, after the panels below have their new heights. */
  private revealProgress = false;

  constructor(
    parent: HTMLElement,
    private host: ModeUIHost,
  ) {
    this.root = h('div.mode-ui');
    this.tabsPanel.append(this.tabsBar, this.tabBody);
    this.diag.append(h('div.panel-head', {}, h('span.label', {}, 'Conserved & checks')), this.diagBody);
    this.legend.append(h('div.panel-head', {}, h('span.label', {}, 'Legend')), this.legendBody);
    this.right.append(this.tabsPanel, this.diag, this.legend);
    this.formula.append(
      h('div.panel-head', {}, h('span.label', {}, 'Governing equations'), h('span.spacer', { style: 'flex:1' }), this.formulaHint),
      this.formulaBody,
    );
    this.probeEl.style.display = 'none';
    this.root.append(this.top, this.rail, this.right, this.timebar, this.note, this.formula, this.info, this.guide, this.probeEl);
    parent.append(this.root);
    this.buildTimebar();
  }

  attach(mode: Mode): void {
    this.detach();
    this.mode = mode;
    document.documentElement.dataset.mode = mode.id;
    this.root.style.display = '';
    const { intro } = mode;
    this.note.replaceChildren(mode.note ?? '', ...(intro ? [h('button.intro-again', { title: 'From a diamond to a string, about half a minute', onclick: () => intro.play() }, 'Intro')] : []));
    this.root.classList.toggle('noted', !!(mode.note || intro));
    if (this.guideFor !== mode.id) {
      this.guideFor = mode.id;
      this.guides.clear();
      this.showGuide = !guides.has(mode.id);
      if (this.showGuide) this.showInfo = false; // they share one place
    }
    // each scene has steps of its own
    const scene = mode.currentScene();
    const steps = this.guides.get(scene) ?? new GuideProgress(mode.guide());
    this.guides.set(scene, steps);
    if (steps !== this.guideSteps) {
      this.guideSteps = steps;
      this.guideOpen = steps.current();
    }
    this.buildTop();
    this.buildRail();
    this.buildTabs();
    this.buildInfo();
    this.buildGuide();
    this.buildLegend();
    this.buildFormula();
    this.diagRows.clear();
    clear(this.diagBody);
    this.disposers.push(
      effect(() => {
        void mode.version.value;
        this.buildRail();
        this.buildTabBody();
        this.buildLegend();
        this.buildFormula();
      }),
    );
    if (intro) this.disposers.push(effect(() => this.root.classList.toggle('filming', intro.playing.value)));
    const canvas = document.getElementById('gl');
    if (canvas) {
      const move = (e: PointerEvent): void => {
        this.pointer = { x: e.clientX, y: e.clientY, over: true };
      };
      const leave = (): void => {
        this.pointer.over = false;
      };
      canvas.addEventListener('pointermove', move);
      canvas.addEventListener('pointerleave', leave);
      this.disposers.push(() => {
        canvas.removeEventListener('pointermove', move);
        canvas.removeEventListener('pointerleave', leave);
      });
    }
    this.layoutInfo();
  }

  detach(): void {
    for (const d of this.disposers) d();
    this.disposers = [];
    this.mode?.highlight(null);
    this.mode = null;
    this.root.style.display = 'none';
    this.root.classList.remove('filming'); // left in the middle of the film
    this.probeEl.style.display = 'none';
    this.lastTex.clear();
  }

  // ------------------------------------------------------------------ top bar
  private buildTop(): void {
    const m = this.mode!;
    clear(this.top);
    const word = h('button.wordmark', { title: 'Home (M)', onclick: () => this.host.goHome() }, h('span.dot'), 'FIELDWORK');
    const tabs = h('div.scene-tabs');
    for (const s of m.scenes) {
      tabs.append(
        h('button', { class: s.id === m.currentScene() ? 'on' : '', onclick: () => this.host.switchScene(s.id) }, s.title),
      );
    }
    this.badgeEl.onclick = () => this.toggleInfo(true);
    this.undoBtn = iconBtn(ICONS.undo, 'Undo (⌘Z)', () => this.host.undo());
    this.redoBtn = iconBtn(ICONS.redo, 'Redo (⇧⌘Z)', () => this.host.redo());
    const quality = h('select.quality', { title: 'Quality (auto scales resolution to hold 60 fps)' }) as HTMLSelectElement;
    for (const q of QUALITY_PRESETS) quality.append(h('option', { value: q }, `Quality: ${q}`));
    quality.value = this.host.quality();
    quality.onchange = () => this.host.setQuality(quality.value as QualityPreset);
    this.fpsEl.title = 'Frames per second (smoothed) · render resolution scale when auto quality lowered it';
    // a key that the scene uses for something else is not named here
    const taken = new Set(this.ownKeys().flatMap(([k]) => k.split(' ')));
    const tip = (text: string, key: string): string => (taken.has(key) ? text : `${text} (${key})`);
    this.probeBtn = iconBtn(ICONS.probe, tip('Probe read-out', 'P'), () => this.toggleProbe());
    this.formulaBtn = iconBtn(ICONS.sigma, tip('Formula panel', 'F'), () => this.toggleFormula());
    this.infoBtn = iconBtn(ICONS.info, tip('Explanation', 'I'), () => this.toggleInfo());
    this.guideBtn = iconBtn(ICONS.guide, tip('How to use', 'G'), () => this.toggleGuide());
    this.guideBtn.classList.toggle('on', this.showGuide);
    this.probeBtn.classList.toggle('on', this.probeOn);
    this.formulaBtn.classList.toggle('on', this.showFormula);
    this.infoBtn.classList.toggle('on', this.showInfo);
    this.top.append(
      word,
      h('div.crumb', {}, h('span', {}, '/'), h('span.mode-name', {}, m.title), tabs),
      h('div.spacer'),
      this.badgeEl,
      h(
        'div.tool-row',
        {},
        this.undoBtn,
        this.redoBtn,
        iconBtn(ICONS.link, tip('Copy share link: the setup, from the beginning', 'L'), () => this.host.share()),
        iconBtn(ICONS.save, 'Save to a file, exactly as it is now (⌘S)', () => this.host.save()),
        iconBtn(ICONS.load, 'Load a file (⌘O)', () => this.host.load()),
      ),
      this.fpsEl,
      quality,
      h('div.tool-row', {}, this.probeBtn, this.formulaBtn, this.infoBtn, this.guideBtn, iconBtn(ICONS.help, 'Shortcuts (?)', () => this.toggleShortcuts())),
    );
    this.refreshBadge();
  }

  private refreshBadge(): void {
    const info = this.mode!.info();
    this.badgeEl.className = `badge ${info.badge}`;
    this.badgeEl.textContent = info.badge;
    this.badgeEl.title = info.badgeDetail;
  }

  // ------------------------------------------------------------------ palette
  private buildRail(): void {
    const m = this.mode!;
    clear(this.rail);
    if (m.tools) return this.buildTools(m.tools());
    const items = m.palette();
    this.rail.style.display = items.length ? '' : 'none';
    items.forEach((it, i) => {
      const el = h(
        'div.pal-item',
        { title: '', 'data-item': it.id },
        h('span', { html: it.glyph }),
        i < 9 ? h('span.key', {}, String(i + 1)) : null,
        h('div.tip.panel', {}, h('b', {}, it.label), h('span', {}, `${it.hint} · drag into the scene${i < 9 ? ` or press ${i + 1}` : ''}`)),
      );
      el.addEventListener('pointerdown', (e) => this.startDrag(e, it.id, it.glyph));
      this.rail.append(el);
    });
  }

  private buildTools(tools: ToolSpec[]): void {
    const m = this.mode!;
    this.rail.style.display = tools.length ? '' : 'none';
    tools.forEach((t, i) => {
      const on = !t.action && m.tool?.() === t.id;
      this.rail.append(
        h(
          'button.pal-item.tool',
          { class: on ? 'on' : '', 'data-tool': t.id, 'aria-pressed': t.action ? undefined : String(on), 'aria-label': t.label, onclick: () => m.setTool?.(t.id) },
          h('span', { html: t.glyph }),
          h('span.key', {}, String(i + 1)),
          h('div.tip.panel', {}, h('b', {}, t.label), h('span', {}, `${t.hint} · press ${i + 1}`)),
        ),
      );
    });
  }

  private startDrag(e: PointerEvent, id: string, glyph: string): void {
    e.preventDefault();
    this.dragItem = id;
    this.ghost = h('div.drag-ghost', { html: glyph });
    document.body.append(this.ghost);
    const move = (ev: PointerEvent): void => {
      if (this.ghost) {
        this.ghost.style.left = `${ev.clientX}px`;
        this.ghost.style.top = `${ev.clientY}px`;
      }
    };
    move(e);
    const up = (ev: PointerEvent): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      this.ghost?.remove();
      this.ghost = null;
      const target = document.elementFromPoint(ev.clientX, ev.clientY);
      const dropOnScene = target?.id === 'gl' || target?.closest('#scene-overlay');
      const moved = Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > 6;
      if (this.mode && this.dragItem) {
        if (dropOnScene && moved) this.mode.place(this.dragItem, ev.clientX, ev.clientY);
        else if (!moved) this.mode.place(this.dragItem, window.innerWidth / 2, window.innerHeight / 2);
      }
      this.dragItem = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  /** Place palette item n (1-based) at the pointer, for number-key shortcuts. */
  placeByIndex(n: number): boolean {
    const m = this.mode;
    if (!m) return false;
    if (m.tools) {
      const t = m.tools()[n - 1];
      if (t) m.setTool?.(t.id);
      return t !== undefined;
    }
    const it = m.palette()[n - 1];
    if (!it) return false;
    const x = this.pointer.over ? this.pointer.x : window.innerWidth / 2;
    const y = this.pointer.over ? this.pointer.y : window.innerHeight / 2;
    m.place(it.id, x, y);
    return true;
  }

  // ------------------------------------------------------------------ tabs
  private buildTabs(): void {
    clear(this.tabsBar);
    const tabs: [Tab, string][] = [
      ['controls', 'Controls'],
      ['whatif', 'What if?'],
      ['presets', 'Presets'],
      ['challenges', 'Challenges'],
    ];
    // Pure mathematics has no constants of nature to change: no "What if?" tab then.
    const hasWhatIf = this.mode?.controls().some((g) => g.whatIf) ?? false;
    // Nor has every scene something to solve.
    const missing: Record<Tab, boolean> = { controls: false, whatif: !hasWhatIf, presets: false, challenges: this.mode?.challenges().length === 0 };
    if (missing[this.tab]) this.tab = 'controls';
    for (const [id, label] of tabs) {
      if (missing[id]) continue;
      this.tabsBar.append(
        h('button', {
          class: id === this.tab ? 'on' : '',
          'data-tab': id,
          onclick: () => {
            this.tab = id;
            this.buildTabs();
          },
        }, label),
      );
    }
    this.buildTabBody();
  }

  private buildTabBody(): void {
    const m = this.mode;
    if (!m) return;
    // a rebuild of the same tab (a choice changed, an object was selected) keeps the place in the list
    const scroll = this.builtTab === this.tab ? this.tabBody.scrollTop : 0;
    this.builtTab = this.tab;
    clear(this.tabBody);
    this.sliders = [];
    this.refreshers = [];
    this.universeEl = null;
    this.challengeProgressEl = null;
    const groups = m.controls();
    if (this.tab === 'controls') {
      const normal = groups.filter((g) => !g.whatIf);
      if (!normal.length) this.tabBody.append(h('p.empty-note', {}, 'Nothing to tune here.'));
      for (const g of normal) this.tabBody.append(this.groupEl(g));
    } else if (this.tab === 'whatif') {
      const wi = groups.filter((g) => g.whatIf);
      this.whatIfParams = wi.flatMap((g) => g.params);
      this.universeEl = h('div.universe', {}, h('span.lamp'), h('span.ut'));
      this.tabBody.append(
        h('p.empty-note', {}, 'Change the constants of nature. The green tick on each scale marks our universe.'),
        this.universeEl,
        h('button.small-btn', {
          onclick: () => {
            for (const p of this.whatIfParams) if (p.ourValue !== undefined) p.set(p.ourValue);
            this.host.commit('Restore our universe');
          },
        }, 'Restore our universe'),
      );
      for (const g of wi) this.tabBody.append(this.groupEl(g));
      this.refreshUniverse();
    } else if (this.tab === 'presets') {
      this.tabBody.append(
        h('p.empty-note', {}, 'Your scene is kept when you leave. Undo brings it back after opening another one.'),
        h('button.small-btn', {
          onclick: () => this.host.replace('Start fresh', (mode) => {
            mode.startFresh();
            this.host.clock.restart();
          }),
        }, 'Start fresh'),
      );
      for (const p of m.presets()) {
        this.tabBody.append(
          h('button.list-item', {
            onclick: () => {
              this.host.replace(`Preset: ${p.title}`, (mode) => mode.loadPreset(p.id));
            },
          }, h('div.t', {}, p.title), h('div.d', {}, p.description)),
        );
      }
    } else {
      const st = m.challengeStatus();
      this.tabBody.append(h('p.empty-note', {}, 'Optional puzzles. The simulation itself judges the result.'));
      for (const c of m.challenges()) {
        const active = st.active === c.id;
        this.tabBody.append(
          h('button.list-item', {
            class: `${active ? 'active' : ''} ${st.passed.has(c.id) ? 'passed' : ''}`,
            onclick: () => {
              m.startChallenge(active ? null : c.id);
              this.host.commit(active ? 'Leave challenge' : `Challenge: ${c.title}`);
              this.buildTabBody();
            },
          },
          h('div.t', {}, h('span', {}, c.title)),
          h('div.d', {}, c.goal),
          active ? h('div.d', {}, `Hint: ${c.hint}`) : null),
        );
        if (active) {
          this.challengeProgressEl = h('div.challenge-progress', {}, st.progress);
          this.tabBody.append(this.challengeProgressEl);
        }
      }
    }
    this.tabBody.scrollTop = scroll;
    this.revealProgress = this.challengeProgressEl !== null;
  }

  private groupEl(g: ParamGroup): HTMLElement {
    const el = h('div.group', {}, h('div.label', {}, h('span', {}, g.title)));
    if (g.note) el.append(h('div.group-note', {}, g.note));
    for (const c of g.choices ?? []) {
      const row = h('div.choice', { title: c.hint ?? '' }, h('span.name', {}, c.label));
      const opts = h('div.seg');
      const paint = (): void => {
        for (const b of opts.children) (b as HTMLElement).classList.toggle('on', (b as HTMLElement).dataset.v === c.get());
      };
      for (const o of c.options) {
        opts.append(
          h('button', {
            'data-v': o.value,
            onclick: () => {
              c.set(o.value);
              paint();
              this.host.commit(`${c.label}: ${o.label}`);
            },
          }, o.label),
        );
      }
      paint();
      this.refreshers.push(paint);
      row.append(opts);
      el.append(row);
    }
    for (const t of g.toggles ?? []) {
      const box = h('button.toggle', {
        title: t.hint ?? '',
        onclick: () => {
          t.set(!t.get());
          paint();
          this.host.commit(`${t.label} ${t.get() ? 'on' : 'off'}`);
        },
      }, h('i'), h('span', {}, t.label));
      const paint = (): void => {
        box.classList.toggle('on', t.get());
      };
      paint();
      this.refreshers.push(paint);
      el.append(box);
    }
    for (const c of g.counters ?? []) {
      const s = createCounters(c, (label) => this.host.commit(label));
      this.sliders.push(s);
      el.append(s.el);
    }
    for (const m of g.matrices ?? []) {
      const s = createMatrixInput(m, (label) => {
        this.host.commit(label);
        this.did('number');
      });
      this.sliders.push(s);
      el.append(s.el);
    }
    if (g.actions?.length) {
      el.append(h('div.actions', {}, ...g.actions.map((a) => h('button.small-btn', { title: a.hint ?? '', 'data-action': a.id, onclick: () => a.run() }, a.label))));
    }
    for (const p of g.params) {
      const s = createSlider(p, (label) => {
        this.host.commit(label);
        this.did('slider');
      });
      this.sliders.push(s);
      el.append(s.el);
    }
    return el;
  }

  private refreshUniverse(): void {
    if (!this.universeEl) return;
    const alien = this.whatIfParams.some(
      (p) => p.ourValue !== undefined && Math.abs(p.get() - p.ourValue) > 1e-9 * Math.max(1, Math.abs(p.ourValue)),
    );
    this.universeEl.classList.toggle('alien', alien);
    const t = this.universeEl.querySelector('.ut');
    if (t) t.textContent = alien ? 'NOT OUR UNIVERSE: constants differ from measured values' : 'Our universe: measured constants';
  }

  // ------------------------------------------------------------------ time bar
  private buildTimebar(): void {
    const c = this.host.clock;
    this.revBtn = iconBtn(ICONS.reverse, 'Run backwards (B)', () => {
      c.reverse.value = !c.reverse.value;
    });
    this.backBtn = iconBtn(ICONS.stepBack, 'Step back (,)', () => {
      c.reverse.value = true;
      c.singleStep();
    });
    this.playBtn = iconBtn(ICONS.pause, 'Pause / play (Space)', () => {
      c.paused.value = !c.paused.value;
    });
    const stepBtn = iconBtn(ICONS.step, 'Single step (.)', () => {
      c.reverse.value = false;
      c.singleStep();
    });
    const slower = iconBtn(ICONS.slower, 'Slower ([)', () => {
      c.speedIndex.value = Math.max(0, c.speedIndex.value - 1);
    });
    const faster = iconBtn(ICONS.faster, 'Faster (])', () => {
      c.speedIndex.value = Math.min(SPEEDS.length - 1, c.speedIndex.value + 1);
    });
    const reset = iconBtn(ICONS.reset, 'Back to the start: same objects, t = 0 (R)', () => this.host.resetSim());
    this.timebar.append(
      this.revBtn,
      this.backBtn,
      this.playBtn,
      stepBtn,
      h('span.sep'),
      slower,
      this.speedEl,
      faster,
      h('span.sep'),
      reset,
      h('span.sep'),
      this.clockEl,
    );
    effect(() => {
      this.playBtn.innerHTML = c.paused.value ? ICONS.play : ICONS.pause;
      this.speedEl.textContent = formatSpeed(SPEEDS[c.speedIndex.value] ?? 1);
      this.revBtn.classList.toggle('on', c.reverse.value);
    });
  }

  // ------------------------------------------------------------------ formula
  private buildFormula(): void {
    const m = this.mode;
    if (!m) return;
    clear(this.formulaBody);
    this.lastTex.clear();
    this.formula.style.display = this.showFormula ? '' : 'none';
    const formulas = m.formulas();
    this.formulaHint.textContent = formulas.some((f) => f.tex().includes('{param=')) ? 'hover a term · drag a number' : 'hover a term';
    for (const f of formulas) {
      const tex = h('div.ftex', { 'data-formula': f.id });
      this.formulaBody.append(h('div', {}, h('div.label.ftitle', {}, f.title), tex));
    }
    this.formulaBody.append(this.termNote);
    this.refreshFormula(true);
    this.bindFormulaEvents();
  }

  private formulaBound = false;
  private bindFormulaEvents(): void {
    if (this.formulaBound) return;
    this.formulaBound = true;
    this.formulaBody.addEventListener('mouseover', (e) => {
      const t = (e.target as HTMLElement).closest('[data-term]') as HTMLElement | null;
      const m = this.mode;
      if (!m) return;
      if (t) {
        const id = t.dataset.term ?? null;
        m.highlight(id);
        const spec = m.formulas().find((f) => f.terms && id && f.terms[id]);
        this.termNote.textContent = (id && spec?.terms?.[id]) || '';
      }
    });
    this.formulaBody.addEventListener('mouseleave', () => {
      this.mode?.highlight(null);
      this.termNote.textContent = '';
    });
    this.formulaBody.addEventListener('mouseout', (e) => {
      const to = (e as MouseEvent).relatedTarget as HTMLElement | null;
      if (!to?.closest?.('[data-term]')) {
        this.mode?.highlight(null);
        this.termNote.textContent = '';
      }
    });
    this.formulaBody.addEventListener('pointerdown', (e) => {
      const t = (e.target as HTMLElement).closest('[data-param]') as HTMLElement | null;
      const m = this.mode;
      if (!t || !m) return;
      const id = t.dataset.param;
      const p = m.controls().flatMap((g) => [...g.params, ...(g.matrices ?? []).flatMap((x) => x.entries)]).find((q) => q.id === id);
      if (!p) return;
      e.preventDefault();
      this.host.setUiBusy(true);
      const x0 = e.clientX;
      const v0 = p.get();
      const log = p.scale === 'log' && p.min > 0;
      const move = (ev: PointerEvent): void => {
        const dx = (ev.clientX - x0) * (ev.shiftKey ? 0.1 : 1);
        let v = log ? v0 * Math.exp((dx / 300) * Math.log(p.max / p.min)) : v0 + (dx / 300) * (p.max - p.min);
        if (p.step && !log) v = Math.round(v / p.step) * p.step;
        p.set(Math.min(p.max, Math.max(p.min, v)));
      };
      const up = (): void => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        this.host.setUiBusy(false);
        this.host.commit(`Change ${p.label}`);
        this.did('number');
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
  }

  private refreshFormula(force = false): void {
    const m = this.mode;
    if (!m || !this.showFormula) return;
    for (const f of m.formulas()) {
      const src = f.tex();
      if (!force && this.lastTex.get(f.id) === src) continue;
      this.lastTex.set(f.id, src);
      const el = this.formulaBody.querySelector(`[data-formula="${f.id}"]`) as HTMLElement | null;
      if (el) {
        renderTex(el, src, true);
        this.fitFormula(el);
      }
    }
  }

  /** A formula that is wider than the panel is set smaller, down to 60 %; past that it scrolls. */
  private fitFormula(el: HTMLElement): void {
    el.style.fontSize = '';
    const [have, need] = [el.clientWidth, el.scrollWidth];
    // in steps, so that a number that changes does not change the size all the time
    if (have > 0 && need > have + 1) el.style.fontSize = `${(FORMULA_PX * Math.max(12, Math.floor((20 * have) / need))) / 20}px`;
  }

  // ------------------------------------------------------------------ info
  private buildInfo(): void {
    const m = this.mode!;
    clear(this.info);
    const inf = m.info();
    const body = h('div.ibody');
    const depthBar = h('div.depth');
    const text = h('div');
    const levels: [typeof this.depth, string][] = [
      ['intuition', 'Intuition'],
      ['equation', 'Equation'],
      ['derivation', 'Derivation'],
    ];
    const paint = (): void => {
      clear(depthBar);
      for (const [id, label] of levels) {
        depthBar.append(
          h('button', {
            class: id === this.depth ? 'on' : '',
            onclick: () => {
              this.depth = id;
              paint();
            },
          }, label),
        );
      }
      renderRichText(text, inf.levels[this.depth]);
    };
    paint();
    const notes = h('ul.notes');
    for (const n of inf.notes) {
      const li = h('li');
      renderRichText(li, n);
      notes.append(li);
    }
    const badgeDetail = h('div');
    renderRichText(badgeDetail, inf.badgeDetail);
    body.append(
      h('h2', {}, inf.title),
      h('div.badge-line', {}, h('span', { class: `badge ${inf.badge}` }, inf.badge), badgeDetail),
      depthBar,
      text,
      h('div.label', { style: 'margin-top:12px' }, 'Honesty notes'),
      notes,
    );
    this.info.append(
      h('div.panel-head', {}, h('span.label', {}, 'Explanation'), h('span', { style: 'flex:1' }), h('button.icon-btn', { title: 'Close (I)', html: '×', onclick: () => this.toggleInfo(false) })),
      body,
    );
    this.info.style.display = this.showInfo ? '' : 'none';
  }

  toggleInfo(force?: boolean): void {
    this.showInfo = force ?? !this.showInfo;
    if (this.showInfo) this.toggleGuide(false);
    this.info.style.display = this.showInfo ? '' : 'none';
    this.infoBtn?.classList.toggle('on', this.showInfo);
    this.layoutInfo();
  }

  // ------------------------------------------------------------------ how to use
  private buildGuide(): void {
    const g = this.guideSteps;
    clear(this.guide);
    const list = h('ol.steps');
    g.steps.forEach((s, i) => {
      const done = g.done.has(s.id);
      const open = this.guideOpen === s.id;
      list.append(
        h(
          'li',
          { class: `${done ? 'done' : ''} ${open ? 'open' : ''}`, 'data-step': s.id },
          h(
            'button.step',
            {
              'aria-expanded': String(open),
              onclick: () => {
                this.guideOpen = open ? null : s.id;
                this.buildGuide();
              },
            },
            h('span.mark', { 'aria-label': done ? 'done' : `step ${i + 1}` }, done ? '✓' : String(i + 1)),
            s.title,
          ),
          open ? guideText(s.text) : null,
        ),
      );
    });
    this.guide.append(
      h(
        'div.panel-head',
        {},
        h('span.label', {}, 'How to use'),
        h('span.count', {}, `${g.done.size} of ${g.steps.length}`),
        h('span', { style: 'flex:1' }),
        h('button.icon-btn', { title: 'Close (G)', html: '×', onclick: () => this.toggleGuide(false) }),
      ),
      h('div.gbody', {}, list, g.complete() ? guideText(`That is all you need. Next: ${this.mode?.challenges().length ? 'Presets and Challenges' : 'Presets'}, on the right. [?] lists every key.`) : null),
    );
    this.guide.style.display = this.showGuide ? '' : 'none';
  }

  /** Open or close the guide. Reopening a finished one starts it over. */
  toggleGuide(force?: boolean): void {
    const show = force ?? !this.showGuide;
    if (show === this.showGuide || !this.mode) return;
    this.showGuide = show;
    if (show) {
      if (this.guideSteps.complete()) this.guideSteps.restart();
      this.guideOpen = this.guideSteps.current();
      this.toggleInfo(false);
    } else guides.mark(this.mode.id);
    this.guideBtn.classList.toggle('on', show);
    this.buildGuide();
    this.layoutInfo();
  }

  /** The user did something; tick the step it belongs to while the guide is open. */
  did(action: GuideAction): void {
    if (!this.showGuide || !this.mode || !this.guideSteps.did(action)) return;
    this.guideOpen = this.guideSteps.current();
    if (this.guideSteps.complete()) guides.mark(this.mode.id);
    this.buildGuide();
  }

  toggleFormula(force?: boolean): void {
    this.showFormula = force ?? !this.showFormula;
    this.formula.style.display = this.showFormula ? '' : 'none';
    this.formulaBtn?.classList.toggle('on', this.showFormula);
    if (this.showFormula) this.refreshFormula(true);
    this.layoutInfo();
  }

  toggleProbe(force?: boolean): void {
    this.probeOn = force ?? !this.probeOn;
    this.probeBtn?.classList.toggle('on', this.probeOn);
    if (!this.probeOn) this.probeEl.style.display = 'none';
  }

  /** True while the formula panel sits above the playback bar because the window is too narrow for both side by side. */
  private stacked = false;

  /**
   * Places the playback bar and the formula panel along the bottom edge so that neither covers the other or the
   * right column. The bar stays in the middle of the window when there is room; otherwise it moves into the
   * space between the formula panel and the column, and the formula panel gives up width for it (not below
   * its 360 px minimum). Only in a window too narrow even for that does the formula panel move up above the bar.
   */
  private layoutBottom(): void {
    // collapsed UI: every region is display:none and measures 0, which would be read as "all the room there is"
    if (this.root.closest('.collapsed')) return;
    const GAP = 12;
    /** where the formula panel starts (styles.css), whether or not the rail is shown */
    const FORMULA_LEFT = 72;
    const vw = this.root.clientWidth || window.innerWidth;
    const left = this.rail.getBoundingClientRect().width > 0 ? 72 : 12;
    const column = this.right.getBoundingClientRect();
    const end = column.width > 0 ? column.left - GAP : vw - GAP;
    const bw = this.timebar.offsetWidth;
    let formulaRight = left - GAP;
    if (this.showFormula) {
      const room = end - bw - GAP - FORMULA_LEFT;
      const max = `${Math.round(Math.max(360, Math.min(600, room)))}px`;
      if (this.formula.style.maxWidth !== max) {
        this.formula.style.maxWidth = max;
        for (const el of this.formulaBody.querySelectorAll<HTMLElement>('.ftex')) this.fitFormula(el);
      }
      const f = this.formula.getBoundingClientRect();
      formulaRight = f.right;
    }
    const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
    const lo = formulaRight + GAP + bw / 2;
    const hi = end - bw / 2;
    this.stacked = this.showFormula && lo > hi;
    const x = this.stacked ? clamp(vw / 2, left + bw / 2, hi) : clamp(vw / 2, lo, hi);
    const pos = `${Math.round(x)}px`;
    const bottom = this.stacked ? `${this.barTop() + 8}px` : '';
    for (const el of [this.timebar, this.note]) if (el.style.left !== pos) el.style.left = pos;
    if (this.formula.style.bottom !== bottom) this.formula.style.bottom = bottom;
    if (this.showFormula) {
      // what stands above it on the left keeps its room: a panel of the scene as high as it is, a card at least CARD
      const CARD = 230;
      const above = [...document.querySelectorAll('#scene-overlay > .panel')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.left < formulaRight);
      const card = this.showGuide || this.showInfo ? 52 + CARD : 52;
      const top = Math.max(card, ...above.map((r) => r.bottom + 8));
      const head = this.formula.offsetHeight - this.formulaBody.offsetHeight;
      const height = `${Math.round(Math.max(90, window.innerHeight - parseFloat(bottom || '12') - top - head))}px`;
      if (this.formulaBody.style.maxHeight !== height) this.formulaBody.style.maxHeight = height;
    }
  }

  /** How far the top of the playback bar is above the bottom of the window. */
  private barTop(): number {
    return Math.round(window.innerHeight - this.timebar.getBoundingClientRect().top);
  }

  private layoutInfo(): void {
    this.layoutBottom();
    // the cards above the formula panel leave room for it, and for the playback bar when the formula sits on it
    const lift = this.stacked ? this.barTop() - 12 + 8 : 0;
    const fh = (this.showFormula ? this.formula.getBoundingClientRect().height + 20 : 12) + lift;
    const railH = this.rail.getBoundingClientRect();
    for (const el of [this.info, this.guide]) {
      el.style.setProperty('--formula-h', `${fh}px`);
      el.style.left = `${railH.width > 0 ? 72 : 12}px`;
    }
  }

  // ------------------------------------------------------------------ legend & diagnostics
  private buildLegend(): void {
    const m = this.mode;
    if (!m) return;
    clear(this.legendBody);
    const legends = m.legends();
    this.legendKey = JSON.stringify(legends);
    this.legend.style.display = legends.length ? '' : 'none';
    for (const l of legends) this.legendBody.append(legendItem(l));
  }

  private refreshDiagnostics(): void {
    const m = this.mode!;
    const ds = m.diagnostics();
    this.diag.style.display = ds.length ? '' : 'none';
    const ids = ds.map((d) => d.id).join('|');
    if (ids !== [...this.diagRows.keys()].join('|')) {
      clear(this.diagBody);
      this.diagRows.clear();
      for (const d of ds) {
        const k = h('span.k');
        const v = h('span.v');
        const bar = h('i');
        const driftText = h('span');
        const drift = h('div.drift', {}, driftText, h('span.bar', {}, bar));
        const row = h('div.diag-row', { title: d.detail ?? '' }, k, v, drift);
        this.diagBody.append(row);
        this.diagRows.set(d.id, { row, k, v, drift: driftText, bar });
      }
    }
    for (const d of ds) this.paintDiag(d);
  }

  private paintDiag(d: Diagnostic): void {
    const r = this.diagRows.get(d.id);
    if (!r) return;
    if (r.k.textContent !== d.label) r.k.textContent = d.label;
    r.v.textContent = d.value;
    r.row.title = d.detail ?? '';
    const hasDrift = d.drift !== undefined && d.limit !== undefined;
    (r.drift.parentElement as HTMLElement).style.display = hasDrift ? '' : 'none';
    if (hasDrift) {
      const drift = Math.abs(d.drift!);
      const limit = d.limit!;
      const warn = !(drift <= limit);
      r.row.classList.toggle('warn', warn);
      const kind = d.driftKind === 'absolute' ? 'abs' : 'rel';
      r.drift.textContent = `${warn ? 'DRIFT PAST LIMIT ' : 'drift '}${fmt(drift, 2)} ${kind} · limit ${fmt(limit, 1)}`;
      // log scale bar: 1e-16 … limit
      const frac = drift <= 0 ? 0 : Math.min(1, Math.max(0, (Math.log10(drift) + 16) / (Math.log10(limit) + 16)));
      r.bar.style.width = `${frac * 100}%`;
    } else {
      r.row.classList.remove('warn');
    }
  }

  // ------------------------------------------------------------------ probe
  private refreshProbe(): void {
    const m = this.mode!;
    if (!this.probeOn || !this.pointer.over || this.dragItem) {
      this.probeEl.style.display = 'none';
      return;
    }
    const r = m.probe(this.pointer.x, this.pointer.y);
    if (!r) {
      this.probeEl.style.display = 'none';
      return;
    }
    clear(this.probeEl);
    if (r.title) this.probeEl.append(h('div.pt', {}, r.title));
    for (const row of r.rows) this.probeEl.append(h('div.pr', {}, h('span', {}, row.label), h('span', {}, row.value)));
    this.probeEl.style.display = '';
    const w = this.probeEl.offsetWidth;
    const hgt = this.probeEl.offsetHeight;
    let x = this.pointer.x + 18;
    let y = this.pointer.y + 18;
    if (x + w > window.innerWidth - 8) x = this.pointer.x - w - 18;
    if (y + hgt > window.innerHeight - 8) y = this.pointer.y - hgt - 18;
    this.probeEl.style.left = `${x}px`;
    this.probeEl.style.top = `${y}px`;
  }

  // ------------------------------------------------------------------ shortcuts
  private shortcutsEl: HTMLElement | null = null;
  /** Keys that belong to the open scene: [keys, what they do]. */
  private ownKeys(): [string, string][] {
    const tools = this.mode?.tools?.() ?? [];
    return [...tools.flatMap((t): [string, string][] => [...t.label.matchAll(/^(.*) \((\w)\)$/g)].map((m) => [m[2]!, m[1]!])), ...(this.mode?.shortcuts?.() ?? [])];
  }

  /** False if they were not open. */
  closeShortcuts(): boolean {
    const open = this.shortcutsEl !== null;
    this.toggleShortcuts(false);
    return open;
  }

  toggleShortcuts(force?: boolean): void {
    const show = force ?? !this.shortcutsEl;
    if (!show) {
      this.shortcutsEl?.remove();
      this.shortcutsEl = null;
      return;
    }
    if (this.shortcutsEl) return;
    // the scene's own keys first; what they take over does not work here
    const tools = this.mode?.tools?.() ?? [];
    const own = this.ownKeys();
    const taken = new Set(own.flatMap(([k]) => k.split(' ')));
    const all: [string, string][] = [
      ['Space', 'Pause / play'],
      ['.', 'Single step'],
      [',', 'Step back (reversible scenes)'],
      ['B', 'Run backwards (reversible scenes)'],
      ['[  ]', 'Slower / faster'],
      ['R', 'Back to the start (same objects, t = 0)'],
      ['1 – 9', tools.length > 0 ? 'Pick a tool on the left' : 'Place palette object at the pointer'],
      ['Click / drag', 'Select / move an object'],
      ['Shift + drag', 'Move an object vertically'],
      ['Del', 'Delete selected'],
      ['⌘D', 'Duplicate selected'],
      ['Esc', 'Deselect / close'],
      ['⌘Z  ⇧⌘Z', 'Undo / redo'],
      ['L', 'Copy share link (on the main menu: Learn)'],
      ['⌘S  ⌘O', 'Save to a file / load a file'],
      ['G', 'How to use'],
      ['I', 'Explanation panel'],
      ['F', 'Formula panel'],
      ['P', 'Probe read-out'],
      ['H', 'Hide / show all UI'],
      ['M', 'Back to home'],
      ['Drag empty space', 'Orbit camera'],
      ['Right drag', 'Slide camera'],
      ['Wheel', 'Zoom'],
      ['?', 'This overlay'],
    ];
    const rows = [...own, ...all.filter(([k]) => !taken.has(k))];
    const cols = h('div.cols');
    for (const [k, d] of rows) cols.append(h('div.sc', {}, h('span', {}, d), h('kbd', {}, k)));
    this.shortcutsEl = h(
      'div.shortcuts',
      { onclick: () => this.toggleShortcuts(false) },
      h('div.panel', { onclick: (e: Event) => e.stopPropagation() }, h('div.label', {}, 'Keyboard shortcuts'), cols),
    );
    document.body.append(this.shortcutsEl);
  }

  // ------------------------------------------------------------------ per frame
  tick(now: number): void {
    const m = this.mode;
    if (!m) return;
    this.refreshProbe();
    if (now - this.lastSlow < 100) return;
    this.lastSlow = now;
    this.clockEl.textContent = m.time().formatTime(m.simTime());
    if (now - this.lastFps > 500) {
      this.lastFps = now;
      const p = this.host.perf();
      this.fpsEl.textContent = `${Math.round(p.fps)} fps${p.renderScale < 1 ? ` · ${p.renderScale.toFixed(2)}×` : ''}`;
    }
    const t = m.time();
    this.revBtn.disabled = !t.reversible;
    this.backBtn.disabled = !t.reversible;
    this.revBtn.title = t.reversible ? 'Run backwards (B)' : `Not reversible: ${t.reverseNote}`;
    this.undoBtn.disabled = !this.host.canUndo();
    this.redoBtn.disabled = !this.host.canRedo();
    if (this.host.clock.reverse.peek()) this.did('reverse');
    for (const s of this.sliders) s.refresh();
    for (const r of this.refreshers) r();
    this.refreshUniverse();
    this.refreshDiagnostics();
    if (JSON.stringify(m.legends()) !== this.legendKey) this.buildLegend();
    this.refreshFormula();
    this.refreshBadge();
    // the formula panel can change its size at any time (a second matrix, a longer number, a window resize)
    if (this.showGuide || this.showInfo) this.layoutInfo();
    else this.layoutBottom();
    if (this.challengeProgressEl) {
      this.challengeProgressEl.textContent = m.challengeStatus().progress;
      if (this.revealProgress) this.challengeProgressEl.scrollIntoView({ block: 'nearest' });
      this.revealProgress = false;
    }
  }

  /** Re-read everything after undo/redo/load. */
  rebuild(): void {
    if (!this.mode) return;
    const m = this.mode;
    this.attach(m);
  }
}

const guideText = (text: string): HTMLElement =>
  h('p', {}, ...splitKeys(text).map((p) => ('key' in p ? h('kbd', {}, p.key) : p.text)));

function legendItem(l: LegendSpec): HTMLElement {
  const el = h('div.legend-item');
  if (l.kind === 'swatches') {
    const sw = h('div.swatches');
    for (const s of l.swatches ?? []) sw.append(h('span.swatch', {}, h('i', { style: `background:${s.color};color:${s.color}` }), s.label));
    el.append(h('div.lt', {}, h('span', {}, l.title)), sw);
    return el;
  }
  const canvas = h('canvas', { width: 256, height: 1 }) as HTMLCanvasElement;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const lut = buildColormap(l.kind, 256);
    const img = ctx.createImageData(256, 1);
    const from = l.from ?? 0;
    for (let i = 0; i < 256; i++) {
      const j = Math.round((from + ((1 - from) * i) / 255) * 255);
      img.data[i * 4] = Math.round((lut[j * 3] ?? 0) * 255);
      img.data[i * 4 + 1] = Math.round((lut[j * 3 + 1] ?? 0) * 255);
      img.data[i * 4 + 2] = Math.round((lut[j * 3 + 2] ?? 0) * 255);
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  const ticks = h('div.ticks');
  if (l.min !== undefined && l.max !== undefined) {
    // signed logarithmic scales always go from −x to +x, with 0 in the middle
    const mid = l.scale === 'log' ? Math.sqrt(l.min * l.max) : (l.min + l.max) / 2;
    // Two significant digits throughout, so a log midpoint reads 4.3·10⁴ rather than 42661.
    const tick = (x: number) => (x !== 0 && (Math.abs(x) >= 1e4 || Math.abs(x) < 1e-2) ? fmtSci(x) : fmt(x, 2));
    ticks.append(h('span', {}, tick(l.min)), h('span', {}, tick(mid)), h('span', {}, tick(l.max)));
  }
  const scaleNote = l.scale === 'log' ? ' · log' : l.scale === 'asinh' ? ' · signed log' : '';
  el.append(h('div.lt', {}, h('span', {}, l.title), h('span', {}, `${l.unit ?? ''}${scaleNote}`)), canvas, ticks);
  return el;
}

/** Two significant digits in scientific form, e.g. 4.3·10⁴. */
function fmtSci(x: number): string {
  const e = Math.floor(Math.log10(Math.abs(x)));
  let mant = x / 10 ** e;
  let ee = e;
  if (Math.abs(Number(mant.toFixed(1))) >= 10) {
    mant /= 10;
    ee += 1;
  }
  return `${mant.toFixed(1).replace('-', '−')}·10${superscript(ee)}`;
}
