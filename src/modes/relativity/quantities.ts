import { fmt, fmtSI } from '../../physics/core/format';
import { AU_M, C_SI } from '../../physics/relativity/units';

/** Seconds in the unit people would use. */
export function fmtDuration(s: number, digits = 3): string {
  const a = Math.abs(s);
  if (a < 120) return a === 0 ? '0 s' : fmtSI(s, 's', digits);
  if (a < 7200) return `${fmt(s / 60, digits)} min`;
  if (a < 172800) return `${fmt(s / 3600, digits)} h`;
  if (a < 6.3e7) return `${fmt(s / 86400, digits)} days`;
  return `${fmt(s / 31557600, digits)} years`;
}

/** Metres: up to a million kilometres in km, then in distances from the earth to the sun. */
export function fmtDistance(m: number, digits = 3): string {
  const a = Math.abs(m);
  if (a < 1e3) return fmtSI(m, 'm', digits);
  if (a < 1e10) return `${fmt(m / 1e3, digits)} km`;
  if (a < 2e15) return `${fmt(m / AU_M, digits)} AU`;
  return `${fmt(m / (C_SI * 31557600), digits)} light years`;
}
