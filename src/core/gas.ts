/** Relaciones de gas ideal γ=1.4 y conos de Taylor-Maccoll (tabla generada por tools/make_cones.ts). */
import cones from '../data/cones.json' with { type: 'json' };
import { interp, clamp } from './math.ts';
const g = 1.4;
export const p0p = (M: number) => (1 + 0.2 * M * M) ** 3.5;
const nuF = (M: number) => { const k = Math.sqrt(6), b = Math.sqrt(Math.max(0, M * M - 1)); return k * Math.atan(b / k) - Math.atan(b); };
const Ms = Array.from({ length: 1200 }, (_, i) => 1 + 24 * (i / 1199) ** 2), nus = Ms.map(nuF);
export const nu = (M: number) => interp(Ms, nus, M);
export const machOfNu = (v: number) => interp(nus, Ms, v);
/** Cp máximo tras onda normal (Rayleigh-pitot). */
export function cpStag(M: number): number {
  if (M <= 1) return (p0p(M) - 1) / (0.7 * Math.max(M, 1e-6) ** 2);
  const p02 = ((g + 1) ** 2 * M * M / (4 * g * M * M - 2 * (g - 1))) ** 3.5 * (1 - g + 2 * g * M * M) / (g + 1);
  return (p02 - 1) / (0.7 * M * M);
}
const C = cones as { M: number[]; th: number[]; cp: (number | null)[][]; ms: (number | null)[][]; det: number[] };
/** Ángulo máximo de cono con onda unida [rad]. */
export const coneDetach = (M: number) => interp(C.M, C.det, M);
/** Cp y Mach en la superficie de un cono de semiángulo th. null si la onda está despegada. */
export function cone(M: number, th: number): { cp: number; ms: number } | null {
  if (th <= 0) return { cp: 0, ms: M };
  if (th > coneDetach(M)) return null;
  let i = 0; while (i < C.M.length - 2 && C.M[i + 1] < M) i++;
  const t = clamp((M - C.M[i]) / (C.M[i + 1] - C.M[i]), 0, 1);
  const at = (k: number, tab: (number | null)[][]) => {
    const row = tab[k]; let n = row.length; while (n && row[n - 1] === null) n--;
    return interp(C.th.slice(0, n), row.slice(0, n) as number[], th);
  };
  return { cp: at(i, C.cp) * (1 - t) + at(i + 1, C.cp) * t, ms: Math.max(1.0001, at(i, C.ms) * (1 - t) + at(i + 1, C.ms) * t) };
}
