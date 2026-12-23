import {
  Break, If, Loop, PI, asin, atan, cos, cross, dot, float, floor, int, length, log, max, min, round, select, sin, sqrt, uniform, vec2, vec4,
} from 'three/tsl';
import { LightTable, ROW, ROWS, S_MAX, S_MIN } from '../physics/relativity/lightTable';
import { Vec4Buffer } from './gpgpu';
import { readOnly } from './waveSolver';

/**
 * The way of light around a black hole for one line of sight per pixel, G = c = M = 1: the float32 twin of `lookUp` in src/physics/relativity/lightTable.ts. By symmetry a path
 * depends only on the eye's radius and one angle, so all paths of a picture are followed once on the CPU (only when the radius changes) and every pixel reads its own from the
 * table: four numbers for the direction on the sky, eight for each crossing of the disk. Following each pixel's path in the shader took 10 to 60 steps instead.
 * Whether the light comes from the sky at all follows from E and L alone, so the shadow's edge is exact.
 */

/** A TSL node of any type (the TSL typings track node types; these helpers accept any). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

export interface SightInput {
  /** Unit vector from the hole to the eye. Its radius is that of the table. */
  out: AnyNode;
  /** Direction of sight in the frame of the rain (unit vector). */
  n: AnyNode;
}

export interface DiskPlane {
  /** Unit normal of a plane through the centre. */
  normal: AnyNode;
  /** At least 4: closer in the table is not made for it. */
  inner: AnyNode;
  outer: AnyNode;
  /** Called while the shader is built: what to do where the way back crosses the disk, nearest to the eye first. */
  cross(at: { r: AnyNode; position: AnyNode }): void;
}

export interface SightResult {
  /** 1 if the light came from far away, 0 where nothing is seen but the hole. */
  seen: AnyNode;
  /** Direction on the sky it came from (unit vector; meaningful where `seen`). */
  sky: AnyNode;
  /** Energy at infinity and angular momentum of the light, for energy 1 in the frame of the rain at the eye. */
  E: AnyNode;
  L: AnyNode;
}

const ROOT_27 = Math.sqrt(27);

export class LightPaths {
  private readonly table = new LightTable();
  private readonly bend = new Vec4Buffer(this.table.columns);
  private readonly nodes = new Vec4Buffer(2 * this.table.columns * ROWS);
  private readonly u = { r: uniform(20), s3: uniform(3), edge: uniform(1), sinEdge: uniform(1), slope: uniform(0) };

  /** For an eye at r. `strength`: part of the bending that is drawn, 1 is the physics; the shadow always is. */
  set(r: number, strength = 1): void {
    const { table, u } = this;
    if (!table.set(r, strength)) return;
    this.bend.upload(table.bend);
    this.nodes.upload(table.nodes);
    u.r.value = r;
    u.s3.value = 3 * strength;
    u.edge.value = table.edge;
    u.sinEdge.value = Math.sin(table.edge);
    u.slope.value = table.slope;
  }

  /** Build the lookup inside a TSL `Fn`. */
  sight(i: SightInput, disk?: DiskPlane): SightResult {
    const { out, n } = i;
    const { columns } = this.table;
    const { r, s3, edge, sinEdge, slope }: Record<string, AnyNode> = this.u;
    const bend = readOnly(this.bend.node, 'vec4');
    const nodes = readOnly(this.nodes.node, 'vec4');
    const V = sqrt(float(2).div(r)).toVar();
    const nr = dot(n, out).toVar();
    const E = V.mul(nr).add(1).toVar();
    const normal: AnyNode = cross(n, out).toVar();
    const across = n.sub(out.mul(nr)).toVar();
    const vt = max(length(across), 1e-6).toVar();
    const side = across.div(vt).toVar();
    const vr = nr.add(V).toVar();
    // h/√27 against E, and which side of the photon sphere the eye is on
    const q = r.mul(vt).div(ROOT_27).toVar();
    const wide = q.greaterThanEqual(E.abs());
    const sky: AnyNode = E.greaterThan(0).and(select(wide, r.greaterThanEqual(3), vr.greaterThanEqual(0))).toVar();
    const psi = atan(vt, vr).toVar();
    const away = edge.sub(psi).toVar();
    // where ψ hardly changes with the direction (an eye far inside), the distance to the edge follows better from E² − h²/27
    If(r.lessThan(2.5).and(away.abs().lessThan(0.5)), () => {
      away.assign(asin(E.sub(q).mul(E.add(q)).mul(sinEdge).div(length(vec2(vr, vt)).mul(vr.sub(r.mul(slope).mul(vt)))).clamp(-1, 1)));
    });
    const D = select(sky, edge, float(Math.PI).sub(edge)).toVar();
    const d = max(select(sky, away, away.negate()), D.mul(1e-9)).toVar();
    const e = max(select(sky, psi, atan(vt, vr.negate())), 1e-6).toVar();
    const x = log(d.div(e)).sub(S_MIN).mul((columns - 1) / (S_MAX - S_MIN)).clamp(0, columns - 1.01).toVar();
    const j: AnyNode = int(floor(x)).toVar();
    const t = x.sub(floor(x)).toVar();
    // the cubic through the points −1, 0, 1, 2
    const [a, b, c]: AnyNode[] = [t.add(1).toVar(), t.sub(1).toVar(), t.sub(2).toVar()];
    const weight = vec4(b.mul(c).mul(t).div(-6), a.mul(b).mul(c).div(2), a.mul(c).mul(t).div(-2), a.mul(b).mul(t).div(6)).toVar();
    const phi: AnyNode = psi.toVar();
    If(sky, () => {
      phi.addAssign(dot(weight, bend.element(j)).mul(min(e.div(D).mul(Math.exp(S_MAX)), 1)));
    });
    if (disk) {
      const over = dot(out, disk.normal).toVar();
      const beside = dot(side, disk.normal).toVar();
      const meet = atan(over.negate(), beside).toVar();
      meet.assign(select(meet.lessThanEqual(0), meet.add(PI), meet));
      // every half turn on the other side
      const there = out.mul(cos(meet)).add(side.mul(sin(meet))).toVar();
      const pull = (u: AnyNode): AnyNode => select(u.greaterThan(0), u.mul(s3.mul(u).sub(1)), u.negate());
      If(E.lessThanEqual(0).or(over.abs().add(beside.abs()).lessThan(1e-6)), () => {
        meet.assign(1e9); // light with E ≤ 0 has never been outside
      });
      Loop({ start: int(0), end: int(4), type: 'int', condition: '<' }, () => {
        const row: AnyNode = int(floor(min(meet, 1e6).div(ROW))).toVar();
        If(row.greaterThanEqual(ROWS).or(sky.and(meet.greaterThanEqual(phi))), () => {
          Break();
        });
        const u = float(1).div(r).toVar();
        const w = u.mul(vr).div(vt).negate().toVar();
        If(row.greaterThan(0), () => {
          const base: AnyNode = select(sky, int(0), int(columns)).toVar();
          const at = (k: number): AnyNode => nodes.element(base.add(j.add(k).clamp(0, columns - 1)).mul(ROWS).add(row));
          const near: AnyNode = at(-1).toVar();
          const far: AnyNode = at(1).toVar();
          // at the first column there is none before it: `near` then holds columns 0 and 1, and the first weight goes to column 0 as well
          const p1: AnyNode = select(j.greaterThan(0), near.zw, near.xy);
          u.assign(near.x.mul(weight.x).add(p1.x.mul(weight.y)).add(far.x.mul(weight.z)).add(far.z.mul(weight.w)));
          w.assign(near.y.mul(weight.x).add(p1.y.mul(weight.y)).add(far.y.mul(weight.z)).add(far.w.mul(weight.w)));
        });
        If(sky.not().and(w.greaterThanEqual(0)).and(u.greaterThan(0.4)), () => {
          Break();
        });
        // one step of RK4 from the row to the plane of the disk
        const h = meet.sub(float(row).mul(ROW)).toVar();
        const a1 = pull(u).toVar();
        const half = u.add(w.mul(h).mul(0.5)).toVar();
        const a2 = pull(half).toVar();
        const a3 = pull(half.add(a1.mul(h).mul(h).mul(0.25)));
        const uc = u.add(w.mul(h)).add(a1.add(a2).add(a3).mul(h).mul(h).div(6)).toVar();
        const rc = float(1).div(max(uc, 1e-6)).toVar();
        If(uc.greaterThan(0).and(rc.greaterThanEqual(disk.inner)).and(rc.lessThanEqual(disk.outer)), () => {
          disk.cross({ r: rc, position: there.mul(rc) });
        });
        meet.addAssign(PI);
        there.assign(there.negate());
      });
    }
    // WGSL promises sin and cos only for |angle| ≤ π
    const angle = phi.sub(round(phi.div(2 * Math.PI)).mul(2 * Math.PI)).toVar();
    return { seen: select(sky, float(1), float(0)), sky: out.mul(cos(angle)).add(side.mul(sin(angle))), E, L: normal.mul(r) };
  }

  dispose(): void {
    this.bend.dispose();
    this.nodes.dispose();
  }
}
