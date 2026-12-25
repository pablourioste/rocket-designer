/** Vuelo de 6 grados de libertad: cuaternio, RK4, raíl, viento y ráfaga, 1 o 2 etapas, TVC con programa de actitud y descenso con paracaídas. */
import { atmosphere, gravity } from './atmosphere.ts';
import { flutterConst } from './aero.ts';
import { clamp } from './math.ts';
import { windAt } from './wind.ts';
import type { Vehicle } from './vehicle.ts';
import { MATERIALS } from './types.ts';
import { boosterBody, boosterFall, type Fall } from './booster.ts';
export interface Summary { apogee: number; vmax: number; mmax: number; amax: number; qmax: number; vrail: number; tw0: number; tApo: number; minMargin: number; maxMargin: number; flutter: number; Tstag: number; tFlight: number; drift: number; vland: number; vdep: number; mass0: number; maxAoA: number; maxTilt: number; maxGimbal: number; maxRate: number; maxErr: number; endTilt: number; satFrac: number; driftBurn: number; dampMin: number }
export interface Series { t: number[]; z: number[]; x: number[]; y: number[]; v: number[]; M: number[]; a: number[]; F: number[]; D: number[]; aoa: number[]; margin: number[]; tilt: number[]; ref: number[]; q: number[]; gimbal: number[]; roll: number[]; wn: number[]; zeta: number[]; ph: number[] }
/** Caída de la primera etapa. gap = distancia a la etapa de arriba al encender; gapMin negativa: la alcanza. */
export interface BoosterFlight extends Fall { track: { t: number[]; x: number[]; y: number[]; z: number[]; v: number[] }; m: number; gap: number; gapMin: number }
export interface Pert6 { thrust: number; cd: number; mass: number; cp: number; wind: number; windDir: number; angle: number; heading: number; cds: number }
export const NOPERT: Pert6 = { thrust: 1, cd: 1, mass: 1, cp: 0, wind: 0, windDir: 0, angle: 0, heading: 0, cds: 1 };
/** Entradas del control. ref(t) = inclinación deseada respecto a la vertical [rad] en el rumbo de lanzamiento. */
export interface Control { ref?: (t: number) => number; kp?: (t: number) => number; kd?: (t: number) => number; /** Realimentación de la propia deflexión (LQR con actuador). */ ka?: (t: number) => number; /** Constante de tiempo del actuador [s]. */ tau?: number; /** Desalineación del empuje [°]. */ mis?: number; /** Ráfaga 1-coseno lateral. */ gust?: { v: number; t0: number; dur: number }; until?: number }
export interface FlyOpts { dt?: number; log?: boolean; pert?: Pert6; descent?: boolean; cdOverride?: (M: number, on: boolean) => number; ctl?: Control; every?: number; /** Atmósfera medida: altura sobre el raíl a propiedades. */ air?: (z: number) => ReturnType<typeof atmosphere> }
type V3 = [number, number, number];
const rot = (w: number, a: number, b: number, c: number, x: number, y: number, z: number): V3 => { const tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x); return [x + w * tx + b * tz - c * ty, y + w * ty + c * tx - a * tz, z + w * tz + a * ty - b * tx]; };
/** Resistencia del cuerpo colgando o dando tumbos bajo el paracaídas, sobre su área frontal: 3,2 a 3,6 en dos vuelos sin paracaídas (validation/caidas.ts). */
export const TUMBLE = 3.4;
/** Bajada con paracaídas: masa puntual que el viento arrastra, con despliegue progresivo. st = [x, y, z, vx, vy, vz]; lag = retardo de apertura [s]. */
export function descend(st: number[], t0: number, m: number, A: number, rec: { drogueCdS: number; mainCdS: number; mainAlt: number }, airAt: (z: number) => ReturnType<typeof atmosphere>, wind: (z: number, t: number) => V3, alt: number, kc = 1, cb?: (t: number, y: number[], v: number, D: number, m: number, air: ReturnType<typeof atmosphere>, ev?: string) => void, lag = 0): { t: number; v: number } {
  const y = [...st]; let t = t0, main = false, tm = 0, vl = 0; while (y[2] > 0 && t < 9000) {
    const air = airAt(y[2]), W = wind(y[2], t); let ev: string | undefined; if (!main && y[2] < rec.mainAlt) { main = true; tm = t; ev = 'Paracaídas principal'; }
    const cds = (rec.drogueCdS * clamp(t - t0 - lag, 0, 1) + (main ? rec.mainCdS * clamp((t - tm - lag) / 1.5, 0, 1) : 0)) * kc + A * TUMBLE, rx = y[3] - W[0], ry = y[4] - W[1], rz = y[5], v = Math.hypot(rx, ry, rz), b = .5 * air.rho * cds / m, h = Math.min(.1, .3 / Math.max(.1, b * v)), den = 1 + b * v * h;
    y[3] = W[0] + rx / den; y[4] = W[1] + ry / den; y[5] = (rz - gravity(alt + y[2]) * h) / den; y[0] += y[3] * h; y[1] += y[4] * h; y[2] += y[5] * h; t += h; vl = v; cb?.(t, y, v, b * v * v * m, m, air, ev);
  } return { t, v: vl };
}
export function fly(V: Vehicle, o: FlyOpts = {}): { sum: Summary; ser: Series; events: { t: number; z: number; name: string }[]; bst?: BoosterFlight } {
  const d = V.d, P = o.pert ?? NOPERT, C = o.ctl ?? {}, dt0 = o.dt ?? .01, deg = Math.PI / 180, th = (d.launch.angle + P.angle) * deg, hd = (d.launch.heading + P.heading) * deg, wd = (d.launch.windDir + P.windDir) * deg, W10 = Math.max(0, d.launch.wind + P.wind);
  const gustAt = (t: number) => { const g = C.gust; if (!g || t < g.t0 || t > g.t0 + g.dur) return 0; return g.v / 2 * (1 - Math.cos(2 * Math.PI * (t - g.t0) / g.dur)); };
  const airAt = o.air ?? ((z: number) => atmosphere(d.launch.alt + z, d.launch.dT)), pf = d.launch.prof, kc = d.cal?.cd ?? 1, wind = (z: number, t: number): V3 => { if (pf) { const [u, v] = windAt(pf.z, pf.u, pf.v, z), g = gustAt(t), s = Math.hypot(u, v) || 1; return [u * (1 + g / s), v * (1 + g / s), 0]; } const w = W10 * Math.min(2, (Math.max(z, 1) / 10) ** .14) + gustAt(t); return [-w * Math.sin(wd), -w * Math.cos(wd), 0]; };
  const u0: V3 = [Math.sin(th) * Math.sin(hd), Math.sin(th) * Math.cos(hd), Math.cos(th)], q0 = (() => { const ax: V3 = [0, -u0[2], u0[1]], n = Math.hypot(...ax) || 1, a = Math.acos(clamp(u0[0], -1, 1)) / 2, s = Math.sin(a) / n; return [Math.cos(a), ax[0] * s, ax[1] * s, ax[2] * s]; })();
  let ip = 0, ph = V.phases[0], tp = 0, t = 0, rail = true, y = [0, 0, 0, 0, 0, 0, ...q0, 0, 0, 0], gy = 0, gz = 0, step = 0;
  const ser: Series = { t: [], z: [], x: [], y: [], v: [], M: [], a: [], F: [], D: [], aoa: [], margin: [], tilt: [], ref: [], q: [], gimbal: [], roll: [], wn: [], zeta: [], ph: [] }, events: { t: number; z: number; name: string }[] = [], info = { F: 0, D: 0, aoa: 0, M: 0, a: 0, v: 0, q: 0, wn: 0, ze: 0 }, mis = (C.mis ?? 0) * deg;
  const S: Summary = { apogee: 0, vmax: 0, mmax: 0, amax: 0, qmax: 0, vrail: 0, tw0: 0, tApo: 0, minMargin: 1e9, maxMargin: -1e9, flutter: 1e9, Tstag: 0, tFlight: 0, drift: 0, vland: 0, vdep: 0, mass0: V.phases[0].mass(0).m * P.mass, maxAoA: 0, maxTilt: 0, maxGimbal: 0, maxRate: 0, maxErr: 0, endTilt: 0, satFrac: 0, driftBurn: 0, dampMin: 1e9 };
  const deriv = (tl: number, y: number[], keep: boolean, tg: number): number[] => {
    const ae = ph.aero, A = ae.A, z = y[2], [q0, q1, q2, q3] = [y[6], y[7], y[8], y[9]], w1 = y[10], w2 = y[11], w3 = y[12], air = airAt(z), ms = ph.mass(tl), m = ms.m * P.mass, W = wind(z, tg), vb = rot(q0, -q1, -q2, -q3, y[3] - W[0], y[4] - W[1], y[5] - W[2]), v = Math.hypot(...vb), M = v / air.a, Q = .5 * air.rho * v * v, g = gravity(d.launch.alt + z), F = ph.thrust(tl, air.p) * P.thrust;
    let fx = F * Math.cos(gy) * Math.cos(gz), fy = F * Math.sin(gy + mis), fz = F * Math.sin(gz), mx = 0, my = 0, mz = 0; const arm = ms.cg - ph.engineX; my += -fz * arm; mz += fy * arm; let D = 0, aoa = 0; const I = ms.Iyy * P.mass, Ix = ms.Ixx * P.mass;
    if (v > .5) {
      const lat = Math.hypot(vb[1], vb[2]); aoa = Math.atan2(lat, vb[0]); const sa = Math.min(1, lat / v), cd = (o.cdOverride ? o.cdOverride(M, F > 0) : ae.drag(M, air.rho * v / air.mu, F > 0 ? ph.motor.Ae : 0).total) * P.cd * kc; D = Q * A * cd; fx -= D * Math.cos(aoa);
      const [n0, n1] = ae.moments(M), xcp = n1 / (n0 || 1e-9) + P.cp * ph.len, sat = sa < .3 ? sa : .3 + (sa - .3) * .3, N = Q * A * n0 * sat, Nc = Q * 1.1 * ae.plan * sa * sa, e1 = lat > 1e-9 ? vb[1] / lat : 0, e2 = lat > 1e-9 ? vb[2] / lat : 0, T = N + Nc, Mo = N * (ms.cg - xcp) + Nc * (ms.cg - ae.xplan);
      fy -= T * e1; fz -= T * e2; my += Mo * e2; mz -= Mo * e1; // empuje viscoso transversal del cuerpo incluido en Nc
      const aft = V.len > ph.len ? ph.len : ph.len, md = F > 0 ? ph.motor.propMass / ph.motor.tEnd : 0, C2 = .5 * air.rho * v * A * ae.damp(M, ms.cg) + md * (aft - ms.cg) ** 2; my -= C2 * w2; mz -= C2 * w3;
      if (keep) { const C1 = Q * A * n0 * (xcp - ms.cg); info.wn = C1 > 0 ? Math.sqrt(C1 / I) : 0; info.ze = C1 > 0 ? (C2 / I + Q * A * n0 / (m * v)) / (2 * info.wn) : 0; }
      for (let i = 0; i < ae.g.fins.length; i++) { const { f, r } = ae.g.fins[i], rr = r + f.span * .45, k = Q * A * ae.finCn(i, M) * 2 * rr; mx += k * (f.cant * deg - w1 * rr / Math.max(v, 1)); }
    }
    const Fw = rot(q0, q1, q2, q3, fx, fy, fz), ax = Fw[0] / m, ay = Fw[1] / m, az = Fw[2] / m - g; if (keep) { info.F = F; info.D = D; info.aoa = aoa; info.M = M; info.v = v; info.q = Q; }
    if (rail) { const al = Math.max(0, ax * u0[0] + ay * u0[1] + az * u0[2]) || 0; if (keep) info.a = al; return [y[3], y[4], y[5], al * u0[0], al * u0[1], al * u0[2], 0, 0, 0, 0, 0, 0, 0]; }
    if (keep) info.a = Math.hypot(ax, ay, az + g);
    return [y[3], y[4], y[5], ax, ay, az, .5 * (-q1 * w1 - q2 * w2 - q3 * w3), .5 * (q0 * w1 + q2 * w3 - q3 * w2), .5 * (q0 * w2 - q1 * w3 + q3 * w1), .5 * (q0 * w3 + q1 * w2 - q2 * w1), mx / Ix, (my - (Ix - I) * w1 * w3) / I, (mz - (I - Ix) * w1 * w2) / I];
  };
  const add = (y: number[], k: number[], h: number) => { const r = new Array(13); for (let i = 0; i < 13; i++) r[i] = y[i] + k[i] * h; return r; }, p0 = atmosphere(d.launch.alt, d.launch.dT).p; for (let i = 1; i < 12; i++) S.tw0 = Math.max(S.tw0, ph.thrust(i * .04, p0) * P.thrust / S.mass0 / 9.80665);
  const refT = C.ref ?? (() => 0), kp = C.kp ?? (() => d.tvc.kp), kd = C.kd ?? (() => d.tvc.kd), ka = C.ka ?? (() => 0), tau = C.tau ?? .03; let satT = 0, ctT = 0, burnEnd = 0, sepS: number[] | null = null, sepT = 0; const lead: number[][] = [];
  const push = (phase: number, mg: number, tilt: number, ref: number) => { ser.t.push(t); ser.x.push(y[0]); ser.y.push(y[1]); ser.z.push(y[2]); ser.v.push(Math.hypot(y[3], y[4], y[5])); ser.M.push(info.M); ser.a.push(info.a); ser.F.push(info.F); ser.D.push(info.D); ser.aoa.push(info.aoa / deg); ser.margin.push(mg); ser.tilt.push(tilt); ser.ref.push(ref); ser.q.push(info.q); ser.gimbal.push(gy / deg); ser.roll.push(y[10] / (2 * Math.PI)); ser.wn.push(info.wn / (2 * Math.PI)); ser.zeta.push(info.ze); ser.ph.push(phase); };
  const flut = V.phases.map(p => Math.min(Infinity, ...p.aero.g.fins.map(q => flutterConst(q.f, MATERIALS[q.f.mat].G))));
  while (t < 1500 && step < 400000) {
    const ax = rot(y[6], y[7], y[8], y[9], 1, 0, 0), k1 = deriv(tp, y, true, t), ms = ph.mass(tp), mg = ph.margin(tp, info.M) + P.cp * ph.len / ph.aero.g.dref, on = info.F > 0, tr = refT(t), des: V3 = [Math.sin(tr) * Math.sin(hd), Math.sin(tr) * Math.cos(hd), Math.cos(tr)], tilt = Math.acos(clamp(ax[2], -1, 1)) / deg, err = Math.acos(clamp(ax[0] * des[0] + ax[1] * des[1] + ax[2] * des[2], -1, 1)) / deg;
    S.vmax = Math.max(S.vmax, Math.hypot(y[3], y[4], y[5])); S.mmax = Math.max(S.mmax, info.M); S.amax = Math.max(S.amax, info.a); S.qmax = Math.max(S.qmax, info.q); const air = atmosphere(d.launch.alt + y[2], d.launch.dT); S.Tstag = Math.max(S.Tstag, air.T * (1 + .17 * info.M ** 2));
    if (info.v > 5 && info.q > 60) { S.minMargin = Math.min(S.minMargin, mg); S.maxMargin = Math.max(S.maxMargin, mg); } if (info.v > 30) S.flutter = Math.min(S.flutter, flut[ip] * air.a / Math.sqrt(air.p) / info.v);
    if (!rail && info.v > 25) S.maxAoA = Math.max(S.maxAoA, info.aoa / deg); if (!rail && info.q > 200 && info.ze > 0 && y[2] < 3000) S.dampMin = Math.min(S.dampMin, info.ze); if (!rail && on) { S.maxTilt = Math.max(S.maxTilt, tilt); S.maxErr = Math.max(S.maxErr, err); S.endTilt = tilt; S.driftBurn = Math.hypot(y[0], y[1]); burnEnd = t; }
    if (o.log !== false && step % (o.every ?? 5) === 0) push(ip * 2, mg, tilt, tr / deg);
    let h = dt0; if (rail) h = Math.min(dt0, Math.max(1e-4, (d.launch.rail - Math.hypot(y[0], y[1], y[2])) / Math.max(1, info.v + info.a * dt0 / 2))); /* cae justo en la punta del raíl */ else h = clamp(.3 / Math.max(info.wn, 1e-3), .002, on ? dt0 : 2 * dt0); if (tp + h > ph.dur) h = Math.max(1e-4, ph.dur - tp);
    if (d.tvc.on && on && !rail) { // error de actitud en ejes de cuerpo: ex × des
      const b = rot(y[6], -y[7], -y[8], -y[9], ...des), lim = d.tvc.max * deg, sg = ph.engineX > ms.cg ? -1 : 1, r = d.tvc.rate * deg * h, k3a = ka(t), cy = clamp(sg * (kp(t) * b[1] - kd(t) * y[12]) - k3a * gy, -lim, lim), cz = clamp(sg * (kp(t) * b[2] + kd(t) * y[11]) - k3a * gz, -lim, lim), f = 1 - Math.exp(-h / tau), dy = clamp((cy - gy) * f, -r, r), dz = clamp((cz - gz) * f, -r, r);
      gy += dy; gz += dz; S.maxRate = Math.max(S.maxRate, Math.hypot(dy, dz) / h / deg); S.maxGimbal = Math.max(S.maxGimbal, Math.max(Math.abs(gy), Math.abs(gz)) / deg); ctT += h; if (Math.max(Math.abs(cy), Math.abs(cz)) >= lim * .999) satT += h;
    } else if (!on) gy = gz = 0;
    const k2 = deriv(tp + h / 2, add(y, k1, h / 2), false, t + h / 2), k3 = deriv(tp + h / 2, add(y, k2, h / 2), false, t + h / 2), k4 = deriv(tp + h, add(y, k3, h), false, t + h);
    for (let i = 0; i < 13; i++) y[i] += h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]); const n = Math.hypot(y[6], y[7], y[8], y[9]); for (let i = 6; i < 10; i++) y[i] /= n; const wasOn = tp < ph.burnEnd && tp >= ph.ign, pre = tp < ph.ign; t += h; tp += h; step++;
    if (rail && Math.hypot(y[0], y[1], y[2]) >= d.launch.rail - 1e-4) { rail = false; S.vrail = Math.hypot(y[3], y[4], y[5]); events.push({ t, z: y[2], name: 'Salida del raíl' }); }
    if (pre && tp >= ph.ign && ip > 0) events.push({ t, z: y[2], name: 'Encendido de la 2.ª etapa' }); if (wasOn && tp >= ph.burnEnd) events.push({ t, z: y[2], name: V.phases.length > 1 ? `Fin de combustión (${ph.name})` : 'Fin de combustión' });
    if (tp >= ph.dur && ip < V.phases.length - 1) { ph = V.phases[++ip]; tp = 0; events.push({ t, z: y[2], name: 'Separación' }); sepS = y.slice(0, 6); sepT = t; }
    if (sepS && t - sepT <= ph.ign + .05) lead.push([t, y[0], y[1], y[2]]);
    S.apogee = Math.max(S.apogee, y[2]); if (C.until && t >= C.until) break;
    if (!rail && y[5] <= 0 && (ip === V.phases.length - 1)) { events.push({ t, z: y[2], name: 'Apogeo' }); break; } if (rail && t > V.phases[0].motor.tEnd + 1) break; if (y[2] < -5 || !Number.isFinite(y[2])) break;
  }
  S.tApo = t; S.vdep = Math.hypot(y[3], y[4]); if (S.minMargin > 1e8) S.minMargin = S.maxMargin = 0; if (S.flutter > 1e8) S.flutter = 99; if (S.dampMin > 1e8) S.dampMin = 0; S.satFrac = ctT ? satT / ctT : 0; void burnEnd;
  let vland = Math.hypot(y[3], y[4], y[5]);
  if (o.descent !== false && y[2] > 1) {
    info.F = 0; let k = 0; const e = descend([y[0], y[1], y[2], y[3], y[4], y[5]], t, V.dry.m * P.mass, ph.aero.A, d.rec, airAt, wind, d.launch.alt, P.cds, (t1, q, v, D, m, air, ev) => { t = t1; for (let i = 0; i < 6; i++) y[i] = q[i]; if (ev) events.push({ t, z: y[2], name: ev }); info.v = v; info.M = v / air.a; info.a = D / m; info.D = D; info.aoa = info.wn = info.ze = 0; info.q = .5 * air.rho * v * v; y[10] = 0; if (o.log !== false && k++ % 10 === 0) push(9, NaN, NaN, NaN); }); vland = e.v; t = e.t;
    events.push({ t, z: 0, name: 'Aterrizaje' });
  }
  S.vland = vland; S.tFlight = t; S.drift = Math.hypot(y[0], y[1]);
  const bst = sepS && o.descent !== false ? fallOf(sepS, sepT) : undefined; if (bst) { const i = events.findIndex(e => e.t > bst.t); events.splice(i < 0 ? events.length : i, 0, { t: bst.t, z: 0, name: 'La primera etapa toca el suelo' }); }
  return { sum: S, ser, events, bst };
  function fallOf(st: number[], ts: number): BoosterFlight | undefined {
    const B = boosterBody(V), b = d.booster!; if (!B) return undefined; const T = { t: [] as number[], x: [] as number[], y: [] as number[], z: [] as number[], v: [] as number[] }, near: number[][] = []; let k = 0; const u = Math.hypot(st[3], st[4], st[5]) || 1, ig = V.phases[1].ign;
    const F = boosterFall(B, st, ts, { rho: z => airAt(z).rho, ia: z => 1 / airAt(z).a, wx: z => wind(z, 1e9)[0], wy: z => wind(z, 1e9)[1], alt: d.launch.alt }, { cds: b.cds, open: b.open ?? 0, kc: P.cds, km: P.mass, kd: P.cd * kc, fine: ig + .1, cb: (t, x, y, z, v) => { if (t - ts <= ig + .06) near.push([t, x, y, z]); if (k++ % 4 === 0 || z <= 0) { T.t.push(t); T.x.push(x); T.y.push(y); T.z.push(z); T.v.push(v); } } });
    let gap = 0, gapMin = 1e9, j = 0; for (const q of lead) { while (j < near.length - 2 && near[j + 1][0] < q[0]) j++; const a = near[j], c = near[Math.min(near.length - 1, j + 1)], w = c[0] > a[0] ? clamp((q[0] - a[0]) / (c[0] - a[0]), 0, 1) : 0; gap = [0, 1, 2].reduce((s, i) => s + (q[i + 1] - a[i + 1] - (c[i + 1] - a[i + 1]) * w) * st[i + 3] / u, 0); gapMin = Math.min(gapMin, gap); }
    return { ...F, track: T, m: B.m, gap, gapMin: gapMin > 1e8 ? 0 : gapMin };
  }
}
