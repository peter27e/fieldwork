import * as THREE from 'three';
import type { ModeId } from '../mode';
import { MODES } from '../registry';
import type { Post } from '../../render/post';
import { ResourceTracker } from '../../app/resources';
import { h } from '../../ui/dom';
import { createPreview, PREVIEW_BADGES, type Preview } from './previews';

const PORTAL_R = 0.8;
const FOV = 38;
const HOME_CAM = new THREE.Vector3(0, 0, 10.5);
const FLIGHT_S = 1.35;

const PORTAL_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uPreview;
uniform sampler2D uMode;
uniform float uMix;
uniform float uHover;
uniform float uBuilt;
uniform vec2 uRes;
void main() {
  vec2 d = vUv - 0.5;
  float r = length(d) * 2.0;
  vec3 prev = texture2D(uPreview, vUv).rgb;
  float edge = smoothstep(1.0, 0.86, r);
  prev *= edge * mix(0.45, 1.0, uBuilt) * (0.85 + 0.25 * uHover);
  vec3 modeCol = texture2D(uMode, gl_FragCoord.xy / uRes).rgb;
  gl_FragColor = vec4(mix(prev, modeCol, uMix), 1.0);
}`;

interface Portal {
  id: ModeId;
  built: boolean;
  group: THREE.Group;
  disc: THREE.Mesh;
  ring: THREE.Mesh;
  ticks: THREE.LineSegments;
  mat: THREE.ShaderMaterial;
  ringMat: THREE.MeshBasicMaterial;
  tickMat: THREE.LineBasicMaterial;
  preview: Preview;
  target: THREE.WebGLRenderTarget;
  label: HTMLElement;
  hover: number;
  nudge: number;
  center: THREE.Vector3;
}

const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * The home screen: deep space with six portals, each a small live simulation of its mode.
 * Choosing one flies the camera into it; the portal turns into a window onto the full mode,
 * which then takes over the screen without a cut.
 */
export class Home {
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.02, 200);
  private res = new ResourceTracker();
  private portals: Portal[] = [];
  private raycaster = new THREE.Raycaster();
  private mouse = new THREE.Vector2(0, 0);
  private mouseActive = false;
  private hovered: Portal | null = null;
  private dom: HTMLElement;
  private width = 1;
  private height = 1;
  private flight: { portal: Portal; t: number; dir: 1 | -1; done: () => void } | null = null;
  private visible = true;
  private parallax = new THREE.Vector2();

  constructor(
    private renderer: THREE.WebGLRenderer,
    private post: Post,
    uiRoot: HTMLElement,
    private onEnter: (id: ModeId) => void,
    onLearn: () => void,
  ) {
    this.dom = h(
      'div.home-ui',
      {},
      h('div.home-title', {}, h('h1', {}, 'FIELDWORK'), h('p', {}, 'six live equations · act on them and watch them answer'), h('button.home-learn', { title: 'What this is and how to read it (L)', onclick: onLearn }, 'Learn')),
      h('div.home-foot', {}, 'hover a portal to play with it · click to fly in · L to learn · ? for shortcuts'),
    );
    uiRoot.append(this.dom);
    this.buildStars();
    this.buildPortals();
    this.camera.position.copy(HOME_CAM);
    this.camera.lookAt(0, 0, 0);
    const canvas = renderer.domElement;
    canvas.addEventListener('pointermove', (e) => {
      this.mouse.set((e.clientX / this.width) * 2 - 1, -(e.clientY / this.height) * 2 + 1);
      this.mouseActive = true;
    });
    canvas.addEventListener('pointerleave', () => {
      this.mouseActive = false;
    });
    canvas.addEventListener('click', () => {
      if (!this.visible || this.flight || !this.hovered) return;
      this.onEnter(this.hovered.id);
    });
  }

  private buildStars(): void {
    const n = 2600;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    let seed = 7;
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < n; i++) {
      const z = -20 - rnd() * 60;
      pos[i * 3] = (rnd() - 0.5) * 140;
      pos[i * 3 + 1] = (rnd() - 0.5) * 80;
      pos[i * 3 + 2] = z;
      const b = 0.15 + rnd() ** 4 * 0.9;
      const warm = rnd();
      col[i * 3] = b * (0.8 + 0.2 * warm);
      col[i * 3 + 1] = b * 0.88;
      col[i * 3 + 2] = b * (1.0 - 0.2 * warm);
    }
    const g = this.res.track(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = this.res.track(new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, depthWrite: false }));
    this.scene.add(new THREE.Points(g, m));
  }

  private buildPortals(): void {
    // A ring of six portals around the title: clockwise from the top left.
    const angles = [120, 60, 0, -60, -120, 180].map((d) => (d * Math.PI) / 180);
    const discGeo = this.res.track(new THREE.CircleGeometry(PORTAL_R, 96));
    const ringGeo = this.res.track(new THREE.RingGeometry(PORTAL_R, PORTAL_R + 0.014, 128));
    const tickPos: number[] = [];
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const r0 = PORTAL_R + 0.05;
      const r1 = r0 + (i % 6 === 0 ? 0.07 : 0.03);
      tickPos.push(Math.cos(a) * r0, Math.sin(a) * r0, 0, Math.cos(a) * r1, Math.sin(a) * r1, 0);
    }
    const tickGeo = this.res.track(new THREE.BufferGeometry());
    tickGeo.setAttribute('position', new THREE.Float32BufferAttribute(tickPos, 3));
    MODES.forEach((entry, i) => {
      const a = angles[i]!;
      const center = new THREE.Vector3(3.55 * Math.cos(a), 2.05 * Math.sin(a) + 0.15, 0);
      const target = this.res.track(new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType, samples: 4 }));
      const mat = this.res.track(
        new THREE.ShaderMaterial({
          vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: PORTAL_FRAG,
          uniforms: {
            uPreview: { value: target.texture },
            uMode: { value: target.texture },
            uMix: { value: 0 },
            uHover: { value: 0 },
            uBuilt: { value: entry.built ? 1 : 0 },
            uRes: { value: new THREE.Vector2(1, 1) },
          },
        }),
      );
      const disc = new THREE.Mesh(discGeo, mat);
      const ringMat = this.res.track(new THREE.MeshBasicMaterial({ color: 0x7ee0ff, transparent: true, depthWrite: false }));
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.z = 0.001;
      const tickMat = this.res.track(new THREE.LineBasicMaterial({ color: 0x7ee0ff, transparent: true, opacity: 0.35 }));
      const ticks = new THREE.LineSegments(tickGeo, tickMat);
      const group = new THREE.Group();
      group.add(disc, ring, ticks);
      group.position.copy(center);
      this.scene.add(group);
      const label = h(
        'div.portal-label',
        {},
        h('div.pn', {}, entry.title),
        h('div.ps', {}, entry.tagline),
        h('span', { class: `pb ${entry.built ? 'ready' : ''}`, title: PREVIEW_BADGES[entry.id] }, entry.built ? 'ENTER' : 'NOT BUILT YET · LIVE PREVIEW'),
      );
      this.dom.append(label);
      this.portals.push({
        id: entry.id,
        built: entry.built,
        group,
        disc,
        ring,
        ticks,
        mat,
        ringMat,
        tickMat,
        preview: createPreview(entry.id),
        target,
        label,
        hover: 0,
        nudge: 0,
        center,
      });
    });
  }

  resize(w: number, h: number): void {
    this.width = w;
    this.height = h;
    this.camera.aspect = w / h;
    // keep the ring of portals inside the view on narrow windows
    this.camera.fov = w / h < 1.5 ? FOV * (1.5 / (w / h)) ** 0.8 : FOV;
    this.camera.updateProjectionMatrix();
    const { width, height } = this.post.size;
    for (const p of this.portals) (p.mat.uniforms.uRes!.value as THREE.Vector2).set(width, height);
  }

  /** Camera pose in front of a portal where the disc just covers the whole screen. */
  private coverPose(p: Portal): THREE.Vector3 {
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const aspect = this.width / this.height;
    const d = (PORTAL_R / (t * Math.sqrt(1 + aspect * aspect))) * 0.97;
    return p.center.clone().add(new THREE.Vector3(0, 0, d));
  }

  flyIn(id: ModeId, modeTexture: THREE.Texture, done: () => void): void {
    const p = this.portals.find((q) => q.id === id)!;
    p.mat.uniforms.uMode!.value = modeTexture;
    this.flight = { portal: p, t: 0, dir: 1, done };
    this.dom.classList.add('flying');
    this.setLabelsOpacity(0);
  }

  flyOut(id: ModeId, modeTexture: THREE.Texture, done: () => void): void {
    const p = this.portals.find((q) => q.id === id)!;
    p.mat.uniforms.uMode!.value = modeTexture;
    p.mat.uniforms.uMix!.value = 1;
    this.flight = { portal: p, t: 1, dir: -1, done };
    this.camera.position.copy(this.coverPose(p));
    this.camera.lookAt(p.center);
  }

  /** Used when the app starts directly inside a mode (shared link). */
  coverPortal(id: ModeId): void {
    const p = this.portals.find((q) => q.id === id);
    if (p) {
      this.camera.position.copy(this.coverPose(p));
      this.camera.lookAt(p.center);
    }
  }

  nudge(id: ModeId): void {
    const p = this.portals.find((q) => q.id === id);
    if (p) p.nudge = 1;
  }

  hide(): void {
    this.visible = false;
    this.dom.style.display = 'none';
  }

  show(): void {
    this.visible = true;
    this.dom.style.display = '';
    this.setLabelsOpacity(0);
  }

  private setLabelsOpacity(o: number): void {
    this.dom.style.opacity = String(o);
  }

  update(dt: number, t: number): void {
    // hover detection (not during flights)
    this.hovered = null;
    if (!this.flight && this.mouseActive && this.visible) {
      this.raycaster.setFromCamera(this.mouse, this.camera);
      const hit = this.raycaster.intersectObjects(this.portals.map((p) => p.disc), false)[0];
      if (hit) this.hovered = this.portals.find((p) => p.disc === hit.object) ?? null;
    }
    this.renderer.domElement.style.cursor = this.hovered ? 'pointer' : '';

    for (const p of this.portals) {
      const target = p === this.hovered ? 1 : 0;
      p.hover += (target - p.hover) * (1 - Math.exp(-dt * 10));
      p.nudge = Math.max(0, p.nudge - dt * 1.5);
      p.mat.uniforms.uHover!.value = p.hover;
      const flicker = p.nudge > 0 ? 0.5 + 0.5 * Math.sin(p.nudge * 40) : 1;
      const base = p.built ? 0.55 : 0.22;
      p.ringMat.color.setRGB(0.49, 0.88, 1.0).multiplyScalar((base + 1.1 * p.hover) * flicker);
      p.tickMat.opacity = (p.built ? 0.35 : 0.15) + 0.45 * p.hover;
      let local: { x: number; y: number } | null = null;
      if (p === this.hovered) {
        const v = new THREE.Vector3();
        this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -p.center.z), v);
        local = { x: (v.x - p.center.x) / PORTAL_R, y: (v.y - p.center.y) / PORTAL_R };
      }
      p.preview.update(Math.min(dt, 1 / 30), t, local);
    }

    if (this.flight) {
      const f = this.flight;
      f.t += (f.dir * dt) / FLIGHT_S;
      const tt = Math.min(1, Math.max(0, f.t));
      const e = ease(tt);
      const start = HOME_CAM.clone().add(new THREE.Vector3(this.parallax.x, this.parallax.y, 0));
      const end = this.coverPose(f.portal);
      this.camera.position.lerpVectors(start, end, e);
      const look = new THREE.Vector3().lerpVectors(new THREE.Vector3(0, 0, 0), f.portal.center, Math.min(1, e * 1.4));
      this.camera.lookAt(look);
      f.portal.mat.uniforms.uMix!.value = THREE.MathUtils.smoothstep(tt, 0.08, 0.5);
      if (f.dir < 0) this.setLabelsOpacity(THREE.MathUtils.smoothstep(1 - tt, 0.6, 1));
      if ((f.dir > 0 && f.t >= 1) || (f.dir < 0 && f.t <= 0)) {
        this.flight = null;
        if (f.dir < 0) {
          f.portal.mat.uniforms.uMix!.value = 0;
          f.portal.mat.uniforms.uMode!.value = f.portal.target.texture;
          this.dom.classList.remove('flying');
          this.setLabelsOpacity(1);
        }
        f.done();
      }
    } else if (this.visible) {
      this.setLabelsOpacity(Math.min(1, Number(this.dom.style.opacity || '1') + dt * 3));
      // gentle parallax towards the pointer
      const target = this.mouseActive ? new THREE.Vector2(this.mouse.x * 0.35, this.mouse.y * 0.2) : new THREE.Vector2();
      this.parallax.lerp(target, 1 - Math.exp(-dt * 2));
      this.camera.position.set(HOME_CAM.x + this.parallax.x, HOME_CAM.y + this.parallax.y, HOME_CAM.z);
      this.camera.lookAt(0, 0, 0);
    }
    this.placeLabels();
  }

  /**
   * What the flying portal shows of the mode right now: its outline on the screen (a CSS `clip-path`)
   * and how far the mode has faded in. For HTML that belongs to the mode's scene but lies above the
   * canvas, where the portal cannot cover it. Null when nothing is flying.
   */
  portalWindow(): { clip: string; opacity: number } | null {
    if (!this.flight) return null;
    const { center, mat } = this.flight.portal;
    this.camera.updateMatrixWorld();
    const v = new THREE.Vector3();
    const rim: string[] = [];
    const n = 64; // the polygon stays within 0.12 % of the circle's radius
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      v.set(center.x + Math.cos(a) * PORTAL_R, center.y + Math.sin(a) * PORTAL_R, center.z).project(this.camera);
      rim.push(`${(((v.x + 1) / 2) * this.width).toFixed(1)}px ${(((1 - v.y) / 2) * this.height).toFixed(1)}px`);
    }
    return { clip: `polygon(${rim.join(',')})`, opacity: mat.uniforms.uMix!.value as number };
  }

  private placeLabels(): void {
    const v = new THREE.Vector3();
    for (const p of this.portals) {
      v.copy(p.center).add(new THREE.Vector3(0, -PORTAL_R - 0.16, 0)).project(this.camera);
      p.label.style.left = `${((v.x + 1) / 2) * this.width}px`;
      p.label.style.top = `${((1 - v.y) / 2) * this.height}px`;
    }
  }

  render(): void {
    for (const p of this.portals) {
      this.renderer.setRenderTarget(p.target);
      this.renderer.setClearColor(0x000000, 1);
      this.renderer.clear();
      this.renderer.render(p.preview.scene, p.preview.camera);
    }
    this.renderer.setRenderTarget(null);
    this.post.render(this.scene, this.camera);
  }

  dispose(): void {
    for (const p of this.portals) p.preview.dispose();
    this.res.disposeAll();
    this.dom.remove();
  }
}
