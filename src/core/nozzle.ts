/** Toberas: relaciones de gas ideal, desprendimiento, contornos (cono y campana parabólica de Rao) y flujo de calor (Bartz). */
import type { NozzleOpt } from './types.ts';
import { bisect, interp, clamp } from './math.ts';
export const areaRatio = (M: number, g: number) => ((2 / (g + 1)) * (1 + (g - 1) / 2 * M * M)) ** ((g + 1) / (2 * (g - 1))) / M;
export const machExit = (eps: number, g: number) => eps <= 1.0001 ? 1 : bisect(M => areaRatio(M, g) - eps, 1, 12, 45);
/** machExit alrededor de eps0 con un paso de Newton: basta para la erosión de garganta. */
export const machNear = (eps: number, g: number, eps0: number, M0: number) => { const d = (areaRatio(M0 + 1e-3, g) - eps0) / 1e-3; let M = Math.max(1.01, M0 + (eps - eps0) / d); for (let i = 0; i < 2; i++) { const a = areaRatio(M, g), q = (areaRatio(M + 1e-3, g) - a) / 1e-3; M = Math.max(1.005, M - (a - eps) / q); } return M; };
export const machSub = (eps: number, g: number) => eps <= 1.0001 ? 1 : bisect(M => areaRatio(M, g) - eps, 1e-3, 1, 45);
export const pRatio = (M: number, g: number) => (1 + (g - 1) / 2 * M * M) ** (-g / (g - 1));
/** Presión de desprendimiento relativa a la ambiente. Summerfield: 0,4. Stark: 1/M (Stark 2005). Schmucker: (1,88M-1)^-0,64. */
export const SEP = { summerfield: (_: number) => .4, stark: (M: number) => 1 / M, schmucker: (M: number) => (1.88 * M - 1) ** -.64 };
export type SepCrit = keyof typeof SEP;
/** Coeficiente de empuje ideal con desprendimiento (Summerfield): el chorro se separa donde p = 0,4·pa. */
export function thrustCoef(g: number, eps: number, pc: number, pa: number, Me = machExit(eps, g)): number {
  let e = eps, r = pRatio(Me, g);
  if (r * pc < .4 * pa) { if (pc < 1.9 * pa) return Math.max(0, 1 - pa / pc) * .7; r = .4 * pa / pc; const m = Math.max(1, Math.sqrt(2 / (g - 1) * (r ** ((1 - g) / g) - 1))); e = areaRatio(m, g); }
  return Math.sqrt(2 * g * g / (g - 1) * (2 / (g + 1)) ** ((g + 1) / (g - 1)) * (1 - r ** ((g - 1) / g))) + (r - pa / pc) * e;
}
// Ángulos de la parábola de Rao, leídos del gráfico clásico (Huzel y Huang, fig. 4-16) para 60, 80 y 90 % de longitud. Lectura ±0,5°.
const EPS = [3.5, 4, 5, 6, 8, 10, 15, 20, 30, 40, 50, 100], TN: Record<number, number[]> = { 60: [25.5, 26.5, 28, 29, 30.5, 31.8, 33.5, 34.8, 36.3, 37.3, 38, 40.2], 80: [19.8, 21, 22.6, 23.8, 25.5, 26.7, 28.3, 29.1, 30.6, 31.6, 32.3, 33.9], 90: [18.5, 19.6, 21.2, 22.4, 23.9, 25, 26.8, 27.8, 29.1, 30, 30.6, 32.2] },
  TE: Record<number, number[]> = { 60: [22, 21, 19.6, 18.6, 17.4, 16.6, 15.3, 14.6, 13.6, 13.1, 12.7, 11.8], 80: [14.8, 14, 13, 12.3, 11.4, 10.8, 9.9, 9.4, 8.7, 8.3, 8, 7.2], 90: [12, 11.3, 10.4, 9.8, 9, 8.5, 7.8, 7.4, 6.9, 6.6, 6.4, 5.8] };
export function raoAngles(eps: number, frac: number): [number, number] { const k = clamp(frac * 100, 60, 90), le = EPS.map(Math.log), f = (T: Record<number, number[]>) => interp([60, 80, 90], [60, 80, 90].map(q => interp(le, T[q], Math.log(eps))), k); return [f(TN), f(TE)]; }
export const NOZ: NozzleOpt = { kind: 'cono', half: 15, frac: .8, conv: 45, throat: 'grafito' };
/** Longitud de la parte divergente. */
export function divLen(Rt: number, eps: number, n: NozzleOpt = NOZ): number { const D = Math.PI / 180, L = (h: number) => (Rt * (Math.sqrt(eps) - 1) + .382 * Rt * (1 / Math.cos(h * D) - 1)) / Math.tan(h * D); return n.kind === 'cono' ? L(n.half) : n.frac * L(15); }
/** Pérdida por divergencia respecto a un cono de 15°. */
export function divLoss(Rt: number, eps: number, n: NozzleOpt = NOZ): number { const D = Math.PI / 180; if (n.kind === 'cono') return (1 + Math.cos(n.half * D)) / 2 / .98296; const te = raoAngles(eps, n.frac)[1], al = Math.atan(Rt * (Math.sqrt(eps) - 1) / divLen(Rt, eps, n)); return .5 * (1 + Math.cos((al + te * D) / 2)) / .98296; }
export interface NozzleSpec { Rt: number; eps: number; kind: 'cono' | 'campana'; half: number; frac: number; Rc: number; conv: number; tn?: number; te?: number }
export interface Contour { pts: [number, number][]; Ldiv: number; Lconv: number; tn: number; te: number; lambda: number; area: number }
/** Contorno (x, r) con x = 0 en la garganta. lambda = pérdida por divergencia. */
export function contour(s: NozzleSpec): Contour {
  const { Rt, eps, Rc } = s, Re = Rt * Math.sqrt(eps), D = Math.PI / 180, pts: [number, number][] = [], b = s.conv * D, r1 = 1.5 * Rt;
  // convergente: cono + arco de 1,5 Rt
  const xa = -r1 * Math.sin(b), ra = Rt + r1 * (1 - Math.cos(b)), xc = xa - Math.max(0, Rc - ra) / Math.tan(b); pts.push([xc, Math.max(Rc, ra)]); for (let i = 0; i <= 12; i++) { const t = b * (1 - i / 12); pts.push([-r1 * Math.sin(t), Rt + r1 * (1 - Math.cos(t))]); }
  let tn: number, te: number, L: number; const L15 = (Rt * (Math.sqrt(eps) - 1) + .382 * Rt * (1 / Math.cos(15 * D) - 1)) / Math.tan(15 * D);
  if (s.kind === 'cono') { tn = te = s.half; const r2 = .382 * Rt, t = tn * D; for (let i = 1; i <= 8; i++) { const a = t * i / 8; pts.push([r2 * Math.sin(a), Rt + r2 * (1 - Math.cos(a))]); } const [xn, rn] = pts[pts.length - 1]; L = xn + (Re - rn) / Math.tan(t); for (let i = 1; i <= 20; i++) pts.push([xn + (L - xn) * i / 20, rn + (Re - rn) * i / 20]); }
  else {
    [tn, te] = raoAngles(eps, s.frac); tn = s.tn ?? tn; te = s.te ?? te; L = s.frac * L15; const a = tn * D, e = te * D, r2 = .382 * Rt; for (let i = 1; i <= 10; i++) { const q = a * i / 10; pts.push([r2 * Math.sin(q), Rt + r2 * (1 - Math.cos(q))]); }
    const [xn, rn] = pts[pts.length - 1], m1 = Math.tan(a), m2 = Math.tan(e), c1 = rn - m1 * xn, c2 = Re - m2 * L, xq = (c2 - c1) / (m1 - m2), rq = (m1 * c2 - m2 * c1) / (m1 - m2); // Bézier cuadrática N-Q-E
    for (let i = 1; i <= 30; i++) { const t = i / 30; pts.push([(1 - t) ** 2 * xn + 2 * (1 - t) * t * xq + t * t * L, (1 - t) ** 2 * rn + 2 * (1 - t) * t * rq + t * t * Re]); }
  }
  let area = 0; for (let i = 1; i < pts.length; i++) area += Math.PI * (pts[i][1] + pts[i - 1][1]) * Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  const al = Math.atan((Re - Rt) / L); return { pts, Ldiv: L, Lconv: -xc, tn, te, lambda: s.kind === 'cono' ? (1 + Math.cos(s.half * D)) / 2 : .5 * (1 + Math.cos((al + te * D) / 2)), area };
}
export interface Gas { g: number; T: number; M: number; cstar: number }
/** Coeficiente de película de Bartz [W/m²K] y temperatura de recuperación en una sección. */
export function bartz(gas: Gas, pc: number, Rt: number, r: number, M: number, Tw: number): { h: number; Taw: number; q: number } {
  const { g, T } = gas, R = 8314.46 / gas.M, cp = g * R / (g - 1), mu = 1.184e-7 * Math.sqrt(gas.M) * T ** .6, Pr = 4 * g / (9 * g - 5), Dt = 2 * Rt, w = .6, k = 1 + (g - 1) / 2 * M * M, sig = 1 / ((.5 * Tw / T * k + .5) ** (.8 - w / 5) * k ** (w / 5));
  const h = .026 / Dt ** .2 * (mu ** .2 * cp / Pr ** .6) * (pc / gas.cstar) ** .8 * (Dt / (.941 * Rt)) ** .1 * ((Rt * Rt) / (r * r)) ** .9 * sig, Taw = T * (1 + Pr ** (1 / 3) * (g - 1) / 2 * M * M) / k; return { h, Taw, q: h * (Taw - Tw) };
}
/** Materiales de garganta: temperatura de trabajo y erosión típica a 6,9 MPa con propelente compuesto (orden de magnitud). */
export const THROATS: Record<string, { name: string; Tmax: number; ero: number; rho: number; k: number; c: number }> = {
  grafito: { name: 'Grafito', Tmax: 3000, ero: 1e-4, rho: 1800, k: 90, c: 1600 }, fenolico: { name: 'Carbono-fenólico', Tmax: 3300, ero: 2.5e-4, rho: 1450, k: 1, c: 1500 }, acero: { name: 'Acero', Tmax: 1500, ero: 5e-5, rho: 7850, k: 35, c: 600 }, cobre: { name: 'Cobre', Tmax: 900, ero: 0, rho: 8900, k: 340, c: 420 },
};
/** Temperatura de la superficie de un inserto semiinfinito tras t segundos con convección constante. */
export function wallTemp(h: number, Taw: number, m: { rho: number; k: number; c: number }, t: number, T0 = 293): number { const x = h * Math.sqrt(t / (m.k * m.rho * m.c)); /* 1 - exp(x²)·erfc(x) */ const e = x > 5 ? 1 / (x * 1.77245) * (1 - 1 / (2 * x * x)) : (() => { const u = 1 / (1 + .3275911 * x); return u * (.254829592 + u * (-.284496736 + u * (1.421413741 + u * (-1.453152027 + u * 1.061405429)))); })(); return T0 + (Taw - T0) * (1 - e); }
