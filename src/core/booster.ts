/**
 * Primera etapa tras separarse: si vuela de frente o dando tumbos, si puede alcanzar a la etapa de arriba y dónde cae.
 * - De frente, un cilindro de cara plana con aletas. La cara plana casi no da fuerza normal hasta unos 10° (AEDC-TR-72-180), así que el CP lo ponen las aletas y el ensanche de la interetapa.
 *   Resistencia de la cara: 0,62·Cp de remanso en subsónico y 0,9 en supersónico; con la base sale 0,8 y 1,65, los valores de Hoerner para un cilindro en flujo axial.
 * - Dando tumbos, 0,56 sobre el perfil del cuerpo y 1,42 sobre las aletas (documentación técnica de OpenRocket, 3.5: del 3 al 14 % de error en sus ensayos de caída).
 */
import { gravity } from './atmosphere.ts';
import { baseCd, cf, finBlend, finPressure } from './aero.ts';
import { cpStag } from './gas.ts';
import { clamp, interp, smooth } from './math.ts';
import { combine, type Vehicle } from './vehicle.ts';
/** Eficacia del conjunto de aletas dando tumbos, según cuántas haya. */
const EF = [0, .5, 1, 1.5, 1.41, 1.81, 1.73, 1.9, 1.85];
/** Margen por debajo del cual no se cuenta con que caiga de frente [calibres]. */
export const BST_MIN = .5;
/** Resistencia del cuerpo que cuelga del paracaídas, sobre su área frontal (la misma que en la última etapa). */
const HANG = 3.4;
const MG = [0, .3, .6, .8, .9, 1, 1.1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6];
export interface BoosterBody { m: number; cg: number; len: number; A: number; dref: number; /** Cd·A de frente, por Mach. */ cda: number[]; /** Cd·A dando tumbos. */ tum: number; margin: number[] }
export function boosterBody(V: Vehicle): BoosterBody | null {
  const b = V.d.booster; if (!b || !V.lower) return null; const x0 = V.xBooster - b.inter, S = combine(V.items.filter(i => i.stage === 1)), len = V.len - x0, d0 = V.d.body.dia, D = b.body.dia, dref = Math.max(d0, D), A = Math.PI * dref ** 2 / 4, cg = S.cg - x0, f = b.fins, r = D / 2, xf = b.inter + b.body.len - f.gap - f.root, Sf = (f.root + f.tip) / 2 * f.span, has = f.n > 0 && f.span > 0;
  const Af = Math.PI * d0 ** 2 / 4, Ab = Math.PI * D ** 2 / 4, ends: [number, number][] = [], fl = (La: number, xa: number, a: number, c: number) => { if (La > 0 && Math.abs(a - c) > 1e-7) { const A0 = Math.PI * a * a / 4, A1 = Math.PI * c * c / 4, Vo = Math.PI * La / 12 * (a * a + a * c + c * c); ends.push([2 * (A1 - A0) / A, xa + (La * A1 - Vo) / (A1 - A0)]); } }; fl(b.inter, 0, d0, D); fl(b.tail.len, b.inter + b.body.len, D, b.tail.dia);
  const plan = b.inter * (d0 + D) / 2 + b.body.len * D + b.tail.len * (D + b.tail.dia) / 2, wet = Math.PI * plan, tail = b.tail.len > 0 ? Math.PI * b.tail.dia ** 2 / 4 : Ab, cda: number[] = [], margin: number[] = [];
  for (const M of MG) {
    const k = .62 + .28 * smooth(M, .8, 1.4), re = 2e7 * Math.max(M, .05), tc = f.thick / Math.max(1e-6, (f.root + f.tip) / 2), flare = Math.max(0, Ab - Af) * cpStag(Math.max(.05, M)) * Math.sin(Math.atan(Math.max(0, D - d0) / 2 / Math.max(1e-6, b.inter))) ** (M < 1 ? 2 : 1.5);
    cda.push(k * cpStag(Math.max(.05, M)) * Af + flare + baseCd(M) * tail + cf(re * len, Math.max(M, .05), V.d.rough / len) * wet + (has ? cf(re * f.root, Math.max(M, .05), V.d.rough / f.root) * (1 + 2 * tc) * 2 * f.n * Sf + f.n * finPressure(f, M) * Sf : 0));
    let n = 0, x = 0; for (const [c, p] of ends) { const q = c < 0 ? c * (1 - smooth(M, 1, 1.5)) : c; n += q; x += q * p; } if (has) { const F = finBlend(f, r, M, Math.max(0, len - xf - f.root)), q = (f.n >= 3 ? f.n / 2 : 1) * F.cna * Sf / A, a = q * F.kwb, c = q * F.kbw; n += a + c; x += a * (xf + F.xcp) + c * (xf + F.xb); }
    margin.push(n > .05 ? (x / n - cg) / dref : -9);
  }
  return { m: S.m, cg: x0 + cg, len, A, dref, cda, tum: .56 * plan + 1.42 * Sf * (has ? EF[Math.min(8, f.n)] : 0), margin };
}
/** Cd·A de frente o dando tumbos. En transónico y supersónico el cuerpo atravesado frena más: de 0,56 a unos 0,9 sobre el perfil. */
export const boosterCdA = (B: BoosterBody, M: number, tumble: boolean) => tumble ? B.tum * (1 + .6 * smooth(M, .6, 1.1)) : interp(MG, B.cda, M);
export interface Env { rho: (z: number) => number; /** Inversa de la velocidad del sonido. */ ia: (z: number) => number; wx: (z: number) => number; wy: (z: number) => number; alt: number }
export interface Fall { apogee: number; tApo: number; x: number; y: number; t: number; /** Velocidad al tocar el suelo: la vertical si cuelga del paracaídas. */ v: number; /** Velocidad al abrir, y su altura. */ vOpen: number; zOpen: number; vMax: number; /** Pierde la estabilidad y cae dando tumbos; margin es el menor margen antes de abrir [calibres]. */ tumble: boolean; margin: number }
/** Integra la caída como masa puntual. st = [x, y, z, vx, vy, vz]. open = altura a la que abre bajando; 0 abre en su apogeo. */
export function boosterFall(B: BoosterBody, st: ArrayLike<number>, t0: number, E: Env, o: { cds: number; open: number; kc?: number; km?: number; kd?: number; kr?: number; cb?: (t: number, x: number, y: number, z: number, v: number) => void; fine?: number }): Fall {
  let x = st[0], y = st[1], z = st[2], vx = st[3], vy = st[4], vz = st[5], t = t0, to = -1; const m = B.m * (o.km ?? 1), kd = o.kd ?? 1, kr = o.kr ?? 1, cs = o.cds * (o.kc ?? 1), F: Fall = { apogee: z, tApo: t0, x: 0, y: 0, t: 0, v: 0, vOpen: 0, zOpen: 0, vMax: 0, tumble: false, margin: 99 }; let v = 0; o.cb?.(t, x, y, z, Math.hypot(vx, vy, vz));
  for (let i = 0; i < 40000 && z > 0; i++) {
    const wx = E.wx(z), wy = E.wy(z), rx = vx - wx, ry = vy - wy; v = Math.sqrt(rx * rx + ry * ry + vz * vz); if (z > F.apogee) { F.apogee = z; F.tApo = t; } if (vz < 0 && v > F.vMax) F.vMax = v;
    if (to < 0 && cs > 0 && vz <= 0 && (!(o.open > 0) || z <= o.open || F.apogee <= o.open)) { to = t; F.vOpen = v; F.zOpen = z; }
    const M = v * E.ia(z); if (to < 0 && v > 8) { const g = interp(MG, B.margin, M); if (g < F.margin) F.margin = g; if (g < BST_MIN) F.tumble = true; }
    const cda = to >= 0 ? cs * clamp((t - to) / 1 + .05, 0, 1) + B.A * HANG : boosterCdA(B, M, F.tumble) * kd, b = .5 * E.rho(z) * kr * cda / m; let h = to >= 0 && t - to > 4 ? .5 : Math.min(t - t0 < (o.fine ?? 0) ? .01 : .1, .3 / Math.max(.1, b * v)); if (vz < 0 && z + vz * h < 0) h = Math.max(1e-3, z / -vz);
    const den = 1 + b * v * h; vx = wx + rx / den; vy = wy + ry / den; vz = (vz - gravity(E.alt + z) * h) / den; x += vx * h; y += vy * h; z += vz * h; t += h; o.cb?.(t, x, y, Math.max(0, z), Math.hypot(vx, vy, vz));
  }
  F.x = x; F.y = y; F.t = t; F.v = to >= 0 ? -vz : Math.hypot(vx, vy, vz); return F;
}
/** Paracaídas para llegar al suelo a la velocidad pedida [m/s]. */
export function boosterChute(V: Vehicle, v = 7): number { const B = boosterBody(V); if (!B) return 0; return Math.max(.01, 2 * B.m * 9.80665 / (1.225 * v * v) - B.A * HANG); }
