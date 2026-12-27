import * as THREE from 'three/webgpu';
import type { Mode, ModeContext, ModeId } from '../modes/mode';
import { MODES, modeEntry } from '../modes/registry';
import { Home } from '../modes/home/home';
import { gpuMemory } from '../render/gpuMemory';
import { Post } from '../render/post';
import { intros } from '../ui/guide';
import { ModeUI } from '../ui/modeUI';
import { Learn } from '../ui/learn';
import { START_CHAPTER } from '../modes/home/learn';
import { h } from '../ui/dom';
import { QualityManager, type QualityPreset } from './quality';
import { ResourceTracker } from './resources';
import { SimClock, SPEEDS } from './clock';
import { History } from './history';
import { Keeper } from './keeper';
import { SceneStore } from './sceneStore';
import { fromFile, setupOf, toFile, type SavedScene } from './sceneFile';
import { parseRoute, routeHash, encodeState, decodeState } from './router';

type AppState = 'home' | 'flying-in' | 'mode' | 'flying-out';

/** More messages at once than this cover the scene; the oldest goes. */
const MAX_TOASTS = 3;
const hasScene = (mode: Mode, id: string): boolean => mode.scenes.some((s) => s.id === id);

/** Owns the renderer, the loop, the active mode and the transitions between modes and home. */
export class App {
  readonly canvas: HTMLCanvasElement;
  readonly quality = new QualityManager('auto');
  readonly clock = new SimClock();
  private history = new History();
  /** Keeps the open scene, so that it is still there after leaving the mode or closing the page. */
  private keeper = new Keeper(() => this.snapshot(), (s) => this.scenes.put(s).catch(() => this.keepingFailed()));
  private keepingWarned = false;
  /** Replacing a scene waits for the GPU; undo, redo and the next replacement wait for that. */
  private turn: Promise<unknown> = Promise.resolve();
  /** The open scene came with the address and is unchanged: the address stays, so a reload shows it again. */
  private linked = false;
  private homePost: Post;
  private modePost: Post;
  private home: Home;
  private ui: ModeUI;
  private learn: Learn;
  private uiRoot: HTMLElement;
  private overlay: HTMLElement;
  private toastHost: HTMLElement;
  private mode: Mode | null = null;
  private modeResources: ResourceTracker | null = null;
  private portalTarget: THREE.RenderTarget | null = null;
  private state: AppState = 'home';
  private last = performance.now();
  private uiBusy = false;
  private width = 1;
  private height = 1;
  private ignoreHash = false;

  /** Starts the app, or resolves to null when the browser offers no WebGPU (the page is left untouched then). */
  static async start(): Promise<App | null> {
    if (!(await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null))) return null;
    const renderer = new THREE.WebGPURenderer({
      canvas: document.getElementById('gl') as HTMLCanvasElement,
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
    });
    const [scenes] = await Promise.all([SceneStore.open(), renderer.init()]);
    // Refused a device, three.js silently falls back to WebGL2, which cannot run the compute shaders.
    if (!(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend) return null;
    return new App(renderer, scenes);
  }

  private constructor(readonly renderer: THREE.WebGPURenderer, private readonly scenes: SceneStore) {
    this.canvas = renderer.domElement;
    this.overlay = document.getElementById('scene-overlay') as HTMLElement;
    this.uiRoot = document.getElementById('ui') as HTMLElement;
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.homePost = new Post(this.renderer);
    this.modePost = new Post(this.renderer);
    this.toastHost = h('div.toast-host');
    document.body.append(this.toastHost);
    this.home = new Home(this.renderer, this.homePost, this.uiRoot, (id) => this.enterMode(id), () => this.openLearn());
    this.learn = new Learn(this.uiRoot, [START_CHAPTER, ...MODES.flatMap((m) => (m.built && m.learn ? [m.learn] : []))], (id, preset) => {
      this.learn.close();
      this.enterMode(id, null, null, preset);
    });
    this.ui = new ModeUI(this.uiRoot, {
      goHome: () => this.goHome(),
      commit: (label) => this.commit(label),
      replace: (label, change) => void this.replace(label, change),
      undo: () => this.undo(),
      redo: () => this.redo(),
      canUndo: () => this.history.canUndo,
      canRedo: () => this.history.canRedo,
      share: () => void this.share(),
      save: () => void this.save(),
      load: () => this.load(),
      switchScene: (id) => this.switchScene(id),
      quality: () => this.quality.state.peek().preset,
      setQuality: (p: QualityPreset) => this.quality.setPreset(p),
      perf: () => ({ fps: this.quality.fps(), renderScale: this.quality.state.peek().renderScale }),
      resetSim: () => this.resetSim(),
      clock: this.clock,
      setUiBusy: (b) => {
        this.uiBusy = b;
      },
    });
    this.ui.detach();
    this.quality.state.subscribe(() => this.resize());
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('hashchange', () => {
      if (!this.ignoreHash) void this.followRoute();
    });
    // changed in another tab: that one is the latest now, and this one is not kept until it is changed here
    this.scenes.onOther = (s) => {
      if (this.mode?.id === s.mode && this.mode.currentScene() === s.scene) this.keeper.start(false);
    };
    // Before a reload the page hears of it here, with time left for the write; `visibilitychange` comes too late then,
    // but is the only signal when a tab is put away and later dropped.
    const leaving = (): void => {
      this.keeper.flush(); // sure to be written, up to a second old
      void this.keeper.keep(); // exact, if the GPU still answers in time
    };
    window.addEventListener('beforeunload', leaving);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) leaving();
    });
    this.resize();
    this.exposeDebug();
    void this.followRoute(true);
    void this.device.lost.then(() => this.deviceLost());
    void this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  private get device(): GPUDevice {
    return (this.renderer.backend as unknown as { device: GPUDevice }).device;
  }

  /** The driver was reset or the GPU went away (it can happen on waking up): nothing on it survives. */
  private deviceLost(): void {
    void this.renderer.setAnimationLoop(null);
    this.keeper.flush(); // the buffers are gone; the latest reading comes back with the reload
    this.keeper.start(false);
    document.body.append(
      h('div.gpu-lost', { role: 'alertdialog' }, h('div.panel', {}, h('p', {}, 'The GPU was reset. Reload to continue.'), h('button', { onclick: () => location.reload() }, 'Reload'))),
    );
  }

  // ------------------------------------------------------------------ sizing
  private resize(): void {
    const q = this.quality.state.peek();
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, q.dprCap) * q.renderScale;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height, false);
    const pw = Math.floor(this.width * dpr);
    const ph = Math.floor(this.height * dpr);
    this.homePost.setSize(pw, ph);
    this.modePost.setSize(pw, ph);
    this.homePost.bloomEnabled = q.bloom;
    this.modePost.bloomEnabled = q.bloom;
    this.portalTarget?.setSize(pw, ph);
    this.home.resize(this.width, this.height);
    this.mode?.resize(this.width, this.height);
  }

  // ------------------------------------------------------------------ routing & transitions
  private async followRoute(initial = false): Promise<void> {
    const r = parseRoute(location.hash);
    if (!r.mode) {
      if (this.mode && this.state === 'mode') this.goHome(false);
      return;
    }
    const entry = modeEntry(r.mode);
    if (!entry.built) {
      this.toast(`${entry.title.toLowerCase()} is not built yet`);
      this.setHash('#/');
      return;
    }
    const unreadable = 'Could not read the shared scene in this link';
    let state: unknown = null;
    if (r.state) {
      try {
        state = await decodeState(r.state);
      } catch {
        this.toast(unreadable);
      }
    }
    if (this.mode?.id === r.mode) {
      if (r.scene && r.scene !== this.mode.currentScene()) this.switchScene(r.scene);
      if (state) this.mode.intro?.end();
      // A link can decode to valid JSON that is still not a scene of this mode; deserialize then
      // throws, and inside this async handler that would be an unhandled rejection.
      // the link to the scene as it is here (Back and Forward after sharing it) changes nothing
      if (state && JSON.stringify(state) !== JSON.stringify(this.mode.serialize())) {
        try {
          void this.keeper.keep();
          // a link holds a setup and starts from the beginning, also when the setup differs too little for the scene to start anew by itself
          await this.replace('Open the link', (m) => { m.deserialize(state); m.reset(); }, false);
        } catch {
          this.toast(unreadable);
        }
      }
      return;
    }
    if (initial) this.startModeDirect(r.mode, r.scene, state);
    else this.enterMode(r.mode, r.scene, state);
  }

  private setHash(hash: string): void {
    if (location.hash === hash) return;
    this.ignoreHash = true;
    location.hash = hash;
    setTimeout(() => {
      this.ignoreHash = false;
    }, 0);
  }

  private openLearn(): void {
    if (this.state === 'home') this.learn.open();
  }

  private createMode(id: ModeId, scene: string | null, state: unknown, preset: string | null = null): Mode | null {
    const entry = modeEntry(id);
    if (!entry.create) return null;
    const mode = entry.create();
    this.modeResources = new ResourceTracker();
    const ctx: ModeContext = {
      renderer: this.renderer,
      canvas: this.canvas,
      post: this.modePost,
      resources: this.modeResources,
      quality: this.quality.state,
      overlay: this.overlay,
      commit: (label) => this.commit(label),
      toast: (m, kind) => this.toast(m, kind),
      did: (a) => this.ui.did(a),
      backwards: () => this.clock.reverse.peek(),
      uiBusy: () => this.uiBusy,
    };
    const wanted = scene ?? (preset !== null ? (mode.sceneOf?.(preset) ?? null) : null);
    const asked = wanted !== null && hasScene(mode, wanted) ? wanted : null;
    let kept = this.scenes.last(id, asked);
    if (kept && !hasScene(mode, kept.scene)) kept = null;
    mode.init(ctx, asked ?? kept?.scene ?? mode.scenes[0]!.id);
    mode.resize(this.width, this.height);
    this.clock.restart();
    this.linked = false;
    // the link to the very scene that is kept (made here with "Copy share link"): simply go on with it
    const own = state !== null && kept !== null && JSON.stringify(state) === JSON.stringify(setupOf(kept.state));
    if (own) state = null;
    let visiting: string | null = null;
    if (state) {
      try {
        mode.deserialize(state);
        this.linked = true;
        visiting = 'Open the link';
      } catch {
        this.toast('The shared scene could not be loaded');
      }
    } else if (preset !== null) {
      mode.loadPreset(preset);
      visiting = 'Open the example';
    }
    this.introduce(mode, visiting === null && !own);
    if (visiting && kept) {
      // the kept scene waits behind this one: Undo leads to it, and it stays kept until this one is changed
      this.history.reset(setupOf(kept.state));
      this.history.commit(visiting, mode.serialize(), kept);
      this.keeper.start(false);
      return mode;
    }
    if (kept) this.resumeKept(mode, kept);
    this.history.reset(mode.serialize());
    this.keeper.start(true);
    return mode;
  }

  /** The film of a mode plays by itself until it was seen to its end or skipped once, unless one comes for a certain scene. */
  private introduce(mode: Mode, may: boolean): void {
    const { intro } = mode;
    if (!intro) return;
    intro.playing.subscribe(() => {
      if (!intro.playing.peek()) intros.mark(mode.id);
    });
    if (may && !intros.has(mode.id)) intro.play();
  }

  private resumeKept(mode: Mode, kept: SavedScene): void {
    try {
      this.resume(mode, kept);
    } catch {
      this.toast('Your last scene could not be loaded');
    }
  }

  /** Continue a scene from a file, from the last visit or from the history, with its clock. */
  private resume(mode: Mode, s: SavedScene): void {
    mode.deserialize(s.state);
    if (s.clock) this.clock.restore(s.clock);
  }

  private startModeDirect(id: ModeId, scene: string | null, state: unknown): void {
    const mode = this.createMode(id, scene, state);
    if (!mode) return;
    this.mode = mode;
    this.state = 'mode';
    this.home.hide();
    this.home.coverPortal(id);
    this.ui.attach(mode);
    if (!this.linked) this.setHash(routeHash({ mode: id, scene: mode.currentScene(), state: null }));
  }

  enterMode(id: ModeId, scene: string | null = null, state: unknown = null, preset: string | null = null): void {
    if (this.state !== 'home') return;
    this.learn.close(); // a link can lead into a mode while the reader is open
    const entry = modeEntry(id);
    if (!entry.built) {
      this.toast(`${entry.title.toLowerCase()}: not built yet — coming in a later milestone`);
      this.home.nudge(id);
      return;
    }
    const mode = this.createMode(id, scene, state, preset);
    if (!mode) return;
    this.mode = mode;
    this.state = 'flying-in';
    const { width, height } = this.modePost.size;
    this.portalTarget = new THREE.RenderTarget(width, height, { type: THREE.HalfFloatType, samples: 4 });
    this.modePost.redirect = this.portalTarget;
    this.home.flyIn(id, this.portalTarget.texture, () => {
      this.modePost.redirect = null;
      this.portalTarget?.dispose();
      this.portalTarget = null;
      this.state = 'mode';
      this.home.hide();
      this.ui.attach(mode);
    });
    if (!this.linked) this.setHash(routeHash({ mode: id, scene: mode.currentScene(), state: null }));
  }

  goHome(updateHash = true): void {
    if (this.state !== 'mode' || !this.mode) return;
    const mode = this.mode;
    void this.keeper.keep();
    this.ui.detach();
    this.state = 'flying-out';
    const { width, height } = this.modePost.size;
    this.portalTarget = new THREE.RenderTarget(width, height, { type: THREE.HalfFloatType, samples: 4 });
    this.modePost.redirect = this.portalTarget;
    this.home.show();
    this.home.flyOut(mode.id, this.portalTarget.texture, () => {
      void this.keeper.keep(); // it ran on during the flight
      this.disposeMode();
      this.modePost.redirect = null;
      this.portalTarget?.dispose();
      this.portalTarget = null;
      this.state = 'home';
    });
    if (updateHash) this.setHash('#/');
  }

  private disposeMode(): void {
    this.mode?.dispose();
    this.modeResources?.disposeAll();
    this.mode = null;
    this.modeResources = null;
    for (const el of [...this.overlay.children]) el.remove();
    delete document.documentElement.dataset.mode;
  }

  /** `id` may come from a URL or a saved file: an unknown id is ignored (it would wipe the undo history). */
  private switchScene(id: string): void {
    if (!this.mode || this.mode.currentScene() === id || !hasScene(this.mode, id)) return;
    this.mode.intro?.end();
    this.toastHost.replaceChildren(); // they are about the scene that goes
    void this.keeper.keep();
    this.mode.setScene(id);
    this.clock.reset();
    const kept = this.scenes.last(this.mode.id, id);
    if (kept) this.resumeKept(this.mode, kept);
    this.history.reset(this.mode.serialize());
    this.linked = false;
    this.keeper.start(true);
    this.ui.attach(this.mode);
    this.setHash(routeHash({ mode: this.mode.id, scene: id, state: null }));
  }

  // ------------------------------------------------------------------ history & persistence
  private commit(label: string): void {
    if (this.mode && this.history.commit(label, this.mode.serialize())) this.changed();
  }

  /** The user changed the scene: keep it from here on, and drop an older setup from the address. */
  private changed(): void {
    this.keeper.edited(performance.now());
    this.linked = false;
    if (!this.mode || !parseRoute(location.hash).state) return;
    // not through `location.hash`: that would add a step to the browser's Back button
    window.history.replaceState(null, '', routeHash({ mode: this.mode.id, scene: this.mode.currentScene(), state: null }));
  }

  /**
   * Put another scene in the place of the open one. Undo brings the old one back as it was at this moment, running
   * state included. With `mine` false (a link) it is not kept until the user changes it.
   */
  private replace(label: string, change: (mode: Mode) => void, mine = true): Promise<void> {
    return this.inTurn(async (mode) => {
      const before = await this.whole();
      if (this.mode !== mode) return;
      this.toastHost.replaceChildren(); // they are about the scene that goes
      mode.intro?.end(); // a link or a file: that is what one wants to see now
      change(mode);
      this.clock.reset();
      this.history.commit(label, mode.serialize(), before);
      if (mine) this.changed();
      else this.keeper.start(false);
      this.ui.rebuild();
    });
  }

  private undo(): void {
    void this.travel('undo');
  }

  private redo(): void {
    void this.travel('redo');
  }

  private travel(way: 'undo' | 'redo'): Promise<void> {
    return this.inTurn(async (mode) => {
      const here = this.history.whole(way) ? await this.whole() : undefined;
      if (this.mode !== mode) return;
      const s = this.history[way](here);
      if (!s) return;
      if (s.whole) this.resume(mode, s.whole as SavedScene);
      else mode.deserialize(s.state);
      this.changed();
      this.toast(`${way === 'undo' ? 'Undo' : 'Redo'}: ${s.label}`);
    });
  }

  /** Runs `act` on the open mode once everything asked for before is done, unless the mode was left meanwhile. */
  private inTurn(act: (mode: Mode) => Promise<void>): Promise<void> {
    const mode = this.mode;
    const done = this.turn.then(() => (mode && this.mode === mode ? act(mode) : undefined));
    this.turn = done.catch(() => undefined);
    return done;
  }

  /** The open scene for the history; undefined if the GPU does not answer (Undo has the setup then). */
  private whole(): Promise<SavedScene | undefined> {
    return this.snapshot().then((s) => s ?? undefined, () => undefined);
  }

  private resetSim(): void {
    this.mode?.reset();
    this.ui.did('reset');
    this.clock.reset();
    this.keeper.ran(performance.now());
  }

  /** The open scene as it is at the moment of the call. */
  private async snapshot(): Promise<SavedScene | null> {
    if (!this.mode) return null;
    const head = { app: 'fieldwork', version: 2, mode: this.mode.id, scene: this.mode.currentScene(), clock: this.clock.state() } as const;
    return { ...head, state: await this.mode.capture() };
  }

  private keepingFailed(): void {
    if (this.keepingWarned) return;
    this.keepingWarned = true;
    this.toast('This browser could not keep your scene; save it to a file (⌘S)');
  }

  private async share(): Promise<void> {
    if (!this.mode) return;
    const route = { mode: this.mode.id, scene: this.mode.currentScene() };
    const hash = routeHash({ ...route, state: await encodeState(this.mode.serialize()) });
    this.setHash(hash);
    const url = location.href;
    try {
      await navigator.clipboard.writeText(url);
      this.toast('Share link copied: it holds the setup and starts from the beginning');
    } catch {
      this.toast('The share link is in the address bar: it holds the setup and starts from the beginning');
    }
  }

  private async save(): Promise<void> {
    const snap = await this.snapshot().catch(() => null);
    if (!snap) {
      this.toast('Could not save: the GPU did not answer');
      return;
    }
    const blob = new Blob([toFile(snap)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `fieldwork-${snap.mode}-${snap.scene}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    this.toast('Saved, exactly as it is now');
  }

  private load(): void {
    const input = h('input', { type: 'file', accept: 'application/json,.json' }) as HTMLInputElement;
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const snap = fromFile(await file.text());
        if (snap.mode !== this.mode?.id) {
          this.toast(`This file is a ${snap.mode} scene; open that mode first`);
          return;
        }
        if (snap.scene !== this.mode.currentScene()) this.switchScene(snap.scene);
        await this.replace(`Load ${file.name}`, (m) => this.resume(m, snap));
        this.toast(`Loaded ${file.name}`);
      } catch (err) {
        this.toast(`Could not load: ${(err as Error).message}`);
      }
    };
    input.click();
  }

  toast(message: string, kind = message): void {
    const t = h('div.toast.panel', { 'data-kind': kind }, message);
    const others = [...this.toastHost.children] as HTMLElement[];
    for (const o of others) if (o.dataset.kind === kind) o.remove();
    this.toastHost.append(t);
    while (this.toastHost.children.length > MAX_TOASTS) this.toastHost.firstElementChild!.remove();
    // long enough to read it: about 18 characters a second, after a moment to notice it
    setTimeout(() => t.remove(), Math.min(7000, Math.max(2600, 1000 + 55 * message.length)));
  }

  // ------------------------------------------------------------------ keyboard
  private onKey(e: KeyboardEvent): void {
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA') return;
    const mod = e.metaKey || e.ctrlKey;
    if (this.learn.isOpen) {
      this.learn.onKey(e);
      return;
    }
    const film = this.state === 'mode' && this.mode?.intro?.playing.peek() ? this.mode.intro : null;
    if (film) {
      if (mod) {
        // the shortcuts of the scene wait, and the browser is not to take them for its own (save the page, open a file)
        if (/^[sozyd]$/i.test(e.key)) e.preventDefault();
      } else if (film.onKey(e)) e.preventDefault();
      else if (e.key === 'm' || e.key === 'M' || e.key === 'Home') this.goHome();
      return;
    }
    if (e.key === '?') {
      this.ui.toggleShortcuts();
      return;
    }
    if (e.key === 'h' || e.key === 'H') {
      if (!mod) this.uiRoot.classList.toggle('collapsed');
      return;
    }
    if (this.state === 'home' && !mod && (e.key === 'l' || e.key === 'L')) this.openLearn();
    if (this.state !== 'mode' || !this.mode) return;
    const m = this.mode;
    if (m.onKey?.(e)) {
      e.preventDefault();
      return;
    }
    const c = this.clock;
    const k = e.key;
    if (mod && (k === 'z' || k === 'Z')) {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
    } else if (mod && k === 'y') {
      e.preventDefault();
      this.redo();
    } else if (mod && (k === 'd' || k === 'D')) {
      e.preventDefault();
      m.edit('duplicate');
    } else if (mod && (k === 's' || k === 'S')) {
      e.preventDefault();
      void this.save();
    } else if (mod && (k === 'o' || k === 'O')) {
      e.preventDefault();
      this.load();
    } else if (mod) {
      return;
    } else if (k === ' ') {
      e.preventDefault();
      c.paused.value = !c.paused.value;
    } else if (k === '.') {
      c.reverse.value = false;
      c.singleStep();
    } else if (k === ',') {
      if (m.time().reversible) {
        c.reverse.value = true;
        c.singleStep();
      }
    } else if (k === 'b' || k === 'B') {
      if (m.time().reversible) c.reverse.value = !c.reverse.value;
      else this.toast(`Not reversible: ${m.time().reverseNote}`);
    } else if (k === '[') {
      c.speedIndex.value = Math.max(0, c.speedIndex.value - 1);
    } else if (k === ']') {
      c.speedIndex.value = Math.min(SPEEDS.length - 1, c.speedIndex.value + 1);
    } else if (k === 'r' || k === 'R') {
      this.resetSim();
    } else if (k === 'Delete' || k === 'Backspace') {
      m.edit('delete');
    } else if (k === 'Escape') {
      // one thing at a time: what lies on top goes first
      if (!this.ui.closeShortcuts()) m.edit('deselect');
    } else if (k === 'i' || k === 'I') {
      this.ui.toggleInfo();
    } else if (k === 'g' || k === 'G') {
      this.ui.toggleGuide();
    } else if (k === 'f' || k === 'F') {
      this.ui.toggleFormula();
    } else if (k === 'p' || k === 'P') {
      this.ui.toggleProbe();
    } else if (k === 'l' || k === 'L') {
      void this.share();
    } else if (k === 'm' || k === 'M' || k === 'Home') {
      this.goHome();
    } else if (/^[1-9]$/.test(k)) {
      this.ui.placeByIndex(Number(k));
    }
  }

  // ------------------------------------------------------------------ loop
  private frame(now: number): void {
    const realDt = Math.max(0, (now - this.last) / 1000);
    this.quality.frame(now - this.last);
    this.last = now;
    const m = this.mode;
    let alpha = 0;
    if (m?.intro?.playing.peek() && this.state !== 'home') {
      // the scene waits, its clock too
      if (this.state === 'mode') m.intro.advance(realDt);
      m.render(0);
    } else if (m && this.state !== 'home') {
      const t = m.time();
      const { steps, alpha: part } = this.clock.advance(realDt, t.stepsPerSecond, t.reversible, t.maxStepsPerFrame);
      const n = Math.abs(steps);
      const dt = Math.sign(steps) * t.dt;
      for (let i = 0; i < n; i++) m.step(dt);
      alpha = part;
      m.render(alpha);
      if (n > 0) this.keeper.ran(now);
      this.keeper.tick(now);
    }
    if (this.state !== 'mode') {
      this.home.update(realDt, now / 1000);
      // landed just now: the scene was drawn for the portal, which is gone, so it is drawn again, on the screen
      if ((this.state as AppState) === 'mode') m?.render(alpha);
      else this.home.render();
      // the scene's labels are HTML above the canvas: show them only where the portal shows the scene
      const seen = this.home.portalWindow();
      this.overlay.style.clipPath = seen?.clip ?? '';
      this.overlay.style.opacity = seen ? String(seen.opacity) : '';
    }
    if (this.state === 'mode') this.ui.tick(now);
  }

  // ------------------------------------------------------------------ test hooks
  private exposeDebug(): void {
    (window as unknown as { __fieldwork: unknown }).__fieldwork = {
      memory: () => gpuMemory(this.renderer),
      /** Test only: what a driver reset does to the page. */
      loseDevice: () => this.device.destroy(),
      state: () => this.state,
      mode: () => this.mode?.id ?? null,
      modes: () => MODES.map((x) => ({ id: x.id, built: x.built })),
      enter: (id: ModeId) => this.enterMode(id),
      home: () => this.goHome(),
      scene: () => this.mode?.currentScene() ?? null,
      setScene: (id: string) => this.switchScene(id),
      preset: (id: string) => {
        this.mode?.loadPreset(id);
        this.commit(`Preset ${id}`);
      },
      challenge: (id: string | null) => this.mode?.startChallenge(id),
      challengeStatus: () => {
        const s = this.mode?.challengeStatus();
        return s ? { active: s.active, passed: [...s.passed], progress: s.progress } : null;
      },
      capture: () => this.mode?.capture(),
      serialize: () => this.mode?.serialize(),
      deserialize: (s: unknown) => {
        this.mode?.deserialize(s);
        this.commit('Load');
        this.ui.rebuild();
      },
      diagnostics: () => this.mode?.diagnostics() ?? [],
      ui: {
        info: (b?: boolean) => this.ui.toggleInfo(b),
        formula: (b?: boolean) => this.ui.toggleFormula(b),
        collapse: (b: boolean) => this.uiRoot.classList.toggle('collapsed', b),
      },
      clock: this.clock,
      intro: {
        playing: () => this.mode?.intro?.playing.peek() ?? false,
        play: () => this.mode?.intro?.play(),
        seek: (seconds: number) => this.mode?.intro?.seek(seconds),
        end: () => this.mode?.intro?.end(),
      },
      /** Nothing pending: no queued steps, and the mode has no unfinished work (see `Mode.settled`). */
      settled: () => this.mode !== null && this.clock.pendingSteps === 0 && (this.mode?.settled?.() ?? true),
      quality: (p: QualityPreset) => this.quality.setPreset(p),
      camera: (position: [number, number, number], target: [number, number, number]) => this.mode?.setCamera?.(position, target),
    };
  }
}
