import type * as THREE from 'three/webgpu';
import type { Signal } from '../ui/signals';
import type { ColormapKind } from '../render/colormaps';
import type { Post } from '../render/post';
import type { ResourceTracker } from '../app/resources';
import type { QualityState } from '../app/quality';

export type ModeId = 'vectors' | 'matrices' | 'tensors' | 'relativity' | 'quantum' | 'strings';

/** Honesty badge carried by every scene. */
export type Badge = 'EXACT' | 'NUMERICAL' | 'APPROXIMATION' | 'ILLUSTRATION';

export interface SceneInfo {
  id: string;
  title: string;
}

/** One tunable number. Values are read and written in the units shown in the UI. */
export interface ParamSpec {
  id: string;
  label: string;
  /** TeX symbol, e.g. `q_1`. */
  symbol: string;
  /** Unit shown in the UI (SI where a real scale makes sense). */
  unit: string;
  min: number;
  max: number;
  step?: number;
  scale?: 'linear' | 'log';
  /** Significant digits, 3 if left out. */
  digits?: number | ((value: number) => number);
  get(): number;
  set(v: number): void;
  /** For constants of nature: the value in our universe, in displayed units. */
  ourValue?: number;
  hint?: string;
}

export interface ToggleSpec {
  id: string;
  label: string;
  get(): boolean;
  set(v: boolean): void;
  hint?: string;
}

export interface ChoiceSpec {
  id: string;
  label: string;
  options: { value: string; label: string }[];
  get(): string;
  set(v: string): void;
  hint?: string;
}

/** A 3 × 3 matrix edited in place: type into a cell, drag it sideways, or use the arrow keys. */
export interface MatrixSpec {
  id: string;
  label: string;
  /**
   * The nine entries, row by row. `min` and `max` bound dragging and arrow keys only; a typed number is
   * passed to `set` as it is (NaN if it is not a number), and the mode accepts or refuses it.
   */
  entries: ParamSpec[];
  /** Header and colour of each column. */
  columns: { label: string; color: string }[];
}

/** A one-shot button in a group. The mode records its own undo step. */
export interface ActionSpec {
  id: string;
  label: string;
  hint?: string;
  run(): void;
}

/** A table of counters: a press adds one, the small minus takes one away. */
export interface CounterSpec {
  id: string;
  label: string;
  rows: string[];
  /** Neighbours with the same `group` share a heading. */
  columns: { label: string; group: string; color: string }[];
  /** What a field stands for, for its tooltip and for screen readers. */
  describe(row: number, column: number): string;
  /** Null: this field cannot be used now. */
  get(row: number, column: number): number | null;
  /** False if nothing has changed. */
  add(row: number, column: number, by: 1 | -1): boolean;
}

export interface ParamGroup {
  id: string;
  title: string;
  params: ParamSpec[];
  counters?: CounterSpec[];
  matrices?: MatrixSpec[];
  actions?: ActionSpec[];
  toggles?: ToggleSpec[];
  choices?: ChoiceSpec[];
  /** Constants of nature, shown in the "What if?" panel. */
  whatIf?: boolean;
  /** Optional one-line note under the group title. */
  note?: string;
}

export interface FormulaSpec {
  id: string;
  title: string;
  /**
   * TeX source. Mark hoverable terms with `\htmlData{term=ID}{…}` and draggable live
   * numbers with `\htmlData{param=ID}{…}` (ID of a ParamSpec from controls()).
   */
  tex(): string;
  /** Short explanation per term id, shown while hovering it. */
  terms?: Record<string, string>;
}

export interface InfoContent {
  title: string;
  badge: Badge;
  /** For NUMERICAL: the method; for APPROXIMATION: what is neglected; etc. */
  badgeDetail: string;
  /** Three depth levels. Text with inline `$TeX$` and display `$$TeX$$`; blank lines split paragraphs. */
  levels: { intuition: string; equation: string; derivation: string };
  /** Exaggerated scales, false colours, softening, absorbing boundaries, units. */
  notes: string[];
}

export interface LegendSpec {
  id: string;
  title: string;
  kind: ColormapKind | 'swatches';
  min?: number;
  max?: number;
  unit?: string;
  scale?: 'linear' | 'log' | 'asinh';
  /** Fraction of the colour map where the bar starts (lines on black start above the darkest end). */
  from?: number;
  /** For kind 'swatches': discrete meanings. */
  swatches?: { color: string; label: string }[];
}

/** A live conserved quantity or check, with its drift. */
export interface Diagnostic {
  id: string;
  label: string;
  value: string;
  /** Measured drift or error (already scaled as `driftKind` says). */
  drift?: number;
  limit?: number;
  driftKind?: 'relative' | 'absolute';
  detail?: string;
}

export interface ProbeReading {
  title?: string;
  rows: { label: string; value: string }[];
}

export interface PaletteItem {
  id: string;
  label: string;
  /** Inline SVG markup, 24×24 viewBox. */
  glyph: string;
  hint: string;
}

/** What the pointer does in the scene, chosen in the left bar, or something the bar does at once (`action`). */
export interface ToolSpec {
  id: string;
  label: string;
  /** Inline SVG markup, 24×24 viewBox. */
  glyph: string;
  hint: string;
  action?: boolean;
}

export interface PresetSpec {
  id: string;
  title: string;
  description: string;
}

export interface ChallengeSpec {
  id: string;
  title: string;
  goal: string;
  hint: string;
}

/** Things a user can do that tick a step of the "how to use" guide. */
export type GuideAction =
  | 'look'
  | 'charge'
  | 'particle'
  | 'move'
  | 'slider'
  | 'number'
  | 'reverse'
  | 'tip'
  | 'reset'
  | 'reading'
  | 'object'
  | 'launch'
  | 'paint'
  | 'measure'
  | 'repeat'
  | 'fly'
  | 'view'
  | 'drop'
  | 'cut'
  | 'axes'
  | 'build'
  | 'poke'
  | 'walk'
  | 'open';

export interface GuideStep {
  id: string;
  /** Any of these ticks the step. */
  on: GuideAction[];
  title: string;
  /** One or two short sentences. `[R]` is drawn as a key. */
  text: string;
}

export interface ChallengeStatus {
  active: string | null;
  passed: Set<string>;
  /** Live progress text for the active challenge, judged by the simulation. */
  progress: string;
}

export interface TimeInfo {
  /** Fixed step in natural units. */
  dt: number;
  /** Steps per real second at 1× speed. */
  stepsPerSecond: number;
  /** Most steps in one frame, for steps that cost a lot; beyond it the scene runs slower than asked for. Single steps are never dropped. */
  maxStepsPerFrame?: number;
  reversible: boolean;
  reverseNote: string;
  formatTime(t: number): string;
}

/** Toast for a save whose running state does not fit its setup. */
export const RUN_UNREADABLE = 'The running state in this save could not be read; it starts from the beginning';

export interface ModeContext {
  renderer: THREE.WebGPURenderer;
  canvas: HTMLCanvasElement;
  post: Post;
  resources: ResourceTracker;
  quality: Signal<QualityState>;
  /** DOM layer above the canvas for labels that belong to the scene. */
  overlay: HTMLElement;
  /** Record an undo step after the user changed something. */
  commit(label: string): void;
  /** A short message. One of the same `kind` takes the place of the last one. */
  toast(message: string, kind?: string): void;
  /** Tell the "how to use" guide what the user just did. */
  did(action: GuideAction): void;
  /** True while the clock runs backwards. */
  backwards(): boolean;
  /** True while UI elements (sliders, formula drags) own the pointer. */
  uiBusy(): boolean;
}

/** A film that introduces a whole mode. While it plays there is nothing else: the app holds the clock of the scene, hides the panels and passes the keys on. */
export interface ModeIntro {
  readonly playing: Signal<boolean>;
  /** From the beginning. */
  play(): void;
  /** So many seconds have passed. The app calls this once the mode is there, not while it is still on its way through the portal. */
  advance(seconds: number): void;
  /** Leave it, before its end or at it. */
  end(): void;
  onKey(e: KeyboardEvent): boolean;
  /** Test hook: the picture of this moment, held. */
  seek(seconds: number): void;
}

export interface Mode {
  readonly id: ModeId;
  readonly title: string;
  readonly scenes: SceneInfo[];
  /** What has to be said about the whole mode, one sentence. It stands below the playback bar all the time, also while the panels are hidden. */
  readonly note?: string;
  /** Plays by itself on the first visit, unless one comes for a certain scene (a link, an example of Learn). `render` draws it while it plays. */
  readonly intro?: ModeIntro;
  /** Bumped when controls, palette or selection change structure, so the UI rebuilds. */
  readonly version: Signal<number>;

  init(ctx: ModeContext, sceneId: string): void;
  step(dt: number): void;
  render(alpha: number): void;
  controls(): ParamGroup[];
  formulas(): FormulaSpec[];
  challenges(): ChallengeSpec[];
  dispose(): void;

  currentScene(): string;
  setScene(sceneId: string): void;
  time(): TimeInfo;
  simTime(): number;
  info(): InfoContent;
  legends(): LegendSpec[];
  diagnostics(): Diagnostic[];
  probe(clientX: number, clientY: number): ProbeReading | null;
  palette(): PaletteItem[];
  place(itemId: string, clientX: number, clientY: number): void;
  /** Instead of a palette: the left bar offers these, `setTool` picks one or runs an action. */
  tools?(): ToolSpec[];
  tool?(): string;
  setTool?(id: string): void;
  /** Keys of this scene that no tool names, for the shortcuts card: [keys, what they do]. */
  shortcuts?(): [string, string][];
  presets(): PresetSpec[];
  /** The scene a preset belongs to, for modes with several scenes (a Learn page names only the preset). */
  sceneOf?(presetId: string): string | null;
  /** The "how to use" steps, in the order they are suggested. */
  guide(): GuideStep[];
  loadPreset(id: string): void;
  /** The scene and the camera the mode opens with. */
  startFresh(): void;
  /** The setup: what the user built and chose. For undo and share links, so it is small and JSON as it is. */
  serialize(): unknown;
  /**
   * The setup plus `run` (the running state, GPU state included) and `camera`: a save that continues exactly from this
   * moment. May hold typed arrays and NaN (`src/app/sceneFile.ts` writes them). Everything is read during the call; only
   * copies from the GPU are waited for, so it is safe to step on or to dispose the mode meanwhile.
   */
  capture(): Promise<unknown>;
  /** Load a setup or a capture. Throws if it is neither; a damaged `run` alone falls back to the setup, with a toast. */
  deserialize(state: unknown): void;
  reset(): void;
  highlight(termId: string | null): void;
  challengeStatus(): ChallengeStatus;
  startChallenge(id: string | null): void;
  edit(command: 'delete' | 'duplicate' | 'deselect'): void;
  resize(width: number, height: number): void;
  /** Mode-specific keys; return true if handled. */
  onKey?(e: KeyboardEvent): boolean;
  /**
   * True when no work the mode has started is still pending (worker replies, throttled updates,
   * queued GPU steps), so the next frame shows the final picture of the current state. Read-only;
   * used by the end-to-end tests instead of waiting for screenshots to stop changing.
   */
  settled?(): boolean;
  /**
   * Test hook: put the camera at `position` looking at `target` (world units), closer than the
   * orbit controls normally allow. Used by the end-to-end screenshots to look at a scene up close.
   */
  setCamera?(position: [number, number, number], target: [number, number, number]): void;
}
