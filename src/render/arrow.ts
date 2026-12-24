import * as THREE from 'three/webgpu';

const UP = new THREE.Vector3(0, 1, 0);

/** A solid arrow in one colour. Its head gets shorter with a very short arrow. */
export class SolidArrow {
  readonly object = new THREE.Group();
  readonly material: THREE.MeshStandardMaterial;
  private readonly shaft: THREE.Mesh;
  private readonly head: THREE.Mesh;
  private readonly d = new THREE.Vector3();
  private hidden: THREE.MeshStandardMaterial | null = null;

  constructor(color: string, private readonly radius: number) {
    this.material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.45, roughness: 0.5, transparent: true });
    this.shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 1, 20).translate(0, 0.5, 0), this.material);
    this.head = new THREE.Mesh(new THREE.ConeGeometry(2.6 * radius, 6 * radius, 24).translate(0, -3 * radius, 0), this.material);
    this.object.add(this.shaft, this.head);
  }

  /** From the origin to `tip`. */
  set(tip: THREE.Vector3, opacity = 1): void {
    this.between(null, tip, opacity);
  }

  between(from: THREE.Vector3 | null, to: THREE.Vector3, opacity = 1): void {
    this.d.copy(to);
    if (from) this.d.sub(from);
    const l = this.d.length();
    this.object.visible = l > 1e-3 * this.radius && opacity > 0;
    if (!this.object.visible) return;
    if (from) this.object.position.copy(from);
    else this.object.position.set(0, 0, 0);
    this.object.quaternion.setFromUnitVectors(UP, this.d.divideScalar(l));
    const head = Math.min(6 * this.radius, 0.6 * l);
    this.head.scale.setScalar(head / (6 * this.radius));
    this.head.position.set(0, l, 0);
    this.shaft.scale.set(1, l - head, 1);
    this.material.opacity = opacity;
    if (this.hidden) this.hidden.opacity = 0.3 * opacity;
  }

  color(c: THREE.Color): void {
    this.material.color.copy(c);
    this.material.emissive.copy(c);
    this.hidden?.color.copy(c);
    this.hidden?.emissive.copy(c);
  }

  /** What lies in the ground or behind something is seen faintly instead of not at all. */
  through(): void {
    this.hidden = this.material.clone();
    this.hidden.depthFunc = THREE.GreaterDepth;
    this.hidden.depthWrite = false;
    for (const m of [this.shaft, this.head]) m.add(new THREE.Mesh(m.geometry, this.hidden));
  }

  /** For a white arrow, which would glare sooner than a coloured one. */
  pale(): void {
    this.material.color.multiplyScalar(0.72);
    this.material.emissiveIntensity = 0.1;
  }

  dispose(): void {
    this.shaft.geometry.dispose();
    this.head.geometry.dispose();
    this.material.dispose();
    this.hidden?.dispose();
  }
}
