import {
  Break, If, Loop, PI, abs, atan, bool, cos, cross, dot, float, int, length, max, min, round, select, sin, sqrt, vec3,
} from 'three/tsl';

/**
 * The way of light around a black hole on the GPU, G = c = M = 1: the float32 twin of `traceSight` in src/physics/relativity/photon.ts, for one
 * line of sight per pixel. The orbit u″ = 3u² − u (u = 1/r) is followed backwards from the eye with RK4, in steps of at most 0.12 rad that are shorter
 * where u changes fast: 10 to 60 steps, more only next to the shadow's edge. Whether the light comes from the sky at all follows from E and L alone, so that edge
 * is exact. Inside the horizon 1/b² = u′² + u² − 2u³ is a small difference of large numbers, and the steps would lose it. There u only falls on the way back, so
 * the slope is set from E and L after every step instead.
 */

/** A TSL node of any type (the TSL typings track node types; these helpers accept any). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

export interface LightPathInput {
  /** Unit vector from the hole to the eye, and the eye's radius. */
  out: AnyNode;
  r: AnyNode;
  /** Direction of sight in the frame of the rain (unit vector). */
  n: AnyNode;
  /** Part of the bending that is drawn: 1 is the physics (`lensScale`). The shadow always is. */
  strength?: AnyNode;
}

export interface DiskPlane {
  /** Unit normal of a plane through the centre. */
  normal: AnyNode;
  inner: AnyNode;
  outer: AnyNode;
  /** Called while the shader is built: what to do where the way back crosses the disk, nearest to the eye first. */
  cross(at: { r: AnyNode; position: AnyNode }): void;
}

export interface LightPathResult {
  /** 1 if the light came from far away, 0 where nothing is seen but the hole. */
  seen: AnyNode;
  /** Direction on the sky it came from (unit vector; meaningful where `seen`). */
  sky: AnyNode;
  /** Energy at infinity and angular momentum of the light, for energy 1 in the frame of the rain at the eye. */
  E: AnyNode;
  L: AnyNode;
}

/** Next to the shadow's edge every factor of ten closer takes 2.3 rad more. This is enough up to where float32 cannot tell the two sides apart. */
const MAX_STEPS = 144;
const CRITICAL_SQUARED = 27;

/** Build the path inside a TSL `Fn`. */
export function lightPath(i: LightPathInput, disk?: DiskPlane): LightPathResult {
  const { out, r, n } = i;
  const s3: AnyNode = float(i.strength ?? 1).mul(3).toVar();
  const V = sqrt(float(2).div(r)).toVar();
  const nr = dot(n, out).toVar();
  const E = V.mul(nr).add(1).toVar();
  const L = cross(n, out).mul(r).toVar(); // −x × n
  const across = n.sub(out.mul(nr)).toVar();
  const vt = max(length(across), 1e-4).toVar(); // closer to the radius than that is the radius
  const side = across.div(vt).toVar();
  const vr = nr.add(V).toVar();
  // b² = h²/E² against 27, and which side of the photon sphere the eye is on
  const h2 = r.mul(r).mul(vt).mul(vt).toVar();
  const wide = h2.greaterThanEqual(E.mul(E).mul(CRITICAL_SQUARED));
  const seen = select(E.lessThanEqual(0), float(0), select(wide, select(r.lessThan(3), float(0), float(1)), select(vr.lessThan(0), float(0), float(1)))).toVar();

  const u = float(1).div(r).toVar();
  const w = u.mul(vr).div(vt).negate().toVar();
  const phi = float(0).toVar();
  const outside: AnyNode = bool(r.greaterThan(2)).toVar();
  /** WGSL promises sin and cos only for |angle| ≤ π. */
  const at = (angle: AnyNode): AnyNode => {
    const a = angle.sub(round(angle.div(2 * Math.PI)).mul(2 * Math.PI)).toVar();
    return out.mul(cos(a)).add(side.mul(sin(a)));
  };
  const invariant = E.mul(E).div(max(h2, 1e-12)).toVar(); // 1/b²
  const physical = abs(s3.sub(3)).lessThan(1e-5);
  const meet = float(1e9).toVar();
  if (disk) {
    const a = dot(out, disk.normal).toVar();
    const b = dot(side, disk.normal).toVar();
    If(abs(a).add(abs(b)).greaterThan(1e-6), () => {
      meet.assign(atan(a.negate(), b));
      meet.assign(select(meet.lessThanEqual(0), meet.add(PI), meet));
    });
  }
  const pull = (x: AnyNode): AnyNode => x.mul(s3.mul(x).sub(1));
  Loop({ start: int(0), end: int(MAX_STEPS), type: 'int', condition: '<' }, () => {
    // light with E ≤ 0 has never been outside
    If(E.lessThanEqual(0), () => {
      Break();
    });
    const h = min(float(0.12), u.add(0.1).mul(0.12).div(max(abs(w), 1e-9))).toVar();
    const a1 = pull(u).toVar();
    const u2 = u.add(w.mul(h).mul(0.5)).toVar();
    const a2 = pull(u2).toVar();
    const u3 = u2.add(a1.mul(h).mul(h).mul(0.25)).toVar();
    const a3 = pull(u3).toVar();
    const u4 = u.add(w.mul(h)).add(a2.mul(h).mul(h).mul(0.5)).toVar();
    const a4 = pull(u4).toVar();
    const un = u.add(w.mul(h)).add(a1.add(a2).add(a3).mul(h).mul(h).div(6)).toVar();
    const wn = w.add(a1.add(a2.mul(2)).add(a3.mul(2)).add(a4).mul(h).div(6)).toVar();
    /** u at the part t of this step: cubic through both ends with their slopes. */
    const between = (t: AnyNode): AnyNode => {
      const q = float(1).sub(t);
      return u.mul(q.mul(q).mul(t.mul(2).add(1))).add(un.mul(t.mul(t).mul(float(3).sub(t.mul(2))))).add(w.mul(h).mul(t).mul(q).mul(q)).sub(wn.mul(h).mul(t).mul(t).mul(q));
    };
    if (disk) {
      If(phi.add(h).greaterThanEqual(meet), () => {
        const uc = between(meet.sub(phi).div(h)).toVar();
        const rc = float(1).div(max(uc, 1e-6)).toVar();
        If(uc.greaterThan(0).and(rc.greaterThanEqual(disk.inner)).and(rc.lessThanEqual(disk.outer)), () => {
          disk.cross({ r: rc, position: at(meet).mul(rc) });
        });
        meet.addAssign(PI);
      });
    }
    If(un.lessThanEqual(0), () => {
      // Newton from the line through both ends
      const t = u.div(u.sub(un)).toVar();
      for (let k = 0; k < 2; k++) {
        const slope = w.mul(h).mul(t.mul(-4).add(1).add(t.mul(t).mul(3))).add(wn.mul(h).mul(t.mul(t).mul(3).sub(t.mul(2)))).add(un.sub(u).mul(t.mul(6).sub(t.mul(t).mul(6))));
        t.subAssign(between(t).div(slope));
      }
      phi.addAssign(h.mul(t));
      Break();
    });
    If(outside.and(un.greaterThanEqual(0.5)), () => {
      Break();
    });
    If(outside.not(), () => {
      outside.assign(un.lessThan(0.5));
      If(physical, () => {
        wn.assign(sqrt(max(invariant.add(un.mul(un).mul(un.mul(2).sub(1))), 0)).negate());
      });
    });
    u.assign(un);
    w.assign(wn);
    phi.addAssign(h);
  });
  return { seen, sky: at(phi), E, L: vec3(L) };
}
