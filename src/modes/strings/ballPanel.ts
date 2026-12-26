/** The frame of the ball of directions: the ball itself is drawn on the canvas behind it. Dragging on it draws a line of directions. */
import * as THREE from 'three/webgpu';
import { h } from '../../ui/dom';

const SIDE = 296;
const HEIGHT = 270;
/** Radius of the ball, CSS pixels. */
const R = 112;

export class BallPanel {
  readonly root: HTMLElement;
  private readonly area = h('div.ball-area', { style: `height:${HEIGHT}px` });
  private readonly read = h('div.st-read.mono');
  private pointer: number | null = null;

  /** A line being drawn, as places in the picture with the rim of the ball at distance 1, up is +y. `end`: `kept` is false if it was dropped on the way. */
  constructor(overlay: HTMLElement, private readonly on: { begin(at: THREE.Vector2): void; draw(at: THREE.Vector2): void; end(kept: boolean): void }) {
    this.root = h('div.panel.flat-view.ball-view.ui-region', { style: `width:${SIDE + 2}px` }, h('div.panel-head', {}, h('span.label', {}, 'Velocities of the string')), this.area, this.read);
    overlay.append(this.root);
    const at = (e: PointerEvent): THREE.Vector2 => {
      const c = this.area.getBoundingClientRect();
      return new THREE.Vector2((e.clientX - c.left - c.width / 2) / R, -(e.clientY - c.top - c.height / 2) / R);
    };
    this.area.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (e.button !== 0 || this.pointer !== null || at(e).length() > 1.12) return;
      this.pointer = e.pointerId;
      this.area.setPointerCapture(e.pointerId);
      on.begin(at(e));
    });
    this.area.addEventListener('pointermove', (e) => {
      if (this.pointer === e.pointerId) for (const x of e.getCoalescedEvents?.() ?? [e]) on.draw(at(x));
      else this.area.style.cursor = at(e).length() < 1.12 ? 'crosshair' : '';
    });
    const end = (kept: boolean) => (e: PointerEvent): void => {
      if (this.pointer !== e.pointerId) return;
      this.pointer = null;
      on.end(kept);
    };
    this.area.addEventListener('pointerup', end(true));
    this.area.addEventListener('pointercancel', end(false));
  }

  /** Drops the line that is being drawn. */
  cancel(): void {
    if (this.pointer === null) return;
    this.area.releasePointerCapture(this.pointer);
    this.pointer = null;
    this.on.end(false);
  }

  /** Where the ball is on the canvas, or null while the frame is hidden. */
  place(canvas: HTMLElement): { x: number; y: number; r: number } | null {
    const c = this.area.getBoundingClientRect();
    if (c.width === 0) return null;
    const o = canvas.getBoundingClientRect();
    return { x: c.left - o.left + c.width / 2, y: c.top - o.top + c.height / 2, r: R };
  }

  /** The numbers below the ball. */
  numbers(...parts: string[]): void {
    const html = parts.map((p) => `<span>${p}</span>`).join('');
    if (this.read.innerHTML !== html) this.read.innerHTML = html;
  }

  set visible(v: boolean) {
    this.root.style.display = v ? '' : 'none';
  }

  dispose(): void {
    this.root.remove();
  }
}
