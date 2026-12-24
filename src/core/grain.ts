/**
 * Balística interna de motores sólidos.
 *  - Ley de Piobert: la superficie avanza en capas paralelas. La sección se resuelve con la distancia exacta de cada punto al canal,
 *    así cualquier forma sale del mismo algoritmo; perímetro = dA/dy.
 *  - Ley de Vieille r = a·p^n por tramos de presión, como en la hoja SRM de R. Nakka.
 *  - Caras de los segmentos (BATES): Ab = Ns·[P(y)(L-2y) + 2·Ap(y)], la extensión del proyecto de Combustió i Propulsió (UPC-ESEIAAT, 2026).
 *  - Equilibrio de cámara en cada paso, erosión de garganta y cola de apagado exponencial.
 */
import { interp } from './math.ts';
import { divLen, divLoss, thrustCoef, machExit, machNear } from './nozzle.ts';
import { MATERIALS, type GrainProp, type GrainKind, type Propellant } from './types.ts';
const seg = (t: [number, number, number][]) => t.map(([p1, a, n]) => ({ p1: p1 * 1e6, a: a * 1e-3 * 1e6 ** -n, n })); // [MPa, mm/s] -> SI
export const PROPELLANTS: Record<string, Propellant> = {
  KNSB: { name: 'KNSB (KNO3/sorbitol)', rho: 1750, T: 1520, M: 39.9, k: 1.1361, tabs: seg([[.807, 10.708, .625], [1.5, 8.763, -.314], [3.79, 7.852, -.013], [7.03, 3.907, .535], [99, 9.653, .064]]), note: 'Coeficientes publicados por R. Nakka' },
  KNDX: { name: 'KNDX (KNO3/dextrosa)', rho: 1785, T: 1625, M: 42.39, k: 1.1308, tabs: seg([[.779, 8.875, .619], [2.57, 7.553, -.009], [5.93, 3.841, .688], [8.5, 17.2, -.148], [99, 4.775, .442]]), note: 'Coeficientes publicados por R. Nakka' },
  KNSU: { name: 'KNSU (KNO3/sacarosa)', rho: 1800, T: 1720, M: 41.98, k: 1.133, tabs: seg([[99, 8.26, .319]]), note: 'Coeficientes publicados por R. Nakka' },
  APCP: { name: 'AP/HTPB/Al, valores típicos', rho: 1750, T: 3000, M: 26, k: 1.19, tabs: seg([[99, 3.87, .35]]), note: 'Orden de magnitud: 7,6 mm/s a 6,9 MPa. Sustitúyelo por datos de tu lote' },
  ADN: { name: 'ADN/AN/GAP/Al 40/17/25/18', rho: 1690, T: 2860, M: 24.2, k: 1.142, tabs: [{ p1: 99e6, a: 7.7e-7, n: .62 }], note: 'Proyecto UPC de cohete sonda; velocidad de Gettwert et al. (2017)' },
};
export const propellantOf = (q: GrainProp): Propellant => q.custom ?? PROPELLANTS[q.prop] ?? PROPELLANTS.KNSB;
export const rate = (P: Propellant, p: number) => { for (const t of P.tabs) if (p <= t.p1) return t.a * p ** t.n; const t = P.tabs[P.tabs.length - 1]; return t.a * p ** t.n; };
export const cstarOf = (P: Propellant) => { const g = P.k, R = 8314.46 / P.M; return Math.sqrt(R * P.T) / (Math.sqrt(g) * (2 / (g + 1)) ** ((g + 1) / (2 * (g - 1)))); };
export const GRAINS: Record<GrainKind, { name: string; law: string; use: string }> = {
  bates: { name: 'BATES', law: 'Neutro o algo regresivo', use: 'El más sencillo y predecible. Con L ≈ 1,5·D + 0,5·d queda casi neutro.' },
  tubular: { name: 'Tubular (extremos inhibidos)', law: 'Progresivo', use: 'El empuje crece mientras el cohete pierde masa: vigila la aceleración final.' },
  frontal: { name: 'Combustión frontal (perpendicular)', law: 'Neutro, empuje bajo y largo', use: 'Quema como un cigarrillo. Fracción de carga máxima; la pared queda expuesta mucho tiempo.' },
  estrella: { name: 'Estrella', law: 'Neutro', use: 'Mucha área con canal pequeño; deja residuo en las puntas.' },
  finocyl: { name: 'Finocyl (ranuras radiales)', law: 'Progresivo, con arranque fuerte', use: 'Permite dos niveles de empuje según ancho y profundidad de ranura.' },
  excentrico: { name: 'Excéntrico (moon burner)', law: 'Progresivo al principio y regresivo al final', use: 'Quemado largo con poco empuje; el CG se desplaza lateralmente.' },
  ranura: { name: 'Ranura en C', law: 'Regresivo', use: 'Fácil de mecanizar; expone la carcasa pronto.' },
  varilla: { name: 'Varilla y tubo', law: 'Muy neutro', use: 'Necesita sujetar la varilla central.' },
};
/** Sección 2D: área de propelente Ap(y) y perímetro que quema P(y), en metros. Con caché por geometría. */
export interface Section { y: Float64Array; Ap: Float64Array; Per: Float64Array; web: number; dist?: Float32Array; N: number }
const cache = new Map<string, Section>();
export function section(q: GrainProp, N = 140): Section {
  const G = q.grain, R = G.D / 2, key = [G.kind, G.D, G.core, G.pts, G.depth, G.width, G.offset, N].join(); const hit = cache.get(key); if (hit) return hit;
  let s: Section; const ny = 121, exact = (web: number, P: (y: number) => number, A: (y: number) => number) => { const y = new Float64Array(ny), Ap = new Float64Array(ny), Per = new Float64Array(ny); for (let i = 0; i < ny; i++) { y[i] = web * i / (ny - 1); Per[i] = P(y[i]); Ap[i] = Math.max(0, A(y[i])); } return { y, Ap, Per, web, N }; };
  const r = G.core / 2;
  if (G.kind === 'bates' || G.kind === 'tubular') s = exact(Math.max(1e-4, R - r), y => 2 * Math.PI * (r + y), y => Math.PI * (R * R - (r + y) ** 2));
  else if (G.kind === 'frontal') s = exact(1, () => 0, () => Math.PI * R * R);
  else if (G.kind === 'varilla') { const ri = r, gap = Math.max(1e-3, G.width), ro = ri + gap, web = Math.max(1e-4, Math.max(ri, R - ro)); s = exact(web, y => 2 * Math.PI * ((y < ri ? ri - y : 0) + (ro + y < R ? ro + y : 0)), y => Math.PI * (Math.max(0, ri - y) ** 2 + Math.max(0, R * R - (ro + y) ** 2))); }
  else s = raster(G, N, ny);
  if (cache.size > 400) cache.clear(); cache.set(key, s); return s;
}
/** Distancia exacta de un punto al canal (0 dentro). La unión de formas simples da el mínimo de sus distancias, así el frente de quemado no arrastra ruido de píxel. */
export function portDist(G: GrainProp['grain'], x: number, y: number): number {
  const r = Math.hypot(x, y), rc = G.core / 2, c = Math.max(0, r - rc), box = (u: number, v: number, L: number, w: number) => Math.hypot(Math.max(u - L, 0, -u), Math.max(Math.abs(v) - w / 2, 0)); switch (G.kind) {
    case 'excentrico': return Math.max(0, Math.hypot(x - G.offset, y) - rc);
    case 'ranura': return Math.min(c, box(x, y, G.D, G.width));
    case 'finocyl': { const n = Math.max(1, Math.round(G.pts)), a = Math.atan2(y, x), p = 2 * Math.PI / n, d = a - p * Math.round(a / p); return Math.min(c, box(r * Math.cos(d), r * Math.sin(d), rc + G.depth, G.width)); }
    case 'estrella': { const n = Math.max(3, Math.round(G.pts)), a = Math.atan2(y, x), p = 2 * Math.PI / n, d = Math.abs(a - p * Math.round(a / p)), u = r * Math.cos(d), v = r * Math.sin(d), L = rc + G.depth, ub = rc * Math.cos(p / 2), m = (G.width / 2) / Math.max(1e-6, L - ub); /* lado: v = m(L - u) */ if (u < L && v <= m * (L - u)) return 0; const t = Math.min(1, Math.max(0, ((L - u) + m * v) / (1 + m * m) / L)), qx = L - t * L, qy = m * t * L; return Math.min(c, Math.hypot(u - qx, v - qy)); }
    default: return c; }
}
function raster(G: GrainProp['grain'], N: number, ny: number): Section {
  const R = G.D / 2, h = 2 * R / N, at = (i: number) => (i + .5) * h - R, dist = new Float32Array(N * N), D: number[] = []; let web = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i, x = at(i), y = at(j); if (Math.hypot(x, y) >= R) { dist[k] = -1; continue; } const d = portDist(G, x, y); dist[k] = d; if (d > web) web = d; D.push(d); }
  web += h * .3; const y = new Float64Array(ny), H = new Float64Array(ny + 1), Ap = new Float64Array(ny), Per = new Float64Array(ny), dy = web / (ny - 1), px = h * h; for (let i = 0; i < ny; i++) y[i] = i * dy;
  // Cada píxel reparte su área en una franja del ancho del píxel, no en un punto. area(y) = Σ área con distancia > y.
  for (const d of D) { const a = Math.max(0, d - h / 2), b = d + h / 2; if (d <= 0) { continue; } for (let i = 0; i < ny; i++) { if (y[i] <= a) Ap[i] += px; else if (y[i] < b) Ap[i] += px * (b - y[i]) / h; else break; } } void H;
  const w = Math.max(2, Math.ceil(1.3 * h / dy)); for (let i = 0; i < ny; i++) { const a = Math.max(0, i - w), b = Math.min(ny - 1, i + w); Per[i] = b > a ? (Ap[a] - Ap[b]) / (y[b] - y[a]) : 0; }
  // Junto al canal la ventana es asimétrica: se prolonga la recta de los primeros puntos limpios.
  const c0 = Math.min(ny - 3, w + Math.ceil(h / dy)), sl = (Per[Math.min(ny - 1, c0 + 6)] - Per[c0]) / 6; for (let i = 0; i < c0; i++) Per[i] = Per[c0] - sl * (c0 - i); let I = 0; for (let i = 1; i < ny; i++) I += (Per[i] + Per[i - 1]) / 2 * dy; const A0 = Ap[0], f = A0 / Math.max(1e-12, I); for (let i = 0; i < ny; i++) Per[i] *= f; Ap[0] = A0; for (let i = 1; i < ny; i++) Ap[i] = Math.max(0, Ap[i - 1] - (Per[i] + Per[i - 1]) / 2 * dy);
  return { y, Ap, Per, web, dist, N };
}
export interface GrainRun { t: number[]; pc: number[]; mdot: number[]; At: number[]; Ab: number[]; Kn: number[]; rb: number[]; mp: number[]; F0: number[]; mp0: number; pmax: number; pavg: number; tb: number; web: number; J: number; Kn0: number; volLoad: number; /** Mach de salida en cada paso (cambia si la garganta se erosiona). */ M: number[]; residual: number; sat: Section; c: number; g: number; Me: number; lam: number; G0: number; prog: number; Lcase: number; mCase: number; mNoz: number; warn: string[] }
/** Simula el motor. J = garganta/canal (por encima de ~0,6 aparece combustión erosiva). */
export function burnGrain(q: GrainProp, pa = 101325, n = 160, N = 140): GrainRun {
  const P = propellantOf(q), G = q.grain, S = section(q, N), R = G.D / 2, Ag = Math.PI * R * R, c = cstarOf(P) * q.etaC, g = P.k, Me = machExit(q.eps, g), Ns = Math.max(1, Math.round(G.seg)), faces = G.kind === 'bates' ? true : G.endsBurn;
  const front = G.kind === 'frontal', web = front ? G.L * Ns : Math.min(S.web, faces ? G.L / 2 : 1e9), area = (y: number) => front ? (y < web ? Ag : 0) : y >= web ? 0 : Ns * (interp(S.y, S.Per, y) * (faces ? Math.max(0, G.L - 2 * y) : G.L) + (faces ? 2 * interp(S.y, S.Ap, y) : 0)), vol = (y: number) => front ? Ag * Math.max(0, web - y) : Ns * interp(S.y, S.Ap, y) * (faces ? Math.max(0, G.L - 2 * y) : G.L);
  const o: GrainRun = { t: [], pc: [], mdot: [], At: [], Ab: [], Kn: [], rb: [], mp: [], F0: [], M: [], mp0: vol(0) * P.rho, pmax: 0, pavg: 0, tb: 0, web, J: 0, Kn0: 0, volLoad: vol(0) / (Ag * G.L * Ns), residual: 0, sat: S, c, g, Me, lam: divLoss(1, q.eps, q.noz), G0: 0, prog: 1, Lcase: 0, mCase: 0, mNoz: 0, warn: [] };
  let Mx = Me, ex = q.eps; let y = 0, t = 0, At = Math.PI * q.dt ** 2 / 4, p = 1e5, Ab0 = 0, Abm = 0; const At0 = At, solve = (Ab: number) => { const k = P.rho * c * Ab / At; let lo = 2e4, hi = 60e6; for (let i = 0; i < 24; i++) { const m = Math.sqrt(lo * hi); if (k * rate(P, m) > m) lo = m; else hi = m; } return Math.sqrt(lo * hi); }, eIt = P.tabs.length > 1;
  const push = (Ab: number, r: number, md: number) => { o.t.push(t); o.pc.push(p); o.At.push(At); o.Ab.push(Ab); o.Kn.push(Ab / At); o.rb.push(r); o.mdot.push(md); o.mp.push(vol(y) * P.rho); const eps = q.eps * At0 / At, F = p > pa * 1.05 ? q.etaN * o.lam * thrustCoef(g, eps, p, pa, At === At0 ? Me : (Mx = machNear(eps, g, ex, Mx), ex = eps, Mx)) * p * At : 0; o.F0.push(Math.max(0, F)); o.M.push(At === At0 ? Me : (Mx = machNear(eps, g, ex, Mx), ex = eps, Mx)); };
  for (let i = 0; i < n && y < web; i++) {
    const Ab = area(y); p = eIt ? solve(Ab) : Math.max(2e4, (P.rho * c * Ab / At * P.tabs[0].a) ** (1 / (1 - P.tabs[0].n))); const r = rate(P, p); if (!i) { Ab0 = Ab; o.Kn0 = Ab / At; } if (y < .9 * web) Abm = Math.max(Abm, Ab); if (p < 1.2e5 && i > 3) break;
    push(Ab, r, p * At / c); const dy = Math.min(web - y + 1e-9, web / n), dt = dy / r; y += dy; t += dt; At = Math.PI / 4 * (Math.sqrt(4 * At / Math.PI) + 2 * q.ero * (p / 6.9e6) ** .8 * dt) ** 2;
  }
  o.tb = t; o.residual = Math.max(0, vol(Math.min(y, web - 1e-9))) / Math.max(1e-12, vol(0)); // cola: la cámara se vacía con τ = V·c*/(At·R·T)
  const Vc = Ag * G.L * Ns, tau = Math.max(.01, Vc * c / (At * 8314.46 / P.M * P.T)); const p1 = p; y = web; for (let i = 1; i <= 8 && p > 1.2e5; i++) { const s = i / 8 * 3.5; p = p1 * Math.exp(-s); t = o.tb + tau * s; push(0, 0, p * At / c); }
  o.t.push(t + 1e-3); for (const a of [o.pc, o.mdot, o.Ab, o.Kn, o.rb, o.F0]) a.push(0); o.At.push(At); o.mp.push(0); o.M.push(Mx);
  o.pmax = Math.max(...o.pc); let I = 0; for (let i = 1; i < o.t.length; i++) if (o.t[i] <= o.tb) I += (o.pc[i] + o.pc[i - 1]) / 2 * (o.t[i] - o.t[i - 1]); o.pavg = I / o.tb; o.prog = Abm / Math.max(1e-12, Ab0);
  const port = front ? Infinity : Ag - S.Ap[0]; o.J = At0 / port; o.G0 = o.mdot[0] / port; o.Lcase = (G.L + G.gapSeg) * Ns + .3 * G.D + (front ? .05 : 0);
  const D = G.D + 2 * q.liner, m = MATERIALS[q.caseMat], w = Math.max(.0012, 1.15 * o.pmax * D / 2 * q.fs / m.yield); o.mCase = m.rho * w * (Math.PI * D * o.Lcase + 2 * 1.084 * Math.PI * D * D / 4) * 1.1 + 1100 * q.liner * Math.PI * D * o.Lcase; const De = q.dt * Math.sqrt(q.eps); o.mNoz = 1700 * Math.PI * (q.dt + De) / 2 * (divLen(q.dt / 2, q.eps, q.noz) + .6 * q.dt) * (.004 + .05 * q.dt) + 1700 * .5 * (D - q.dt) / 2 * Math.PI * (D + q.dt) / 2 * .012 + .05;
  if (o.J > .6) o.warn.push('La garganta es demasiado grande para el canal (J > 0,6): habrá combustión erosiva'); if (o.volLoad > .95 && !front) o.warn.push('Canal casi cerrado'); if (P.tabs.some(k => k.n > .8)) o.warn.push('Exponente n alto: presión inestable'); if (o.pmax < 1e6) o.warn.push('Presión por debajo de 10 bar: el quemado puede apagarse'); return o;
}
export const caseWall = (q: GrainProp, pmax: number) => Math.max(.0012, 1.15 * pmax * (q.grain.D / 2 + q.liner) * q.fs / MATERIALS[q.caseMat].yield);
export const grainDefault = (o: Partial<GrainProp> = {}): GrainProp => ({ type: 'grano', grain: { kind: 'bates', D: .098, L: .16, seg: 4, gapSeg: .002, core: .036, pts: 6, depth: .015, width: .006, offset: .015, endsBurn: false }, prop: 'KNSB', dt: .021, eps: 8, etaC: .95, etaN: .95, ero: 0, caseMat: 'aluminio', fs: 2, liner: .002, ...o });
/** Garganta que da la presión máxima pedida, con el grano fijo. */
export function throatFor(q: GrainProp, pmax: number): number { let a = .002, b = q.grain.D * .9; for (let i = 0; i < 22; i++) { const m = (a + b) / 2; if (burnGrain({ ...q, dt: m, ero: 0 }, 101325, 50).pmax > pmax) a = m; else b = m; } return (a + b) / 2; }
