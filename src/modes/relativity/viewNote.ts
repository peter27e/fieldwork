import { h } from '../../ui/dom';

/** A line in the middle of the picture that says why there is nothing to see. */
export class ViewNote {
  private readonly root = h('div.view-note', { style: 'display:none' });

  constructor(overlay: HTMLElement) {
    overlay.append(this.root);
  }

  set(text: string | null): void {
    if (text !== null && this.root.textContent !== text) this.root.textContent = text;
    const display = text === null ? 'none' : '';
    if (this.root.style.display !== display) this.root.style.display = display;
  }

  dispose(): void {
    this.root.remove();
  }
}
