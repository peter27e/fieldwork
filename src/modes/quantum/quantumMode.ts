import { signal } from '../../ui/signals';
import type { Mode, ModeContext, SceneInfo } from '../mode';
import { AtomScene } from './atomScene';
import type { QuantumScene, SceneHost } from './sceneBase';
import { ATOM_PRESETS } from './sim/atomModel';
import { SPIN_PRESETS } from './sim/spinModel';
import { WAVE_PRESETS } from './sim/waveModel';
import { SpinScene } from './spinScene';
import { WaveScene } from './waveScene';

const PASSED_KEY = 'fieldwork.quantum.passed';

interface SceneEntry extends SceneInfo {
  presets: string[];
  open(host: SceneHost): QuantumScene;
}

const SCENES: SceneEntry[] = [
  { id: 'waves', title: 'Wave lab', presets: Object.keys(WAVE_PRESETS), open: (h) => new WaveScene(h) },
  { id: 'atoms', title: 'Atoms', presets: Object.keys(ATOM_PRESETS), open: (h) => new AtomScene(h) },
  { id: 'spin', title: 'Spin', presets: Object.keys(SPIN_PRESETS), open: (h) => new SpinScene(h) },
];

/** Quantum mode: several scenes, one of them open at a time. Everything but choosing the scene is the open scene's own work. */
export class QuantumMode implements Mode {
  readonly id = 'quantum' as const;
  readonly title = 'Quantum';
  readonly scenes: SceneInfo[] = SCENES.map(({ id, title }) => ({ id, title }));
  readonly version = signal(0);
  private ctx!: ModeContext;
  private open!: QuantumScene;
  private openId = '';
  private readonly passed = new Set<string>();
  private size: [number, number] = [1, 1];

  init(ctx: ModeContext, sceneId: string): void {
    this.ctx = ctx;
    try {
      for (const id of JSON.parse(localStorage.getItem(PASSED_KEY) ?? '[]') as string[]) this.passed.add(id);
    } catch {
      /* no saved progress */
    }
    this.enter(sceneId);
  }

  private enter(sceneId: string): void {
    const entry = SCENES.find((s) => s.id === sceneId) ?? SCENES[0]!;
    this.openId = entry.id;
    this.open = entry.open({
      ctx: this.ctx,
      bump: () => (this.version.value = this.version.peek() + 1),
      passed: this.passed,
      onPassed: (id, title) => this.onPassed(id, title),
    });
    this.open.resize(...this.size);
  }

  private onPassed(id: string, title: string): void {
    this.passed.add(id);
    try {
      localStorage.setItem(PASSED_KEY, JSON.stringify([...this.passed]));
    } catch {
      /* storage unavailable */
    }
    this.ctx.toast(`Challenge passed: ${title}`);
    this.version.value = this.version.peek() + 1;
  }

  currentScene(): string {
    return this.openId;
  }

  setScene(sceneId: string): void {
    if (sceneId === this.openId || !SCENES.some((s) => s.id === sceneId)) return;
    this.open.dispose();
    this.enter(sceneId);
  }

  sceneOf(presetId: string): string | null {
    return SCENES.find((s) => s.presets.includes(presetId))?.id ?? null;
  }

  resize(width: number, height: number): void {
    this.size = [width, height];
    this.open.resize(width, height);
  }

  dispose(): void {
    this.open.dispose();
  }

  step(dt: number): void { this.open.step(dt); }
  render(alpha: number): void { this.open.render(alpha); }
  controls(): ReturnType<Mode['controls']> { return this.open.controls(); }
  formulas(): ReturnType<Mode['formulas']> { return this.open.formulas(); }
  challenges(): ReturnType<Mode['challenges']> { return this.open.challenges(); }
  time(): ReturnType<Mode['time']> { return this.open.time(); }
  simTime(): number { return this.open.simTime(); }
  info(): ReturnType<Mode['info']> { return this.open.info(); }
  legends(): ReturnType<Mode['legends']> { return this.open.legends(); }
  diagnostics(): ReturnType<Mode['diagnostics']> { return this.open.diagnostics(); }
  probe(x: number, y: number): ReturnType<Mode['probe']> { return this.open.probe(x, y); }
  palette(): ReturnType<Mode['palette']> { return this.open.palette(); }
  place(itemId: string, x: number, y: number): void { this.open.place(itemId, x, y); }
  tools(): ReturnType<NonNullable<Mode['tools']>> { return this.open.tools?.() ?? []; }
  tool(): string { return this.open.tool?.() ?? ''; }
  setTool(id: string): void { this.open.setTool?.(id); }
  presets(): ReturnType<Mode['presets']> { return this.open.presets(); }
  guide(): ReturnType<Mode['guide']> { return this.open.guide(); }
  loadPreset(id: string): void { this.open.loadPreset(id); }
  startFresh(): void { this.open.startFresh(); }
  serialize(): unknown { return this.open.serialize(); }
  capture(): Promise<unknown> { return this.open.capture(); }
  deserialize(state: unknown): void { this.open.deserialize(state); }
  reset(): void { this.open.reset(); }
  highlight(termId: string | null): void { this.open.highlight(termId); }
  challengeStatus(): ReturnType<Mode['challengeStatus']> { return this.open.challengeStatus(); }
  startChallenge(id: string | null): void { this.open.startChallenge(id); }
  edit(command: 'delete' | 'duplicate' | 'deselect'): void { this.open.edit(command); }
  onKey(e: KeyboardEvent): boolean { return this.open.onKey?.(e) ?? false; }
  settled(): boolean { return this.open.settled?.() ?? true; }
  setCamera(position: [number, number, number], target: [number, number, number]): void { this.open.setCamera?.(position, target); }
}
