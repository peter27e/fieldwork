import type { ModeId } from '../modes/mode';
import type { ClockState } from './clock';

/** A scene outside the running app: a file on disk, or the kept scene of a mode. */
export interface SavedScene {
  app: 'fieldwork';
  /** 1: setup only. 2: `state` may also hold a running state and the camera, and there is a clock. */
  version: 1 | 2;
  mode: ModeId;
  scene: string;
  /** What the mode's `capture()` (version 1: `serialize()`) returned. */
  state: unknown;
  clock?: ClockState;
}

/** The setup in a captured state: what the mode's `serialize()` returned at that moment. */
export function setupOf(state: unknown): unknown {
  const { run: _run, camera: _camera, ...setup } = state as { run?: unknown; camera?: unknown };
  return setup;
}

/*
 * Files are JSON. Two things JSON cannot hold are written as marked objects:
 *   typed arrays   { "$bin": "f32" | "f64" | "i32", "data": base64 of the little-endian bytes }
 *   NaN, ±∞, −0    { "$num": "NaN" | "Infinity" | "-Infinity" | "-0" }
 */

type Binary = Float32Array | Float64Array | Int32Array;
const KINDS = { f32: Float32Array, f64: Float64Array, i32: Int32Array } as const;
const NUMBERS: Record<string, number> = { NaN: NaN, Infinity: Infinity, '-Infinity': -Infinity, '-0': -0 };

const damaged = (): Error => new Error('the file is damaged');

export function toFile(s: SavedScene): string {
  return JSON.stringify(encode(s), null, 2);
}

/** Throws an `Error` whose message can be shown to the user. */
export function fromFile(text: string): SavedScene {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    raw = null;
  }
  const s = raw as Partial<SavedScene> | null;
  if (typeof s !== 'object' || s?.app !== 'fieldwork' || !s.mode) throw new Error('not a FIELDWORK scene');
  if (typeof s.version === 'number' && s.version > 2) throw new Error('This file was made by a newer version of FIELDWORK');
  return decode(s) as SavedScene;
}

function encode(v: unknown): unknown {
  if (typeof v === 'number') return Number.isFinite(v) && !Object.is(v, -0) ? v : { $num: Object.is(v, -0) ? '-0' : String(v) };
  if (typeof v !== 'object' || v === null) return v;
  for (const [kind, type] of Object.entries(KINDS)) if (v instanceof type) return { $bin: kind, data: toBase64(v) };
  if (Array.isArray(v)) return v.map(encode);
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)]));
}

function decode(v: unknown): unknown {
  if (typeof v !== 'object' || v === null) return v;
  if (Array.isArray(v)) return v.map(decode);
  const o = v as Record<string, unknown>;
  if ('$num' in o) {
    if (!Object.hasOwn(NUMBERS, String(o.$num))) throw damaged();
    return NUMBERS[String(o.$num)];
  }
  if ('$bin' in o) return fromBase64(o.$bin, o.data);
  return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, decode(x)]));
}

function toBase64(a: Binary): string {
  const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let text = '';
  // in pieces: a call takes only so many arguments
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

function fromBase64(kind: unknown, data: unknown): Binary {
  const type = Object.hasOwn(KINDS, String(kind)) ? KINDS[kind as keyof typeof KINDS] : null;
  if (!type || typeof data !== 'string') throw damaged();
  let text: string;
  try {
    text = atob(data);
  } catch {
    throw damaged();
  }
  if (text.length % type.BYTES_PER_ELEMENT !== 0) throw damaged();
  return new type(Uint8Array.from(text, (c) => c.charCodeAt(0)).buffer);
}
