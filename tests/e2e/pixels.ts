/** Pixel comparison of settled scenes, shared by the "every control visibly changes the simulation" checks. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { expect, type Page } from '@playwright/test';
import { fw } from './helpers';

/** The 3D view between the formula panel (x < 460) and the right column (x > 1275), above the transport. */
export const CLIP = { x: 470, y: 50, width: 800, height: 790 };
/** A pixel counts as changed past this colour difference (of 255): well above PNG/dither noise of 1–2. */
export const PIXEL_DELTA = 24;
/**
 * A control "visibly changes" the scene when at least this fraction of the view changes. 0.1 % of
 * 632 000 px is 632 px, about a 25 × 25 px patch, or a moved line a few hundred pixels long: something a
 * person notices when comparing. The measured noise floor between identical runs must be far below it.
 */
export const MIN_CHANGED = 0.001;
/** A screenshot of the view: the PNG (for dumping) and its decoded pixels (for comparing). */
export interface Shot {
  png: Buffer;
  width: number;
  height: number;
  /** Bytes per pixel: 3 (RGB) or 4 (RGBA). */
  channels: number;
  px: Uint8Array;
}

/**
 * Decodes the PNGs Chromium's screenshots are (8 bit, RGB or RGBA, not interlaced) in Node. Decoding
 * them in the page took ~3 s per comparison (two images through the protocol, then canvas readback
 * with software rendering); this takes milliseconds. Other PNG kinds are rejected, not misread.
 */
export function decodePng(png: Buffer): Shot {
  if (png.readUInt32BE(0) !== 0x89504e47 || png.readUInt32BE(4) !== 0x0d0a1a0a) throw new Error('not a PNG');
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Buffer[] = [];
  for (let at = 8; at < png.length; ) {
    const len = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    const data = png.subarray(at + 8, at + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const [depth, colour, , , interlace] = data.subarray(8, 13);
      if (depth !== 8 || interlace !== 0 || (colour !== 2 && colour !== 6)) {
        throw new Error(`unsupported PNG: bit depth ${depth}, colour type ${colour}, interlace ${interlace}`);
      }
      channels = colour === 6 ? 4 : 3;
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length !== height * (stride + 1)) throw new Error('truncated PNG');
  const px = new Uint8Array(height * stride);
  // undo the per-row filters (PNG spec, section 9): a = left, b = up, c = up-left, same channel
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const src = y * (stride + 1) + 1;
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? px[row + x - channels]! : 0;
      const b = y > 0 ? px[row - stride + x]! : 0;
      const c = x >= channels && y > 0 ? px[row - stride + x - channels]! : 0;
      let pred: number;
      if (filter === 0) pred = 0;
      else if (filter === 1) pred = a;
      else if (filter === 2) pred = b;
      else if (filter === 3) pred = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else throw new Error(`bad PNG filter ${filter}`);
      px[row + x] = (raw[src + x]! + pred) & 255;
    }
  }
  return { png, width, height, channels, px };
}

/** Set FW_CONTROLS_DUMP to a folder to keep every compared picture (for looking at a failure). */
export function dump(name: string, shot: Shot): void {
  const dir = process.env.FW_CONTROLS_DUMP;
  if (dir) writeFileSync(join(dir, `${name.replace(/[^\w.-]+/g, '_')}.png`), shot.png);
}

export async function grab(page: Page): Promise<Shot> {
  const png = await page.screenshot({ clip: CLIP, mask: [page.locator('.scene-label'), page.locator('.probe')], animations: 'disabled' });
  return decodePng(png);
}

/** Fraction of pixels whose largest colour-channel difference exceeds PIXEL_DELTA. */
export function changed(a: Shot, b: Shot): number {
  if (a.width !== b.width || a.height !== b.height) throw new Error('compared pictures differ in size');
  const n = a.width * a.height;
  let count = 0;
  for (let i = 0; i < n; i++) {
    const ia = i * a.channels;
    const ib = i * b.channels;
    const d = Math.max(Math.abs(a.px[ia]! - b.px[ib]!), Math.abs(a.px[ia + 1]! - b.px[ib + 1]!), Math.abs(a.px[ia + 2]! - b.px[ib + 2]!));
    if (d > PIXEL_DELTA) count++;
  }
  return count / n;
}

/**
 * Wait until the app has nothing pending (steps taken, field worker answered, overlays and beam
 * updated) at two animation frames in a row, so a frame of the final state has been drawn whatever
 * the order of our callback and the app's within a frame.
 */
export async function settle(page: Page): Promise<void> {
  await fw(
    page,
    (f) =>
      new Promise<void>((resolve, reject) => {
        const t0 = performance.now();
        let calm = 0;
        const tick = (): void => {
          calm = f.settled() ? calm + 1 : 0;
          if (calm >= 2) resolve();
          else if (performance.now() - t0 > 20_000) reject(new Error('scene never settled'));
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
}

/** The picture once the scene has settled. */
export async function settled(page: Page): Promise<Shot> {
  await settle(page);
  return grab(page);
}

/**
 * Ten ArrowRight presses on the focused slider. Plain key presses, not `locator.press`: the locator
 * re-checks visibility and stability before every press, which waits for frames (~1 s per press
 * with software rendering). Focus is checked afterwards, so a press that went elsewhere fails the test.
 */
export async function nudge(page: Page, label: string, presses = 10): Promise<void> {
  const track = page.getByRole('slider', { name: label, exact: true });
  await track.focus();
  for (let i = 0; i < presses; i++) await page.keyboard.press('ArrowRight');
  await expect(track, `slider "${label}" kept the focus for all ${presses} presses`).toBeFocused();
}
