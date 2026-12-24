/** The second, flat view beside a scene: a canvas with a title and a line of numbers below it. */
import { h } from '../../ui/dom';

export const PANEL_SIDE = 296;
export type XY = [number, number];

export class FlatPanel {
  readonly root: HTMLElement;
  readonly g: CanvasRenderingContext2D;
  private readonly canvas: HTMLCanvasElement;
  private readonly read = h('div.st-read.mono');

  constructor(overlay: HTMLElement, title: string, readonly height: number) {
    this.canvas = h('canvas', { style: `width:${PANEL_SIDE}px;height:${height}px` }) as HTMLCanvasElement;
    this.root = h('div.panel.flat-view.ui-region', {}, h('div.panel-head', {}, h('span.label', {}, title)), this.canvas, this.read);
    overlay.append(this.root);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(PANEL_SIDE * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.g = this.canvas.getContext('2d')!;
    this.g.scale(dpr, dpr);
    this.canvas.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  clear(): void {
    this.g.clearRect(0, 0, PANEL_SIDE, this.height);
    this.g.lineCap = this.g.lineJoin = 'round';
  }

  line(points: readonly XY[], color: string, width = 1, alpha = 1, dash: number[] = []): void {
    const { g } = this;
    if (points.length < 2) return;
    g.globalAlpha = alpha;
    g.strokeStyle = color;
    g.lineWidth = width;
    g.setLineDash(dash);
    g.beginPath();
    points.forEach((p, i) => (i === 0 ? g.moveTo(...p) : g.lineTo(...p)));
    g.stroke();
    g.setLineDash([]);
    g.globalAlpha = 1;
  }

  dot(p: XY, r: number, color: string, alpha = 1): void {
    const { g } = this;
    g.globalAlpha = alpha;
    g.fillStyle = color;
    g.beginPath();
    g.arc(...p, r, 0, 2 * Math.PI);
    g.fill();
    g.globalAlpha = 1;
  }

  text(s: string, p: XY, color: string, align: CanvasTextAlign = 'left'): void {
    const { g } = this;
    g.font = '10px "IBM Plex Mono", ui-monospace, monospace';
    g.textAlign = align;
    g.lineWidth = 3;
    g.strokeStyle = '#05070b';
    g.strokeText(s, ...p);
    g.fillStyle = color;
    g.fillText(s, ...p);
  }

  /** The numbers below the picture. */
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
