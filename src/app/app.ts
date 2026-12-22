import * as THREE from 'three/webgpu';
import type { Mode, ModeContext, ModeId } from '../modes/mode';
import { MODES, modeEntry } from '../modes/registry';
import { Home } from '../modes/home/home';
import { gpuMemory } from '../render/gpuMemory';
import { Post } from '../render/post';
import { ModeUI } from '../ui/modeUI';
import { Learn } from '../ui/learn';
import { START_CHAPTER } from '../modes/home/learn';
import { h } from '../ui/dom';
import { QualityManager, type QualityPreset } from './quality';
import { ResourceTracker } from './resources';
import { SimClock, SPEEDS } from './clock';
import { History } from './history';
import { parseRoute, routeHash, encodeState, decodeState } from './router';

type AppState = 'home' | 'flying-in' | 'mode' | 'flying-out';

interface SavedScene {
  app: 'fieldwork';
  version: 1;
  mode: ModeId;
  scene: string;
  state: unknown;
}

const hasScene = (mode: Mode, id: string): boolean => mode.scenes.some((s) => s.id === id);

/** Owns the renderer, the loop, the active mode and the transitions between modes and home. */
export class App {
  readonly canvas: HTMLCanvasElement;
  readonly quality = new QualityManager('auto');
  readonly clock = new SimClock();
  private history = new History();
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
    await renderer.init();
    // Refused a device, three.js silently falls back to WebGL2, which cannot run the compute shaders.
    if (!(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend) return null;
    return new App(renderer);
  }

  private constructor(readonly renderer: THREE.WebGPURenderer) {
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
      undo: () => this.undo(),
      redo: () => this.redo(),
      canUndo: () => this.history.canUndo,
      canRedo: () => this.history.canRedo,
      share: () => void this.share(),
      save: () => this.save(),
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
      // A link can decode to valid JSON that is still not a scene of this mode; deserialize then
      // throws, and inside this async handler that would be an unhandled rejection.
      if (state) {
        try {
          this.applyState(state);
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
      toast: (m) => this.toast(m),
      did: (a) => this.ui.did(a),
      uiBusy: () => this.uiBusy,
    };
    mode.init(ctx, scene !== null && hasScene(mode, scene) ? scene : mode.scenes[0]!.id);
    mode.resize(this.width, this.height);
    if (preset !== null) mode.loadPreset(preset);
    if (state) {
      try {
        mode.deserialize(state);
      } catch {
        this.toast('The shared scene could not be loaded; showing the default scene');
      }
    }
    this.history.reset(mode.serialize());
    this.clock.reset();
    this.clock.paused.value = false;
    this.clock.reverse.value = false;
    this.clock.speedIndex.value = SPEEDS.indexOf(1);
    return mode;
  }

  private startModeDirect(id: ModeId, scene: string | null, state: unknown): void {
    const mode = this.createMode(id, scene, state);
    if (!mode) return;
    this.mode = mode;
    this.state = 'mode';
    this.home.hide();
    this.home.coverPortal(id);
    this.ui.attach(mode);
    this.setHash(routeHash({ mode: id, scene: mode.currentScene(), state: null }));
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
    this.setHash(routeHash({ mode: id, scene: mode.currentScene(), state: null }));
  }

  goHome(updateHash = true): void {
    if (this.state !== 'mode' || !this.mode) return;
    const mode = this.mode;
    this.ui.detach();
    this.state = 'flying-out';
    const { width, height } = this.modePost.size;
    this.portalTarget = new THREE.RenderTarget(width, height, { type: THREE.HalfFloatType, samples: 4 });
    this.modePost.redirect = this.portalTarget;
    this.home.show();
    this.home.flyOut(mode.id, this.portalTarget.texture, () => {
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
    this.mode.setScene(id);
    this.history.reset(this.mode.serialize());
    this.clock.reset();
    this.ui.attach(this.mode);
    this.setHash(routeHash({ mode: this.mode.id, scene: id, state: null }));
  }

  // ------------------------------------------------------------------ history & persistence
  private commit(label: string): void {
    if (this.mode) this.history.commit(label, this.mode.serialize());
  }

  private applyState(state: unknown): void {
    if (!this.mode) return;
    this.mode.deserialize(state);
    this.history.commit('Load', this.mode.serialize());
    this.ui.rebuild();
  }

  private undo(): void {
    const s = this.history.undo();
    if (s && this.mode) {
      this.mode.deserialize(s.state);
      this.toast(`Undo: ${s.label}`);
    }
  }

  private redo(): void {
    const s = this.history.redo();
    if (s && this.mode) {
      this.mode.deserialize(s.state);
      this.toast(`Redo: ${s.label}`);
    }
  }

  private resetSim(): void {
    this.mode?.reset();
    this.ui.did('reset');
    this.clock.reset();
  }

  private snapshot(): SavedScene | null {
    if (!this.mode) return null;
    return { app: 'fieldwork', version: 1, mode: this.mode.id, scene: this.mode.currentScene(), state: this.mode.serialize() };
  }

  private async share(): Promise<void> {
    const snap = this.snapshot();
    if (!snap) return;
    const encoded = await encodeState(snap.state);
    const hash = routeHash({ mode: snap.mode, scene: snap.scene, state: encoded });
    this.setHash(hash);
    const url = location.href;
    try {
      await navigator.clipboard.writeText(url);
      this.toast('Share link copied to the clipboard');
    } catch {
      this.toast('Share link is in the address bar');
    }
  }

  private save(): void {
    const snap = this.snapshot();
    if (!snap) return;
    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `fieldwork-${snap.mode}-${snap.scene}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    this.toast('Scene saved as JSON');
  }

  private load(): void {
    const input = h('input', { type: 'file', accept: 'application/json,.json' }) as HTMLInputElement;
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const snap = JSON.parse(await file.text()) as SavedScene;
        if (snap.app !== 'fieldwork' || !snap.mode) throw new Error('not a FIELDWORK scene');
        if (snap.mode !== this.mode?.id) {
          this.toast(`This file is a ${snap.mode} scene; open that mode first`);
          return;
        }
        if (snap.scene !== this.mode.currentScene()) this.switchScene(snap.scene);
        this.applyState(snap.state);
        this.toast(`Loaded ${file.name}`);
      } catch (err) {
        this.toast(`Could not load: ${(err as Error).message}`);
      }
    };
    input.click();
  }

  toast(message: string): void {
    const t = h('div.toast.panel', {}, message);
    this.toastHost.append(t);
    setTimeout(() => t.remove(), 2600);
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
      this.save();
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
      this.ui.toggleShortcuts(false);
      m.edit('deselect');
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
    if (m && this.state !== 'home') {
      const t = m.time();
      const { steps, alpha } = this.clock.advance(realDt, t.stepsPerSecond, t.reversible);
      const n = Math.abs(steps);
      const dt = Math.sign(steps) * t.dt;
      for (let i = 0; i < n; i++) m.step(dt);
      m.render(alpha);
    }
    if (this.state !== 'mode') {
      this.home.update(realDt, now / 1000);
      this.home.render();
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
      serialize: () => this.mode?.serialize(),
      deserialize: (s: unknown) => this.applyState(s),
      diagnostics: () => this.mode?.diagnostics() ?? [],
      ui: {
        info: (b?: boolean) => this.ui.toggleInfo(b),
        formula: (b?: boolean) => this.ui.toggleFormula(b),
        collapse: (b: boolean) => this.uiRoot.classList.toggle('collapsed', b),
      },
      clock: this.clock,
      /** Nothing pending: no queued steps, and the mode has no unfinished work (see `Mode.settled`). */
      settled: () => this.state === 'mode' && this.clock.pendingSteps === 0 && (this.mode?.settled?.() ?? true),
      quality: (p: QualityPreset) => this.quality.setPreset(p),
      camera: (position: [number, number, number], target: [number, number, number]) => this.mode?.setCamera?.(position, target),
    };
  }
}
