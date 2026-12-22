import * as THREE from 'three/webgpu';

/** DOM labels pinned to 3D points, drawn above the canvas. */
export class LabelLayer {
  private labels = new Map<string, { el: HTMLElement; pos: THREE.Vector3; visible: boolean; offsetY: number }>();
  private v = new THREE.Vector3();

  constructor(private host: HTMLElement) {}

  set(id: string, pos: THREE.Vector3 | [number, number, number], html: string, opts: { offsetY?: number; className?: string } = {}): void {
    let l = this.labels.get(id);
    if (!l) {
      const el = document.createElement('div');
      el.className = `scene-label ${opts.className ?? ''}`;
      this.host.append(el);
      l = { el, pos: new THREE.Vector3(), visible: true, offsetY: opts.offsetY ?? 0 };
      this.labels.set(id, l);
    }
    if (Array.isArray(pos)) l.pos.set(pos[0], pos[1], pos[2]);
    else l.pos.copy(pos);
    l.offsetY = opts.offsetY ?? l.offsetY;
    if (l.el.innerHTML !== html) l.el.innerHTML = html;
    l.visible = true;
  }

  hide(id: string): void {
    const l = this.labels.get(id);
    if (l) l.visible = false;
  }

  /** Remove labels whose ids are not in `keep`. */
  prune(keep: Set<string>): void {
    for (const [id, l] of this.labels) {
      if (!keep.has(id)) {
        l.el.remove();
        this.labels.delete(id);
      }
    }
  }

  update(camera: THREE.Camera, width: number, height: number): void {
    for (const l of this.labels.values()) {
      this.v.copy(l.pos).project(camera);
      const on = l.visible && this.v.z < 1 && Math.abs(this.v.x) < 1.1 && Math.abs(this.v.y) < 1.1;
      l.el.style.display = on ? '' : 'none';
      if (!on) continue;
      const x = ((this.v.x + 1) / 2) * width;
      const y = ((1 - this.v.y) / 2) * height + l.offsetY;
      l.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    }
  }

  dispose(): void {
    for (const l of this.labels.values()) l.el.remove();
    this.labels.clear();
  }
}
