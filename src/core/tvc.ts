/**
 * Diseño de control vectorial del empuje a partir de una maniobra.
 *  1. Con la trayectoria se linealiza el cabeceo en cada instante: θ'' = a·θ - c·θ' + b·δ (a aerodinámico, b = T·L/I).
 *  2. Ganancias programadas en el tiempo: LQR con pesos de Bryson o PD por ancho de banda.
 *  3. Deflexión estática por causas (viento, programa de actitud, desalineación) y deflexión real en el vuelo de 6 GDL.
 *  4. Se busca la deflexión mínima que cumple los requisitos y el mapa deflexión máxima × velocidad del actuador.
 */
import { fly, type Series, type Summary } from './flight.ts';
import { Kernel, P0 } from './kernel.ts';
import { Vehicle, fitLength } from './vehicle.ts';
import { atmosphere } from './atmosphere.ts';
import { interp, clamp } from './math.ts';
import { bending, filterLag, flexLoop, shapeAt, slopeAt, type Filter, type Mode } from './modes.ts';
import type { Design } from './types.ts';
export interface Maneuver { kind: 'vertical' | 'programa'; /** Inclinación final del programa [°]. */ tilt: number; t0: number; t1: number; wind: number; gust: number; tg: number; dg: number; /** Desalineación del empuje [°]. */ mis: number; /** Error de actitud admisible en cualquier momento y al apagado [°]. */ err: number; end: number; fins: boolean }
export interface Actuator { max: number; rate: number; tau: number; method: 'lqr' | 'pd'; wc: number; zeta: number; /** Retardo de cálculo y sensores [s]. */ delay: number; /** Posición de la unidad inercial, en fracción del largo de la etapa superior desde la punta. */ imu?: number; /** Filtro de flexión, sintonizado a rel veces la frecuencia calculada en cada instante. */ filter?: { kind: Filter['kind']; rel: number } }
const FM = new WeakMap<Vehicle, { t: number[]; f: number[] }>();
/** Frecuencia de flexión a lo largo de la combustión. */
export function modeFreq(V: Vehicle): { t: number[]; f: number[] } { let o = FM.get(V); if (!o) { o = { t: [], f: [] }; let t0 = 0; V.phases.forEach((p, ip) => { const T = p.burnEnd; for (let i = 0; i <= 6; i++) { o!.t.push(t0 + T * i / 6 + (i ? 0 : 1e-6 * ip)); o!.f.push(bending(V, ip, T * i / 6).f); } t0 += p.dur; }); FM.set(V, o); } return o; }
const filterOf = (V: Vehicle, A: Actuator, t: number): Filter | undefined => { const F = A.filter; if (!F || F.kind === 'ninguno') return undefined; const q = modeFreq(V); return { kind: F.kind, f: F.rel * interp(q.t, q.f, t) }; };
/** Retardo que ve el lazo rígido: cálculo, sensores y filtro. Sin instante, el peor de la combustión. */
const lagOf = (V: Vehicle, A: Actuator, t?: number) => A.delay + (A.filter && A.filter.kind !== 'ninguno' ? filterLag(t === undefined ? { kind: A.filter.kind, f: A.filter.rel * Math.min(...modeFreq(V).f) } : filterOf(V, A, t)) : 0);
export const MANEUVER: Maneuver = { kind: 'vertical', tilt: 20, t0: 1, t1: 5, wind: 5, gust: 8, tg: 2, dg: .8, mis: .3, err: 8, end: 3, fins: true };
export const ACTUATOR: Actuator = { max: 5, rate: 60, tau: .03, method: 'lqr', wc: 6, zeta: .8, delay: .01 };
export interface Plant { t: number[]; a: number[]; b: number[]; c: number[]; kp: number[]; kd: number[]; ka: number[]; trim: number[]; prog: number[]; mis: number[]; v: number[]; T: number[]; L: number[]; I: number[]; pm: number[]; gm: number[]; wcg: number[] }
const D = Math.PI / 180;
export const vehicleFor = (d: Design, m: Maneuver, A: Actuator) => { const e = structuredClone(d); if (!m.fins) { e.fins.n = 0; if (e.booster) e.booster.fins.n = 0; } e.tvc = { on: true, max: A.max, rate: A.rate, kp: 0, kd: 0 }; e.launch.wind = m.wind; delete e.launch.prof; if (m.kind === 'vertical') e.launch.angle = 0; return new Vehicle(fitLength(e)); };
export const burnOf = (V: Vehicle) => { const p = V.phases[V.phases.length - 1]; return (V.phases.length > 1 ? V.phases[0].dur : 0) + p.burnEnd; };
/** Programa de actitud [rad]: vertical, o rampa coseno hasta la inclinación pedida. */
export const refOf = (d: Design, m: Maneuver) => { const th0 = m.kind === 'vertical' ? 0 : d.launch.angle * D, th1 = m.kind === 'vertical' ? 0 : m.tilt * D; return (t: number) => th0 + (th1 - th0) * (t <= m.t0 ? 0 : t >= m.t1 ? 1 : .5 - .5 * Math.cos(Math.PI * (t - m.t0) / (m.t1 - m.t0))); };
/** Solución estabilizante de la ecuación de Riccati por la función signo del hamiltoniano (3 estados, 1 entrada). */
function care(A: number[][], B: number[], Q: number[], R: number): number[] {
  const n = 3, H: number[][] = Array.from({ length: 6 }, () => Array(6).fill(0)); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { H[i][j] = A[i][j]; H[i][j + n] = -B[i] * B[j] / R; H[i + n][j] = i === j ? -Q[i] : 0; H[i + n][j + n] = -A[j][i]; }
  const inv = (M: number[][]) => { const m = M.length, a = M.map((r, i) => [...r, ...r.map((_, j) => +(i === j))]); let ld = 0; for (let c = 0; c < m; c++) { let p = c; for (let r = c + 1; r < m; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r; [a[c], a[p]] = [a[p], a[c]]; const v = a[c][c] || 1e-300; ld += Math.log(Math.abs(v)); for (let j = 0; j < 2 * m; j++) a[c][j] /= v; for (let r = 0; r < m; r++) if (r !== c) { const f = a[r][c]; if (f) for (let j = 0; j < 2 * m; j++) a[r][j] -= f * a[c][j]; } } return { I: a.map(r => r.slice(m)), ld }; };
  let W = H; for (let k = 0; k < 40; k++) { const { I, ld } = inv(W), g = Math.exp(-ld / 6); let e = 0; const N = W.map((r, i) => r.map((v, j) => { const x = .5 * (g * v + I[i][j] / g); e = Math.max(e, Math.abs(x - v) / (1 + Math.abs(v))); return x; })); W = N; if (e < 1e-10) break; }
  // [W12; W22 + I]·P = -[W11 + I; W21], por mínimos cuadrados
  const L: number[][] = [], G: number[][] = []; for (let i = 0; i < 6; i++) { L.push([0, 1, 2].map(j => W[i][j + 3] + (i - 3 === j ? 1 : 0))); G.push([0, 1, 2].map(j => -(W[i][j] + (i === j ? 1 : 0)))); }
  const LL = [0, 1, 2].map(i => [0, 1, 2].map(j => L.reduce((s, r) => s + r[i] * r[j], 0))), LG = [0, 1, 2].map(i => [0, 1, 2].map(j => L.reduce((s, r, k) => s + r[i] * G[k][j], 0))), J = inv(LL).I, P = J.map(r => [0, 1, 2].map(j => r[0] * LG[0][j] + r[1] * LG[1][j] + r[2] * LG[2][j])); return [0, 1, 2].map(j => (B[0] * P[0][j] + B[1] * P[1][j] + B[2] * P[2][j]) / R);
}
/** LQR con el actuador dentro del modelo. Pesos de Bryson: el error y la deflexión admisibles valen 1. Devuelve [kθ, kω, kδ]. */
export const lqr = (a: number, b: number, c: number, tau: number, err: number, max: number) => care([[0, 1, 0], [a, -c, b], [0, 0, -1 / tau]], [0, 0, 1 / tau], [1 / err ** 2, 0, 1 / max ** 2], 1 / max ** 2);
/** Márgenes del lazo abierto en la orden del actuador: [b(kθ + kω·s)/(s² + c·s - a) + kδ]·e^(-sT)/(τs + 1). gm = el menor de los dos (subir o bajar ganancia). */
export function margins(a: number, b: number, c: number, kp: number, kd: number, ka: number, tau: number, T: number): { pm: number; gm: number; wc: number } {
  let pm = NaN, gm = Infinity, wc = 0, lm = 0, lp = 0; const N = 300; for (let i = 0; i <= N; i++) {
    const w = 10 ** (-1 + 4 * i / N), nr = b * kp, ni = b * kd * w, dr = -w * w - a, di = c * w, D2 = dr * dr + di * di, x = (nr * dr + ni * di) / D2 + ka, y = (ni * dr - nr * di) / D2, m = Math.hypot(x, y) / Math.hypot(1, tau * w); let ph = Math.atan2(y, x) - Math.atan(tau * w) - w * T; if (!i && ph > .5) ph -= 2 * Math.PI; while (i && ph - lp > Math.PI) ph -= 2 * Math.PI; while (i && ph - lp < -Math.PI) ph += 2 * Math.PI;
    if (i && (lm >= 1) !== (m >= 1)) { wc = w; let q = 180 + ph / D; q = ((q + 180) % 360 + 360) % 360 - 180; pm = Number.isNaN(pm) ? Math.abs(q) : Math.min(pm, Math.abs(q)); } if (i && (lp + Math.PI) * (ph + Math.PI) < 0 && Math.abs(ph - lp) < 1) gm = Math.min(gm, Math.abs(20 * Math.log10(m))); lm = m; lp = ph; } if (a > 0) gm = Math.min(gm, Math.abs(20 * Math.log10(Math.abs(b * kp / -a + ka) || 1e-9))); return { pm, gm, wc };
}
export function plant(V: Vehicle, m: Maneuver, A: Actuator): Plant {
  const tr: number[][] = [], K = new Kernel(V), l = V.d.launch; K.fly({ ...P0, wind: -l.wind, angle: -l.angle }, r => tr.push(r)); /* trayectoria nominal, recta y sin viento */ // Si el fuselaje es estable (a < 0) lo es respecto al viento, no a la vertical: esa rigidez no se cuenta como ayuda para mantener la actitud.
  const off = V.phases.map((_, i) => i ? V.phases[0].dur : 0), o: Plant = { t: [], a: [], b: [], c: [], kp: [], kd: [], ka: [], trim: [], prog: [], mis: [], v: [], T: [], L: [], I: [], pm: [], gm: [], wcg: [] }, ref = refOf(V.d, m);
  const top = V.phases.map((_, i) => Math.max(...tr.filter(r => r[13] === i).map(r => r[6])));
  for (const [t, z, , , , M, F, , , , , , q, ip] of tr) {
    const p = V.phases[ip], tl = t - off[ip]; if (F < .25 * top[ip] || t < .05) continue; /* arranque y cola de empuje: sin autoridad, no cuentan */ const ms = p.mass(tl), ae = p.aero, L = p.engineX - ms.cg, vr = Math.max(5, Math.sqrt(2 * q / atmosphere(V.d.launch.alt + z).rho)), Cn = ae.cna(M), arm = ae.xcp(M) - ms.cg, a = -q * ae.A * Cn * arm / ms.Iyy, b = F * L / ms.Iyy, c = q * ae.A * ae.damp(M, ms.cg) / vr / ms.Iyy + p.motor.propMass / p.motor.tEnd * (p.len - ms.cg) ** 2 / ms.Iyy; if (!(b > 0)) continue;
    let kp: number, kd: number, ka = 0; if (A.method === 'lqr') [kp, kd, ka] = lqr(Math.max(0, a), b, c, A.tau + lagOf(V, A, t), m.err / 2, A.max); else { const w = Math.max(A.wc, 2 * Math.sqrt(Math.max(0, a))); kp = (w * w + Math.max(0, a)) / b; kd = Math.max(.2 * w, 2 * A.zeta * w - c) / b; } // un polo inestable en √a exige al menos el doble de ancho de banda
    const W = m.wind * Math.min(2, (Math.max(z, 1) / 10) ** .14) + (Math.abs(t - m.tg - m.dg / 2) < m.dg ? m.gust : 0), al = Math.min(.5, Math.atan2(W, vr)), dd = (ref(t + .02) - 2 * ref(t) + ref(t - .02)) / 4e-4, g = margins(a, b, c, kp, kd, ka, A.tau, lagOf(V, A, t));
    o.t.push(t); o.a.push(a); o.b.push(b); o.c.push(c); o.kp.push(kp); o.kd.push(kd); o.ka.push(ka); o.v.push(vr); o.T.push(F); o.L.push(L); o.I.push(ms.Iyy); o.trim.push(Math.abs(a) * al / b / D); o.prog.push(Math.abs(dd / b) / D); o.mis.push(m.mis); o.pm.push(g.pm); o.gm.push(g.gm); o.wcg.push(g.wc);
  } return o;
}
export interface TvcRun { sum: Summary; ser?: Series; ok: boolean; maxErr: number; endErr: number; fails: string[] }
export function simulate(V: Vehicle, P: Plant, m: Maneuver, A: Actuator, log = false): TvcRun {
  V.d.tvc.max = A.max; V.d.tvc.rate = A.rate; const ref = refOf(V.d, m), r = fly(V, { dt: .01, log, every: 3, descent: false, ctl: { ref, kp: t => interp(P.t, P.kp, t), kd: t => interp(P.t, P.kd, t), ka: t => interp(P.t, P.ka, t), tau: A.tau + lagOf(V, A), mis: m.mis, gust: { v: m.gust, t0: m.tg, dur: m.dg }, until: burnOf(V) } }), endErr = Math.abs(r.sum.endTilt - ref(burnOf(V)) / D), fails: string[] = []; if (!(r.sum.maxErr <= m.err)) fails.push('error máximo'); if (!(endErr <= m.end)) fails.push('error al apagado'); return { sum: r.sum, ser: log ? r.ser : undefined, ok: !fails.length, maxErr: r.sum.maxErr, endErr, fails };
}
export interface TvcStudy { P: Plant; run: TvcRun; free: TvcRun; /** Deflexión mínima que cumple con la velocidad dada (NaN si ninguna hasta 15°). */ need: number; map: { max: number[]; rate: number[]; ok: number[][]; err: number[][] }; auth: number; pmMin: number; gmMin: number; torque: number; peak: number; notes: string[]; tb: number; flex: FlexStudy }
export interface FlexStudy { t: number[]; f: number[]; peak: number[]; ok: boolean[]; /** Cociente mínimo entre la frecuencia de flexión y la de cruce del lazo. */ ratio: number; stable: boolean; mode: Mode; xi: number; xe: number }
/** Tolerancia con que se recorre la frecuencia calculada: los acoples la bajan y el motor, si va ajustado, la sube. */
const FTOL = [.7, .85, 1, 1.15];
/** Modo flexible en el lazo a lo largo de la combustión. */
export function flexStudy(V: Vehicle, P: Plant, A: Actuator, n = 14): FlexStudy {
  const o: FlexStudy = { t: [], f: [], peak: [], ok: [], ratio: Infinity, stable: true, mode: null as unknown as Mode, xi: 0, xe: 0 }, N = P.t.length; for (let j = 0; j < Math.min(n, N); j++) {
    const i = Math.round(j * (N - 1) / Math.max(1, Math.min(n, N) - 1)), t = P.t[i], ip = V.phases.length > 1 && t > V.phases[0].dur ? 1 : 0, ph = V.phases[ip], M = bending(V, ip, t - (ip ? V.phases[0].dur : 0)), xi = (A.imu ?? .3) * V.phases[V.phases.length - 1].len, F = filterOf(V, A, t), g = P.T[i] * shapeAt(M, ph.engineX) * slopeAt(M, xi); if (!j) { o.mode = M; o.xi = xi; o.xe = ph.engineX; } let pk = -300, ok = true;
    for (const k of FTOL) { const q = flexLoop(P.a[i], P.b[i], P.c[i], P.kp[i], P.kd[i], P.ka[i], A.tau, A.delay, 2 * Math.PI * M.f * k, g, .01, F); pk = Math.max(pk, q.peak); ok &&= q.stable; } o.t.push(t); o.f.push(M.f); o.peak.push(pk); o.ok.push(ok); o.stable &&= ok; if (P.wcg[i] > 0) o.ratio = Math.min(o.ratio, 2 * Math.PI * M.f / P.wcg[i]); } return o;
}
export interface FlexFix { filter: NonNullable<Actuator['filter']>; imu: number; pm: number; ok: boolean }
/** Arreglo más ligero: primero mover la unidad inercial, después una muesca y por último un paso bajo. */
export function suggestFlex(d: Design, m: Maneuver, A: Actuator): FlexFix {
  const V = vehicleFor(d, m, A), i0 = A.imu ?? .3, L: FlexFix[] = []; for (const [kind, rel] of [['ninguno', 1], ['muesca', 1], ['muesca', .85], ['pasobajo', .7], ['pasobajo', .45], ['pasobajo', .3], ['pasobajo', .2]] as const) { const B: Actuator = { ...A, filter: { kind, rel } }, P = plant(V, m, B), pm = Math.min(...P.pm.filter(Number.isFinite)); for (const imu of [i0, .15, .45, .6, .75, .9]) { const q = { filter: { kind, rel }, imu, pm, ok: pm >= 20 && flexStudy(V, P, { ...B, imu }, 8).stable }; if (q.ok && kind === 'ninguno') return q; L.push(q); } } return L.filter(q => q.ok).sort((a, b) => b.pm - a.pm)[0] ?? L.sort((a, b) => b.pm - a.pm)[0];
}
export function study(d: Design, m: Maneuver, A: Actuator, full = true): TvcStudy {
  const V = vehicleFor(d, m, A), P = plant(V, m, A), run = simulate(V, P, m, A, true), Z: Plant = { ...P, kp: P.kp.map(() => 0), kd: P.kd.map(() => 0), ka: P.kd.map(() => 0) }, free = simulate(V, Z, m, A, true); // sin control: referencia
  const at = (x: number, rate: number) => { const B = { ...A, max: x, rate }, Q = A.method === 'lqr' ? plant(V, m, B) : P; return simulate(V, Q, m, B); }; let need = NaN; const map: TvcStudy['map'] = { max: [1, 2, 3, 4, 5, 7, 10], rate: [10, 20, 40, 80, 150, 300], ok: [], err: [] };
  if (full) { const g = [.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 15]; let lo = 0; for (const x of g) { if (at(x, A.rate).ok) { let a = lo, b = x; for (let i = 0; i < 5; i++) { const c = (a + b) / 2; if (at(c, A.rate).ok) b = c; else a = c; } need = b; break; } lo = x; } for (const r of map.rate) { const q = map.max.map(x => at(x, r)); map.ok.push(q.map(x => +x.ok)); map.err.push(q.map(x => x.maxErr)); } }
  const auth = Math.min(...P.b.map((b, i) => A.max * D * b / Math.max(1e-9, Math.abs(P.a[i]) * Math.atan2(m.wind + m.gust, P.v[i])))), pmMin = Math.min(...P.pm.filter(Number.isFinite)), gmMin = Math.min(...P.gm), F = Math.max(...P.T), mot = V.phases[0].motor, mn = mot.gr ? mot.gr.mNoz : mot.liq ? mot.liq.eng.mass : .3, Ln = mot.gr || mot.liq ? .5 * Math.sqrt(4 * mot.Ae / Math.PI) + .05 : .08;
  const torque = F * .002 + mn * Ln * Ln / 3 * A.rate * D / A.tau, peak = run.sum.maxGimbal, notes: string[] = [], flex = flexStudy(V, P, A);
  if (P.a.some(a => a > 0)) notes.push(`Sin control es inestable: duplica una perturbación en ${(Math.LN2 / Math.sqrt(Math.max(...P.a))).toFixed(2).replace('.', ',')} s.`); if (auth < 1 && !run.ok) notes.push('Con el viento y la ráfaga dados, la deflexión máxima no alcanza para compensar el momento aerodinámico en algún instante. Hace falta más ángulo, menos aleta o más velocidad al salir del raíl.'); if (pmMin < 30) notes.push(`Margen de fase de ${pmMin.toFixed(0)}°: el actuador o el retardo son lentos para esas ganancias. Se recomienda más de 30° (mejor 45°).`); if (free.ok) notes.push('La maniobra ya se cumple sin mover la tobera: las aletas bastan.'); if (run.sum.satFrac > .1) notes.push(`El actuador está saturado el ${(100 * run.sum.satFrac).toFixed(0)} % del tiempo.`);
  if (!flex.stable) notes.push('La flexión del fuselaje se acopla con el control: el lazo es inestable para alguna frecuencia dentro de la tolerancia. Hace falta un filtro, mover la unidad inercial, bajar el ancho de banda o un fuselaje más rígido.'); else if (flex.ratio < 5) notes.push(`La primera flexión está solo ${flex.ratio.toFixed(1).replace('.', ',')} veces por encima del ancho de banda del control. Por encima de 5 se puede tratar el cohete como rígido; aquí conviene medir la frecuencia real antes de volar.`);
  if (V.phases.length > 1 && P.a.some(a => a > 0)) notes.push('Entre el apagado de la primera etapa y el encendido de la segunda no hay empuje, así que la tobera no controla: sin aletas hace falta otro actuador (gas frío, por ejemplo) o encender antes de separar.');
  if (V.phases[0].motor.q.type === 'solido') notes.push('Con un motor comercial habría que girar el motor entero o usar aletas en el chorro: su tobera no pivota.'); return { P, run, free, need, map, auth, pmMin, gmMin, torque, peak, notes, tb: burnOf(V), flex };
}
void clamp;
