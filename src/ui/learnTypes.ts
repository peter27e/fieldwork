import type { ModeId, ParamSpec } from '../modes/mode';
import type { Painter } from './demoKit';

/** A numbered dot on a picture, explained in the list below it. */
export interface LearnMarker {
  /** Position in percent of the picture's width and height. */
  x: number;
  y: number;
  title: string;
  text: string;
  /** For a picture of the whole screen: selector of the panel the dot sits on (checked by `learn.spec.ts`). */
  panel?: string;
}

export interface LearnPicture {
  src: string;
  alt: string;
  width: number;
  height: number;
  markers?: LearnMarker[];
}

/** A point of a demo, in the demo's own units, y upwards. */
export type P2 = [number, number];

/** A small goal, judged by the demo's own calculation. */
export interface DemoTask {
  id: string;
  /** Rich text, one sentence. */
  text: string;
  met(): boolean;
}

/** Something to drag. It can also be moved with the arrow keys. */
export interface DemoHandle {
  id: string;
  label: string;
  color: string;
  /** Radius of the grab ring in the demo's units; without it the ring is 17 px. */
  reach?: number;
  get(): P2;
  /** Takes any point; the demo keeps it inside its own limits. */
  set(p: P2): void;
}

/**
 * A small interactive figure on a Learn page: state plus a picture of it. It knows nothing about the page,
 * so `learnDemos.test.ts` can drive it in Node.
 */
export interface Demo {
  /** Width of the figure in the demo's units; the origin is in its middle and the height is 9/16 of it. */
  width: number;
  /** What is simplified, and the scale. Always shown. */
  note: string;
  tasks: DemoTask[];
  handles?: DemoHandle[];
  params?: ParamSpec[];
  buttons?: { id: string; label(): string; run(): void }[];
  readout(): [label: string, value: string][];
  draw(p: Painter): void;
  /** For demos that move: advance by `dt` seconds. */
  tick?(dt: number): void;
  /** Called when a task has just been met. */
  solved?(task: string): void;
}

export interface QuizQuestion {
  question: string;
  options: { text: string; right?: true; why: string }[];
}

export interface LearnPage {
  id: string;
  title: string;
  /** Prose for `renderRichText`: inline `$TeX$`, display `$$TeX$$`, `**bold**`, blank lines between paragraphs. */
  text: string;
  picture?: LearnPicture;
  /** Makes a fresh demo each time the page is opened. */
  demo?: () => Demo;
  quiz?: QuizQuestion[];
  /** The scene the page talks about, opened by a button at its end. */
  tryIt?: { preset: string; label: string };
}

export interface LearnChapter {
  /** The mode the chapter is about, or 'start' for the program itself. */
  id: ModeId | 'start';
  title: string;
  pages: LearnPage[];
}
