/**
 * Núcleo rápido: traslación en 3D con viento y oscilación de cabeceo integrada de forma exacta, para miles de vuelos por segundo.
 * Todo el modelo se vuelca antes en tablas uniformes (Mach, tiempo, altura), así el bucle interior no crea objetos ni llama a la física.
 * Mide la dinámica de cabeceo: frecuencia propia, amortiguamiento y acoplamiento con el giro.
 */
import { atmosphere, gravity } from './atmosphere.ts';
import { flutterConst } from './aero.ts';
import { windAt } from './wind.ts';
import { TUMBLE } from './flight.ts';
import { MATERIALS, heatDepth } from './types.ts';
import { boosterBody, boosterFall, type BoosterBody, type Env } from './booster.ts';
import type { Vehicle, Phase } from './vehicle.ts';
/** Salidas por vuelo. El orden es el del vector de resultados. */
export const OUT = ['apogee', 'vmax', 'mmax', 'amax', 'qmax', 'vrail', 'tw0', 'tApo', 'minMargin', 'maxMargin', 'minMarginMach', 'marginRail', 'marginM1', 'flutter', 'Tstag', 'dampMin', 'dampMax', 'wnRail', 'aoaRail', 'rollSep', 'vApo', 'xApo', 'yApo', 'range', 'vland', 'tFlight', 'zSep', 'vSep', 'vIgn', 'dragLoss', 'tilt', 'marginQ', 'Tnose', 'Tfin', 'heat', 'aPh', 'aT', 'aM', 'aQ', 'aF', 'aD', 'aAl', 'bPh', 'bT', 'bM', 'bQ', 'bF', 'bD', 'bAl', 'xImp', 'yImp', 'xBst', 'yBst', 'vBst'] as const;
/** Salidas con sentido para el usuario; las siguientes guardan los dos instantes de carga máxima: q·α (a) y aceleración (b). */
export const NOUT = 35;
export type OutKey = typeof OUT[number];
export const IX = Object.fromEntries(OUT.map((k, i) => [k, i])) as Record<OutKey, number>;
export type Flight = Record<OutKey, number>;
const DM = .05, NMa = 161, NZc = 6, DZ = 200, NZ = 601, NT = 48, NP = 4;
/** Perfil de viento fino en los primeros 200 m (paso de 2 m). */
const W0 = Float64Array.from({ length: 101 }, (_, i) => Math.min(2, (Math.max(i * 2, 1) / 10) ** .14));
const ZC = [0, 2500, 6000, 12000, 22000, 45000];
interface Tab { A: number; dref: number; dia: number; cd: Float64Array; cdOn: Float64Array; n0: Float64Array; n1: Float64Array; n2: Float64Array; T: number; F: Float64Array; m: Float64Array; cg: Float64Array; I: Float64Array; ign: number; dur: number; mdotT: number; xe: number; len: number; flut: number; cant: number; finR: number; /** Empuje viscoso transversal del cuerpo: 1,1·(área en planta)/A y su centro. */ cx: number; xplan: number }
/** Tabla de atmósfera compartida por temperatura del lugar. */
const atmCache = new Map<number, Float64Array[]>();
function atm(dT: number) {
  let a = atmCache.get(dT); if (a) return a; if (atmCache.size > 8) atmCache.clear(); a = Array.from({ length: 6 }, () => new Float64Array(NZ + 1));
  for (let i = 0; i <= NZ; i++) { const z = i * DZ, q = atmosphere(z, dT); a[0][i] = q.rho; a[1][i] = 1 / q.a; a[2][i] = q.p; a[3][i] = gravity(z); a[4][i] = q.T; a[5][i] = Math.min(2, (Math.max(z, 1) / 10) ** .14); } atmCache.set(dT, a); return a;
}
export interface Pert { thrust: number; mass: number; cdSub: number; cdTr: number; cdSup: number; cp: number; wind: number; windDir: number; angle: number; heading: number; cds: number; rho: number; /** No se abre ningún paracaídas: caída balística. */ fail?: boolean; /** Miembro de la previsión y error local del viento [m/s], solo con perfil. */ mem?: number; uL?: number; vL?: number }
export const P0: Pert = { thrust: 1, mass: 1, cdSub: 1, cdTr: 1, cdSup: 1, cp: 0, wind: 0, windDir: 0, angle: 0, heading: 0, cds: 1, rho: 1 };
export class Kernel {
  /** Con true, sigue también a la primera etapa hasta el suelo (solo hace falta en Monte Carlo). */
  bst = false; private bb?: BoosterBody | null; private sep = new Float64Array(7);
  tabs: Tab[]; V: Vehicle; a: Float64Array[]; pg: number; out = new Float64Array(OUT.length); private wx = new Float64Array(NZ + 1); private wy = new Float64Array(NZ + 1); private fx = new Float64Array(101); private fy = new Float64Array(101); private wm = new Map<number, Float64Array[]>(); private mDry: number; private Adry: number;
  constructor(V: Vehicle, mmax = 8) {
    this.V = V; const d = V.d; this.a = atm(d.launch.dT); this.pg = atmosphere(d.launch.alt, d.launch.dT).p; this.mDry = V.dry.m; this.Adry = V.phases[V.phases.length - 1].aero.A;
    // Velocidad ideal: no hace falta tabular Mach que no se pueden alcanzar.
    let dv = 0; for (const p of V.phases) { const m1 = p.mass(p.burnEnd).m; dv += p.motor.Itot * 1.1 / Math.max(.05, (p.mass(0).m + m1) / 2); } const mTop = Math.min(mmax, dv / 295 + .3);
    this.tabs = V.phases.map(p => this.tab(p, mTop)); this.skinSetup();
  }
  private tab(p: Phase, mTop: number): Tab {
    const d = this.V.d, ae = p.aero, n = Math.min(NMa, Math.ceil(mTop / DM) + 2), F = () => new Float64Array(NMa * NZc), cd = F(), cdOn = F(), N = [0, 1, 2].map(() => new Float64Array(NMa)), at = ZC.map(z => atmosphere(d.launch.alt + z, d.launch.dT));
    // Fricción en 6 alturas y 1 de cada 2 Mach; el resto por interpolación.
    for (let i = 0; i < n; i++) { const M = Math.min(8, i * DM); N[0][i] = 0; for (let k = 0; k < NZc; k++) { if (i % 2 && i < n - 1 && M > 1.3) continue; const re = at[k].rho * at[k].a * Math.max(M, .02) / at[k].mu, q = ae.drag(M, re, 0), on = p.motor.Ae > 0 ? q.total - Math.min(q.base, q.base * p.motor.Ae / (Math.PI * ae.baseDia ** 2 / 4)) : q.total; cd[i * NZc + k] = q.total; cdOn[i * NZc + k] = on; } }
    const kc = d.cal?.cd ?? 1; if (kc !== 1) for (const c of [cd, cdOn]) for (let i = 0; i < c.length; i++) c[i] *= kc;
    for (let i = 1; i < n - 1; i += 2) if (i * DM > 1.3) for (let k = 0; k < NZc; k++) for (const c of [cd, cdOn]) c[i * NZc + k] = (c[(i - 1) * NZc + k] + c[(i + 1) * NZc + k]) / 2;
    for (let i = n; i < NMa; i++) for (let k = 0; k < NZc; k++) { cd[i * NZc + k] = cd[(n - 1) * NZc + k]; cdOn[i * NZc + k] = cdOn[(n - 1) * NZc + k]; }
    for (let i = 0; i < NMa; i++) { const [a, b, c] = ae.moments(i * DM); N[0][i] = a; N[1][i] = b; N[2][i] = c; }
    const T = p.motor.tEnd, Ft = new Float64Array((NT + 1) * NP), m = new Float64Array(NT + 1), cg = new Float64Array(NT + 1), I = new Float64Array(NT + 1);
    for (let i = 0; i <= NT; i++) { const t = T * i / NT, q = p.mass(p.ign + t); m[i] = q.m; cg[i] = q.cg; I[i] = q.Iyy; for (let k = 0; k < NP; k++) Ft[i * NP + k] = T > 0 ? p.motor.thrust(Math.min(T * .99999, t), this.pg * k / (NP - 1)) : 0; }
    // Curvas sólidas con picos: conserva el impulso exacto en la tabla.
    if (p.motor.q.type === 'solido') { let J = 0; for (let i = 1; i <= NT; i++) J += (Ft[i * NP] + Ft[(i - 1) * NP]) / 2 * T / NT; const k = p.motor.Itot / J; for (let i = 0; i < Ft.length; i++) Ft[i] *= k; }
    let flut = Infinity, cant = 0, finR = 0; for (const { f, r } of ae.g.fins) { flut = Math.min(flut, flutterConst(f, MATERIALS[f.mat].G)); if (Math.abs(f.cant) > 0) { cant = Math.abs(f.cant) * Math.PI / 180; finR = r + f.span * .45; } }
    return { A: ae.A, dref: ae.g.dref, dia: d.body.dia, cd, cdOn, n0: N[0], n1: N[1], n2: N[2], T, F: Ft, m, cg, I, ign: p.ign, dur: p.dur, mdotT: T > 0 ? p.motor.propMass / T : 0, xe: p.engineX, len: p.len, flut, cant, finR, cx: 1.1 * ae.plan / ae.A, xplan: ae.xplan };
  }
  /** Pieles vigiladas: [temperatura límite, ρ·c·espesor, x característico, última fase]. */
  private skins: [number, number, number, number][] = []; private Ts = new Float64Array(3);
  private skinSetup() { const d = this.V.d, sk = (mat: string, t: number, x: number, ph: number) => { const m = MATERIALS[mat]; this.skins.push([m.Tmax, m.rho * m.c * heatDepth(mat, t), Math.max(.02, x), ph]); }; if (d.nose.len > 0) sk(d.nose.mat, d.nose.wall, .3 * d.nose.len, 9); else sk('acero', .01, 1, -1); if (d.fins.n > 0) sk(d.fins.mat, d.fins.thick / 2, .3 * d.fins.root, 9); if (d.booster && d.booster.fins.n > 0) sk(d.booster.fins.mat, d.booster.fins.thick / 2, .3 * d.booster.fins.root, 0); }
  /** Vuelca el viento de este vuelo en dos tablas sobre el raíl (cada 200 m, y cada 2 m en los primeros 200). Devuelve la velocidad a la altura del raíl. */
  private wind(P: Pert): number {
    const L = this.V.d.launch, { wx, wy, fx, fy } = this, D = Math.PI / 180;
    if (!L.prof) { const W = Math.max(0, L.wind + P.wind), d = (L.windDir + P.windDir) * D, a = -W * Math.sin(d), b = -W * Math.cos(d), aW = this.a[5]; for (let i = 0; i <= NZ; i++) { wx[i] = a * aW[i]; wy[i] = b * aW[i]; } for (let i = 0; i <= 100; i++) { fx[i] = a * W0[i]; fy[i] = b * W0[i]; } return W; }
    const p = L.prof, key = p.mem?.length && P.mem !== undefined ? P.mem % p.mem.length : -1; let t = this.wm.get(key);
    if (!t) { const q = key < 0 ? p : p.mem![key]; t = [0, 1, 2, 3].map(j => new Float64Array(j < 2 ? NZ + 1 : 101)); for (let i = 0; i <= NZ; i++) { const [a, b] = windAt(p.z, q.u, q.v, i * DZ); t[0][i] = a; t[1][i] = b; } for (let i = 0; i <= 100; i++) { const [a, b] = windAt(p.z, q.u, q.v, i * 2); t[2][i] = a; t[3][i] = b; } this.wm.set(key, t); }
    const a = P.uL ?? 0, b = P.vL ?? 0, c = Math.cos(P.windDir * D), s = Math.sin(P.windDir * D), g = P.wind;
    const go = (X: Float64Array, Y: Float64Array, A: Float64Array, B: Float64Array, st: number) => { for (let i = 0; i < X.length; i++) { const f = i * st < 100 ? Math.max(.4, i * st / 100) : 1; let u = A[i], v = B[i]; if (g) { const m = Math.hypot(u, v) || 1, e = Math.max(0, m + g) / m; u *= e; v *= e; } X[i] = u * c + v * s + a * f; Y[i] = v * c - u * s + b * f; } };
    go(wx, wy, t[0], t[1], DZ); go(fx, fy, t[2], t[3], 2); const i = Math.min(100, L.rail / 2 | 0); return Math.hypot(fx[i], fy[i]);
  }
  private S = new Float64Array(24);
  /** Fuerzas en (tl, z, v) con el eje del cohete n. Escribe en S: a(3) M vr q m F D rho 1/a g iM fM it ft on r̂(3) N/m. */
  private rhs(k: Tab, P: Pert, rail: boolean, lifted: boolean, tl: number, zz: number, vx: number, vy: number, vz: number, nx: number, ny: number, nz: number, z0: number): void {
    const S = this.S, a = this.a, aR = a[0], aA = a[1], aP = a[2]; let h = (z0 + zz) / DZ; if (h < 0) h = 0; if (h > NZ - 1) h = NZ - 1; const ih = h | 0, fh = h - ih, rho = (aR[ih] + (aR[ih + 1] - aR[ih]) * fh) * P.rho, inva = aA[ih] + (aA[ih + 1] - aA[ih]) * fh, g = a[3][ih], pr = aP[ih] + (aP[ih + 1] - aP[ih]) * fh;
    let WX = 0, WY = 0; if (zz < DZ) { let u = zz / 2; if (u < 0) u = 0; const i = u >= 100 ? 99 : u | 0, f = u - i; WX = this.fx[i] + (this.fx[i + 1] - this.fx[i]) * f; WY = this.fy[i] + (this.fy[i + 1] - this.fy[i]) * f; } else { let u = zz / DZ; if (u > NZ - 1) u = NZ - 1; const i = u | 0, f = u - i; WX = this.wx[i] + (this.wx[i + 1] - this.wx[i]) * f; WY = this.wy[i] + (this.wy[i + 1] - this.wy[i]) * f; }
    const rx = vx - WX, ry = vy - WY, vr = Math.sqrt(rx * rx + ry * ry + vz * vz), M = vr * inva; let u = (tl - k.ign) / k.T * NT; const on = u >= 0 && u < NT && k.T > 0; if (!(u > 0)) u = 0; if (u > NT) u = NT; const it = u >= NT ? NT - 1 : u | 0, ft = u - it, m = (k.m[it] + (k.m[it + 1] - k.m[it]) * ft) * P.mass;
    let F = 0; if (on) { let pk = pr / this.pg * (NP - 1); if (pk > NP - 1) pk = NP - 1; const i = pk >= NP - 1 ? NP - 2 : pk | 0, f = pk - i, e = it * NP + i, T = k.F, Fa = T[e] + (T[e + 1] - T[e]) * f, Fb = T[e + NP] + (T[e + NP + 1] - T[e + NP]) * f; F = (Fa + (Fb - Fa) * ft) * P.thrust; }
    let c = M / DM; if (c > NMa - 1.001) c = NMa - 1.001; const iM = c | 0, fM = c - iM; let j = 0; while (j < NZc - 2 && zz > ZC[j + 1]) j++; let fz = (zz - ZC[j]) / (ZC[j + 1] - ZC[j]); if (fz < 0) fz = 0; if (fz > 1) fz = 1;
    const C = on ? k.cdOn : k.cd, e = iM * NZc + j, c0 = C[e] + (C[e + 1] - C[e]) * fz, c1 = C[e + NZc] + (C[e + NZc + 1] - C[e + NZc]) * fz, bl = M < .75 ? P.cdSub : M < .85 ? P.cdSub + (P.cdTr - P.cdSub) * (M - .75) * 10 : M < 1.15 ? P.cdTr : M < 1.3 ? P.cdTr + (P.cdSup - P.cdTr) * (M - 1.15) / .15 : P.cdSup, q = .5 * rho * vr * vr, D = q * k.A * (c0 + (c1 - c0) * fM) * bl, iv = vr > .1 ? 1 / vr : 0;
    S[3] = M; S[4] = vr; S[5] = q; S[6] = m; S[7] = F; S[8] = D; S[9] = rho; S[10] = inva; S[11] = g; S[12] = iM; S[13] = fM; S[14] = it; S[15] = ft; S[16] = on ? 1 : 0; S[17] = rx * iv; S[18] = ry * iv; S[19] = vz * iv;
    let f = (F - D) / m; if (rail) { f -= g * nz; if (f < 0 && !lifted) f = 0; S[0] = f * nx; S[1] = f * ny; S[2] = f * nz; S[20] = S[21] = 0; return; }
    const ex = nx - S[17], ey = ny - S[18], ez = nz - S[19], sa = Math.sqrt(ex * ex + ey * ey + ez * ez), N = q * k.A * ((k.n0[iM] + (k.n0[iM + 1] - k.n0[iM]) * fM) * (sa > .3 ? .3 + .21 / sa : 1) + k.cx * sa) / m; S[20] = N; S[21] = sa; S[0] = f * nx + N * ex; S[1] = f * ny + N * ey; S[2] = f * nz + N * ez - g;
  }
  private mark(i: number, ip: number, tp: number, nx: number, ny: number, nz: number, Wg: number) { const S = this.S, o = this.out; o[i] = ip; o[i + 1] = tp; o[i + 2] = S[3]; o[i + 3] = S[5]; o[i + 4] = S[7]; o[i + 5] = S[8]; o[i + 6] = Math.min(.35, Math.hypot(nx - S[17], ny - S[18], nz - S[19]) + Wg / Math.max(1, S[4])); }
  /** Vuela una vez. Devuelve this.out (se reutiliza en cada llamada). track recibe [t, z, x, y, v, M, F, D, margen, ω, ζ, giro, q, fase]. */
  fly(P: Pert = P0, track?: (r: number[]) => void): Float64Array {
    const o = this.out, S = this.S, L = this.V.d.launch, D2R = Math.PI / 180, aR = this.a[0], aP = this.a[2], aT = this.a[4], z0 = L.alt, th = (L.angle + P.angle) * D2R, hd = (L.heading + P.heading) * D2R, W = this.wind(P), { wx, wy, fx, fy } = this;
    const sk = this.skins, Tw = this.Ts, sT = [0, 0, 0]; Tw.fill(aT[Math.min(NZ, z0 / DZ) | 0]); let nx = Math.sin(th) * Math.sin(hd), ny = Math.sin(th) * Math.cos(hd), nz = Math.cos(th), rx = 0, ry = 0, rz = 0; o.fill(0); let minMg = 1e9, maxMg = -1e9, mgM = 0, fl = 1e9, dmin = 1e9, dmax = -1e9, sep = 9, qmax = 0, vmax = 0, mmax = 0, amax = 0, Tst = 0, loss = 0, mgQ = 0, t = 0, tp = 0, ip = 0, k = this.tabs[0], Tamb = 288, Mh = 0, x = 0, y = 0, z = 0, vx = 0, vy = 0, vz = 0, s = 0, rail = true, lifted = false, m1seen = false, ja = 0, hp = 0, qx = 0, qy = 0, qz = 0; const Wg = this.V.d.launch.gust ?? 8;
    const m0 = k.m[0] * P.mass; let tw = 0; for (let i = 0; i <= 6; i++) { const u = Math.min(NT, i * .06 / Math.max(k.T, 1e-9) * NT) | 0; tw = Math.max(tw, k.F[u * NP + NP - 1]); } o[6] = tw * P.thrust / m0 / 9.80665;
    for (let guard = 0; guard < 20000; guard++) {
      this.rhs(k, P, rail, lifted, tp, z, vx, vy, vz, nx, ny, nz, z0); const ax = S[0], ay = S[1], az = S[2], M = S[3], vr = S[4], q = S[5], m = S[6], iM = S[12] | 0, fM = S[13], it = S[14] | 0, ft = S[15], on = S[16] > 0, v = Math.sqrt(vx * vx + vy * vy + vz * vz); let wn2 = 0, dmp = 0;
      if (vr > 4) {
        const n0 = k.n0[iM] + (k.n0[iM + 1] - k.n0[iM]) * fM, n1 = k.n1[iM] + (k.n1[iM + 1] - k.n1[iM]) * fM, n2 = k.n2[iM] + (k.n2[iM + 1] - k.n2[iM]) * fM, cg = k.cg[it] + (k.cg[it + 1] - k.cg[it]) * ft, I = (k.I[it] + (k.I[it + 1] - k.I[it]) * ft) * P.mass, mg = (n1 / (n0 || 1e-9) + P.cp * k.len - cg) / k.dref; let wn = 0, ze = 0;
        if (q > 60) { if (mg < minMg) { minMg = mg; mgM = M; } if (mg > maxMg) maxMg = mg; }
        const arm = k.len - cg; const sa = S[21]; wn2 = q * k.A * (n0 * mg * k.dref * (sa > .3 ? .3 + .21 / sa : 1) + k.cx * sa * (k.xplan - cg)) / I; dmp = (.5 * S[9] * vr * k.A * Math.max(0, n2 - 2 * cg * n1 + cg * cg * n0) + (on ? k.mdotT * arm * arm : 0)) / I;
        if (wn2 > 0) { wn = Math.sqrt(wn2); ze = (dmp + q * k.A * n0 / (m * vr)) / (2 * wn); if (!rail && q > 200 && z < 3000) { if (ze < dmin) dmin = ze; if (ze > dmax) dmax = ze; } if (k.cant > 0 && !rail && q > 500) { const r = Math.abs(k.cant * vr / k.finR / wn - 1); if (r < sep) sep = r; } }
        if (q > qmax) { qmax = q; mgQ = mg; } if (M > mmax) mmax = M; if (!m1seen && M >= 1) { m1seen = true; o[12] = mg; } const hh = Math.min(NZ, (z0 + z) / DZ | 0); if (vr > 30) { const f = k.flut / Math.sqrt(aP[hh] * P.rho) / S[10] / vr; if (f < fl) fl = f; } const Ts = aT[hh] * (1 + .17 * M * M); if (Ts > Tst) Tst = Ts; Tamb = aT[hh]; Mh = M;
        if (track) track([t, z, x, y, v, M, S[7], S[8], mg, wn, ze, k.cant * vr / (k.finR || 1), q, ip]);
      } else if (track) track([t, z, x, y, v, M, S[7], S[8], NaN, 0, NaN, 0, q, ip]);
      if (v > vmax) vmax = v; const aa = Math.sqrt(ax * ax + ay * ay + (az + (rail ? 0 : S[11])) ** 2); if (aa > amax && lifted) { amax = aa; if (!rail) this.mark(42, ip, tp, nx, ny, nz, Wg); } if (!rail && q > 80 && vr > 15) { const e = Math.hypot(nx - S[17], ny - S[18], nz - S[19]) + Wg / vr, j = q * Math.min(.35, e); if (j > ja) { ja = j; this.mark(35, ip, tp, nx, ny, nz, Wg); } }
      const tb = k.ign + k.T; let h = tp < tb + .05 ? .05 : v > 60 ? .2 : .1; if (rail) h = v > 10 ? .02 : .04; if (tp + h > k.dur) h = Math.max(1e-4, k.dur - tp); if (tp < tb && tp + h > tb) h = tb - tp + 1e-6; if (tp < k.ign && tp + h > k.ign) h = k.ign - tp + 1e-6;
      // Calentamiento de la piel: placa plana turbulenta con temperatura de referencia de Eckert
      if (Mh > .8) { const Taw = Tamb * (1 + .178 * Mh * Mh), Tr = Tamb * (1 + .1 * Mh * Mh), c0 = .0296 * 1.25 * S[9] * vr * 1005 * Math.sqrt(Math.sqrt(Tamb / Tr)) * Math.sqrt(Tamb / Tr); for (let i = 0; i < sk.length; i++) { const w = sk[i]; if (ip > w[3]) continue; const Re = S[9] * vr * w[2] / 1.6e-5, H = c0 * Re ** -.2; Tw[i] = Taw + (Tw[i] - Taw) * Math.exp(-H * h / w[1]); if (Tw[i] > sT[i]) sT[i] = Tw[i]; } }
      // Cabeceo: solución exacta del oscilador amortiguado en el paso, con el viento relativo extrapolado a la mitad (segundo orden)
      let mx_ = nx, my_ = ny, mz_ = nz, med = false;
      if (!rail && vr > 4) {
        const u = hp > 0 ? h / 2 / hp : 0, gx = S[17] + (S[17] - qx) * u, gy = S[18] + (S[18] - qy) * u, gz = S[19] + (S[19] - qz) * u, ex = nx - gx, ey = ny - gy, ez = nz - gz; hp = h; qx = S[17]; qy = S[18]; qz = S[19]; let ax1 = nx, ay1 = ny, az1 = nz; if (ex * ex + ey * ey + ez * ez > 1e-9 || rx * rx + ry * ry + rz * rz > 1e-9) { const a = dmp / 2, d2 = wn2 - a * a; let c0 = 1, c1 = h, d0 = 0, d1 = 1; if (d2 > 1e-6) { const w = Math.sqrt(d2), E = Math.exp(-a * h), C = Math.cos(w * h) * E, Z = Math.sin(w * h) * E / w; c0 = C + a * Z; c1 = Z; d0 = -wn2 * Z; d1 = C - a * Z; } else { const w = Math.sqrt(Math.max(1e-9, -d2)), wh = Math.min(3, w * h), E = Math.exp(-a * h), C = Math.cosh(wh) * E, Z = Math.sinh(wh) * E / w; c0 = C + a * Z; c1 = Z; d0 = -wn2 * Z; d1 = C - a * Z; }
          ax1 = gx + c0 * ex + c1 * rx; ay1 = gy + c0 * ey + c1 * ry; az1 = gz + c0 * ez + c1 * rz; const b = rx, c = ry, e = rz; rx = d0 * ex + d1 * b; ry = d0 * ey + d1 * c; rz = d0 * ez + d1 * e; if (wn2 * h * h > .02) { // media exacta de la actitud en el paso: de x″ + d·x′ + ω²·x = 0, ∫x = −(Δx′ + d·Δx)/ω²
            const w = -1 / (wn2 * h); mx_ = gx + w * (rx - b + dmp * (ax1 - gx - ex)); my_ = gy + w * (ry - c + dmp * (ay1 - gy - ey)); mz_ = gz + w * (rz - e + dmp * (az1 - gz - ez)); const n = 1 / Math.sqrt(mx_ * mx_ + my_ * my_ + mz_ * mz_); mx_ *= n; my_ *= n; mz_ *= n; med = true; }
          const n = 1 / Math.sqrt(ax1 * ax1 + ay1 * ay1 + az1 * az1); ax1 *= n; ay1 *= n; az1 *= n; }
        if (!med) { mx_ = (nx + ax1) / 2; my_ = (ny + ay1) / 2; mz_ = (nz + az1) / 2; } nx = ax1; ny = ay1; nz = az1;
      }
      const px = vx + ax * h / 2, py = vy + ay * h / 2, pz = vz + az * h / 2; this.rhs(k, P, rail, lifted, tp + h / 2, z + vz * h / 2, px, py, pz, mx_, my_, mz_, z0); loss += S[8] / S[6] * h; const s0 = s, z1 = z, vz1 = vz;
      x += px * h; y += py * h; z += pz * h; s += Math.sqrt(px * px + py * py + pz * pz) * h; vx += S[0] * h; vy += S[1] * h; vz += S[2] * h; t += h; tp += h; if (vz > .1) lifted = true;
      if (rail && s >= L.rail) { rail = false; const vv = Math.sqrt(vx * vx + vy * vy + vz * vz); o[5] = v + (vv - v) * (L.rail - s0) / (s - s0); const cg = k.cg[it], i = Math.min(NMa - 1, o[5] * S[10] / DM | 0); o[11] = (k.n1[i] / (k.n0[i] || 1e-9) + P.cp * k.len - cg) / k.dref; const C1 = .5 * S[9] * o[5] ** 2 * k.A * k.n0[i] * o[11] * k.dref; o[17] = C1 > 0 ? Math.sqrt(C1 / (k.I[it] * P.mass)) / (2 * Math.PI) : 0; o[18] = Math.atan2(W * .97, o[5]) / D2R; }
      if (on && !rail && tp >= tb) o[30] = Math.acos(Math.max(-1, Math.min(1, nz))) / D2R;
      if (ip > 0 && tp >= k.ign && tp - h < k.ign) o[28] = Math.sqrt(vx * vx + vy * vy + vz * vz);
      if (tp >= k.dur && ip < this.tabs.length - 1) { o[26] = z; o[27] = o[28] = Math.sqrt(vx * vx + vy * vy + vz * vz); tp = 0; k = this.tabs[++ip]; const q = this.sep; q[0] = x; q[1] = y; q[2] = z; q[3] = vx; q[4] = vy; q[5] = vz; q[6] = t; }
      if (lifted && vz <= 0 && !rail && ip === this.tabs.length - 1) { const f = vz1 / Math.max(1e-9, vz1 - vz); z = z1 + vz1 * f * h * .5; break; }
      if (!lifted && t > this.tabs[0].T + .5) break; if (lifted && rail && vz < 0) break; if (z < -5) break;
    }
    if (this.bst && ip > 0) this.drop(P);
    const zA = lifted ? Math.max(0, z) : 0; o[0] = zA; o[1] = vmax; o[2] = mmax; o[3] = amax / 9.80665; o[4] = qmax; o[7] = t; o[8] = minMg > 1e8 ? 0 : minMg; o[9] = maxMg < -1e8 ? 0 : maxMg; o[10] = mgM; if (!m1seen) o[12] = o[8]; o[13] = fl > 1e8 ? 99 : fl; o[14] = Tst; o[15] = dmin > 1e8 ? 0 : dmin; o[16] = dmax < 0 ? 0 : dmax; o[19] = sep; o[20] = Math.sqrt(vx * vx + vy * vy); o[21] = x; o[22] = y; o[29] = loss; o[31] = mgQ; { let q = 1e9; for (let i = 0; i < sk.length; i++) if (sk[i][3] >= 0) q = Math.min(q, sk[i][0] - (sT[i] || Tw[i])); o[32] = sT[0] || Tw[0]; o[33] = Math.max(sT[1] || Tw[1], sT[2]); o[34] = q > 1e8 ? 500 : q; }
    if (P.fail && zA > 0) { // caída balística: masa puntual con el eje alineado con el viento relativo
      vz = 0; z = zA; for (let g = 0; g < 20000 && z > 0; g++) { const h = .1, lo = z < DZ, wi = lo ? Math.min(100, Math.max(0, z / 2)) | 0 : Math.min(NZ, z / DZ) | 0, ux = vx - (lo ? fx : wx)[wi], uy = vy - (lo ? fy : wy)[wi], n = 1 / Math.max(1e-6, Math.sqrt(ux * ux + uy * uy + vz * vz)); this.rhs(k, P, false, true, k.ign + k.T + 1, z, vx, vy, vz, ux * n, uy * n, vz * n, z0); const f = -vz * h > z && vz < 0 ? z / -vz : h; vx += S[0] * f; vy += S[1] * f; vz += S[2] * f; x += vx * f; y += vy * f; z += vz * f; t += f; if (f < h) break; } o[24] = Math.sqrt(vx * vx + vy * vy + vz * vz); o[23] = Math.sqrt(x * x + y * y); o[49] = x; o[50] = y; o[25] = t; return o; }
    // Descenso a velocidad límite, por capas
    const R = this.V.d.rec, w = this.mDry * P.mass * 9.80665; let zd = zA;
    // La velocidad horizontal del apogeo tarda unos segundos en igualarse al viento: se integra hasta que el paracaídas manda.
    { let uz = 0; for (let g = 0; g < 32 && zd > 0; g++) { const h = .25, ih = Math.min(NZ - 1, (z0 + zd) / DZ | 0), main = zd <= R.mainAlt, cds = (R.drogueCdS + (main ? R.mainCdS : 0)) * Math.min(1, g * h + .125) * P.cds + this.Adry * TUMBLE, lo = zd < DZ, wi = lo ? Math.min(100, zd / 2) | 0 : Math.min(NZ, zd / DZ) | 0, WX = (lo ? fx : wx)[wi], WY = (lo ? fy : wy)[wi], rx = vx - WX, ry = vy - WY, b = aR[ih] * P.rho * cds / (2 * this.mDry * P.mass), den = 1 + b * Math.sqrt(rx * rx + ry * ry + uz * uz) * h; vx = WX + rx / den; vy = WY + ry / den; uz = (uz - 9.80665 * h) / den; x += vx * h; y += vy * h; zd += uz * h; t += h; o[24] = -uz; } if (zd < 0) zd = 0; }
    while (zd > 0) { const main = zd <= R.mainAlt, dz = Math.min(zd, main ? 100 : Math.min(DZ, Math.max(1, zd - R.mainAlt))), zm = zd - dz / 2, ih = Math.min(NZ - 1, (z0 + zm) / DZ | 0), cds = (R.drogueCdS + (main ? R.mainCdS : 0)) * P.cds + this.Adry * TUMBLE, vt = Math.sqrt(2 * w / (aR[ih] * P.rho * cds)), dt = dz / vt, lo = zm < DZ, wi = lo ? Math.min(100, zm / 2) | 0 : Math.min(NZ, zm / DZ) | 0; x += (lo ? fx : wx)[wi] * dt; y += (lo ? fy : wy)[wi] * dt; t += dt; zd -= dz; o[24] = vt; }
    o[23] = Math.sqrt(x * x + y * y); o[49] = x; o[50] = y; o[25] = t; return o;
  }
  private drop(P: Pert) {
    const o = this.out, B = this.bb ??= boosterBody(this.V), b = this.V.d.booster!; if (!B) return; const { wx, wy, fx, fy } = this, z0 = this.V.d.launch.alt, [aR, aA] = this.a, at = (A: Float64Array, z: number) => { const h = Math.min(NZ - 1.001, Math.max(0, z / DZ)), i = h | 0; return A[i] + (A[i + 1] - A[i]) * (h - i); }, w = (lo: Float64Array, hi: Float64Array, z: number) => z < DZ ? lo[Math.min(100, Math.max(0, z / 2)) | 0] : at(hi, z);
    const E: Env = { rho: z => at(aR, z0 + z), ia: z => at(aA, z0 + z), wx: z => w(fx, wx, z), wy: z => w(fy, wy, z), alt: z0 }, F = boosterFall(B, this.sep, this.sep[6], E, { cds: P.fail ? 0 : b.cds, open: b.open ?? 0, kc: P.cds, km: P.mass, kd: P.cdSub * (this.V.d.cal?.cd ?? 1), kr: P.rho }); o[IX.xBst] = F.x; o[IX.yBst] = F.y; o[IX.vBst] = F.v;
  }
  flight(P?: Pert): Flight { const r = this.fly(P); return Object.fromEntries(OUT.map((k, i) => [k, r[i]])) as Flight; }
}
