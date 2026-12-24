/**
 * Cargas estructurales y resistencia.
 *  - Fuselaje: viga libre-libre con fuerzas aerodinámicas, inercia de cuerpo rígido y empuje (también lateral, con TVC). Da axil, cortante y flector.
 *  - Se comprueba resistencia (tensión combinada) y abolladura (NASA SP-8007) en cada estación, con la resistencia rebajada por temperatura.
 *  - Aletas: placa empotrada en la raíz con la fuerza normal de una aleta de frente al viento.
 *  - Caso de diseño: el ángulo de ataque del vuelo más el de una ráfaga de borde recto, g/v.
 * No incluye uniones, tornillos, pegado, vibraciones ni flexibilidad del fuselaje.
 */
import { finBlend, type FinSet } from './aero.ts';
import { atmosphere } from './atmosphere.ts';
import { MATERIALS, type Design } from './types.ts';
import type { Item, Vehicle } from './vehicle.ts';
import type { Series, Summary } from './flight.ts';
/** Instante del vuelo. al = ángulo de ataque [rad]; de = deflexión de la tobera [rad]. */
export interface LoadState { ip: number; tp: number; M: number; q: number; F: number; D: number; al: number; de?: number }
export interface LoadPart { id: string; name: string; mat: string; t: number; sf: number; mode: string; x: number; time: number; sigma: number; allow: number; /** Espesor que daría la reserva pedida con estas cargas [m]. */ need: number }
export interface Beam { x: number[]; N: number[]; V: number[]; B: number[]; parts: LoadPart[]; n: number; nl: number }
export const GUST = 8;
export const gustOf = (d: Design) => d.launch.gust ?? GUST;
/** Resistencia que queda a temperatura T [K]: baja en línea recta hasta la mitad en el límite de uso del material. */
export const hot = (mat: string, T: number) => { const m = MATERIALS[mat]; return Math.min(1, Math.max(.2, 1 - .5 * (T - 293) / (m.Tmax - 293))); };
/** Tensiones críticas de abolladura [axil, flexión] de un cilindro fino con los factores de reducción de NASA SP-8007. */
export function buckling(E: number, R: number, t: number): [number, number] { const e = 1 - Math.exp(-Math.sqrt(R / t) / 16), s = .605 * E * t / R; return [s * (1 - .901 * e), s * (1 - .731 * e)]; }
/** Reserva de un tubo con axil C (compresión > 0) y flector B. */
export function tubeSF(mat: string, R: number, t: number, C: number, B: number, T = 293): { sf: number; mode: string; sigma: number; allow: number } {
  const m = MATERIALS[mat], k = hot(mat, T), r = Math.max(t, R - t / 2), sc = C / (2 * Math.PI * r * t), sb = Math.abs(B) / (Math.PI * r * r * t), sy = m.yield * k, a = sy / Math.max(1, Math.abs(sc) + sb), [cc, cb] = buckling(m.E * k, r, t), b = 1 / Math.max(1e-9, Math.max(0, sc) / cc + sb / cb);
  return a <= b ? { sf: a, mode: 'resistencia', sigma: Math.abs(sc) + sb, allow: sy } : { sf: b, mode: 'abolladura', sigma: Math.abs(sc) + sb, allow: (Math.abs(sc) + sb) * b };
}
/** Fuerza normal de una aleta de frente al viento, brazo hasta la raíz y reserva a flexión. */
export function finLoad(s: FinSet, M: number, q: number, al: number, T = 293): { N: number; arm: number; sf: number; sigma: number; allow: number } {
  const { f } = s, S = (f.root + f.tip) / 2 * f.span, a = finBlend(f, s.r, M, s.after), l = f.tip / f.root, N = q * S * a.cna * (a.kwb * al + Math.abs(f.cant) * Math.PI / 180), arm = f.span / 3 * (1 + 2 * l) / (1 + l), Z = f.root * f.thick ** 2 / 6 * (f.section === 'cuadrada' || f.section === 'redondeada' ? 1 : .75), sigma = N * arm / Z, allow = MATERIALS[f.mat].yield * hot(f.mat, T);
  return { N, arm, sf: allow / Math.max(1, sigma), sigma, allow };
}
const NX = 96;
/** Masas presentes en una fase. */
export const itemsAt = (V: Vehicle, ip: number, tp: number): Item[] => { const ph = V.phases[ip], two = V.phases.length > 1; return two && ip === 0 ? [...V.items, ...V.upper.contents(0), ...V.lower!.contents(tp - ph.ign)] : [...V.items.filter(i => i.stage === 0), ...V.upper.contents(tp - ph.ign)]; };
/** Tubos de la fase: [id, nombre, x0, x1, radio(x), espesor, material]. */
function shells(V: Vehicle, ip: number) {
  const d = V.d, b = d.booster, r = V.phases[ip].aero.g.r, o: [string, string, number, number, number, string][] = [], e = d.nose.len + d.body.len; if (d.nose.len > 0) o.push(['nose', 'Ojiva', .35 * d.nose.len, d.nose.len, d.nose.wall, d.nose.mat]); o.push(['body', 'Fuselaje', d.nose.len, e + (V.phases.length > 1 && ip === 0 ? 0 : d.tail.len), d.body.wall, d.body.mat]);
  if (b && ip === 0) o.push(['b.body', 'Interetapa y fuselaje, 1.ª etapa', e, V.len, b.body.wall, b.body.mat]); return { o, r };
}
/** Esfuerzos y reservas en un instante. Ts = temperatura de [ojiva, aletas]; fs = reserva pedida, para calcular el espesor necesario. */
export function beam(V: Vehicle, s: LoadState, Ts: [number, number] = [293, 293], fs = 1.5, full = true): Beam {
  const ph = V.phases[s.ip], ae = ph.aero, L = ph.len, dx = L / NX, own = V.phases.length > 1 && s.ip === 0 ? 1 : 0, solid = ph.motor.q.type !== 'liquido', m = new Float64Array(NX), ma = new Float64Array(NX), w = new Float64Array(NX), dr = new Float64Array(NX);
  const spread = (a: Float64Array, x0: number, x1: number, v: number) => { if (!v) return; x0 = Math.max(0, Math.min(L - dx, x0)); x1 = Math.min(L, Math.max(x0 + dx * .5, x1)); const i0 = Math.floor(x0 / dx), i1 = Math.min(NX - 1, Math.floor((x1 - 1e-12) / dx)); for (let i = i0; i <= i1; i++) a[i] += v * (Math.min(x1, (i + 1) * dx) - Math.max(x0, i * dx)) / (x1 - x0); };
  for (const i of itemsAt(V, s.ip, s.tp)) { spread(m, i.x - i.len / 2, i.x + i.len / 2, i.m); /* un motor sólido apoya en su aro trasero: su propia inercia no pasa por el tubo */ if (!(solid && i.stage === own && (i.kind === 'motor' || i.kind === 'propulsante'))) spread(ma, i.x - i.len / 2, i.x + i.len / 2, i.m); }
  let M0 = 0, M1 = 0, M2 = 0; for (let i = 0; i < NX; i++) { const x = (i + .5) * dx; M0 += m[i]; M1 += m[i] * x; M2 += m[i] * x * x; } const cg = M1 / M0, I = Math.max(1e-9, M2 - M1 * cg);
  // Aerodinámica: cada juego de aletas en su raíz y el resto, repartido alrededor de su propio centro de presión
  const QA = s.q * ae.A, [n0, n1] = ae.moments(s.M); let b0 = n0, b1 = n1; ae.g.fins.forEach((q, i) => { const c = ae.finCn(i, s.M), xc = q.x + .5 * q.f.root; b0 -= c; b1 -= c * xc; spread(w, q.x, q.x + q.f.root, QA * c * s.al); }); if (Math.abs(b0) > 1e-6) { const xb = Math.max(.02 * L, Math.min(.9 * L, b1 / b0)); spread(w, Math.max(0, xb - .3 * ae.g.noseLen - .02 * L), xb + .3 * ae.g.noseLen + .02 * L, QA * b0 * s.al); }
  if (s.de) spread(w, ph.engineX - dx, ph.engineX, -s.F * Math.sin(s.de) * Math.sign(s.al || 1)); // el control empuja la cola para llevar la punta contra la perturbación
  let P0 = 0, P1 = 0; for (let i = 0; i < NX; i++) { P0 += w[i]; P1 += w[i] * (cg - (i + .5) * dx); } const a = P0 / M0, th = P1 / I, nx = (s.F - s.D) / M0;
  // Resistencia por delante de cada estación
  { const at = atmosphere(V.d.launch.alt), c = ae.drag(s.M, at.rho * at.a * Math.max(.05, s.M) / at.mu), k = s.D / Math.max(1e-9, c.total * 1); spread(dr, 0, Math.max(dx, ae.g.noseLen), k * c.wave); spread(dr, 0, L, k * (c.body + c.misc)); const nf = ae.g.fins.length; for (const q of ae.g.fins) spread(dr, q.x, q.x + q.f.root, k * (c.fin + c.finp) / nf); }
  const X: number[] = [0], N = [0], S = [0], B = [0]; let C = 0, W = 0, v = 0, bm = 0; for (let i = 0; i < NX; i++) { const x = (i + .5) * dx, v0 = v; W += dr[i]; C += ma[i]; v += w[i] - m[i] * (a + th * (cg - x)); bm += (v0 + v) / 2 * dx; X.push((i + 1) * dx); N.push(C * nx + W); S.push(v); B.push(bm); }
  const parts: LoadPart[] = [], { o, r } = shells(V, s.ip);
  for (const [id, name, x0, x1, t, mat] of o) { let best = { sf: 1e9, mode: 'resistencia', sigma: 0, allow: 0 }, bx = x0, bi = 1; for (let i = 1; i < NX; i++) { if (X[i] < x0 - dx * .5 || X[i] > x1 + dx * .5) continue; const q = tubeSF(mat, Math.max(t * 2, r(Math.min(L, X[i]))), t, N[i], B[i], Ts[0]); if (q.sf < best.sf) { best = q; bx = X[i]; bi = i; } }
    let need = t; if (full) { const R = Math.max(t * 2, r(Math.min(L, bx))); let lo = 1e-5, hi = R * .5; for (let k = 0; k < 24; k++) { const c = (lo + hi) / 2; if (tubeSF(mat, R, c, N[bi], B[bi], Ts[0]).sf >= fs) hi = c; else lo = c; } need = hi; } parts.push({ id, name, mat, t, ...best, sf: Math.min(999, best.sf), x: bx, time: s.tp, need }); }
  ae.g.fins.forEach((q, i) => { const g = finLoad(q, s.M, s.q, s.al, Ts[1]), low = !!V.d.booster && s.ip === 0 && (i === 1 || !(V.d.fins.n > 0)); parts.push({ id: low ? 'b.fins' : 'fins', name: low ? 'Aletas, 1.ª etapa' : 'Aletas', mat: q.f.mat, t: q.f.thick, sf: Math.min(999, g.sf), mode: 'flexión en la raíz', x: q.x + q.f.root / 2, time: s.tp, sigma: g.sigma, allow: g.allow, need: q.f.thick * Math.sqrt(fs / Math.max(1e-6, g.sf)) }); });
  return { x: X, N, V: S, B, parts, n: nx, nl: a };
}
export interface LoadStudy { t: number[]; body: number[]; fin: number[]; bend: number[]; parts: LoadPart[]; env: { x: number[]; N: number[]; B: number[]; /** Tracción máxima [N]. */ T: number[] }; /** Esfuerzos máximos en cada unión entre tubos, para dimensionar acoples y tornillos. */ joints: { name: string; x: number; N: number; B: number }[]; crit: number; Ts: [number, number]; rec: { main: number; mainG: number; mainV: number; drogue: number; drogueV: number; soft: number }; tvc?: { side: number; torque: number; de: number } }
/** Estado i de una serie de 6 GDL. En los vuelos con ráfaga simulada gust = 0. */
export const stateAt = (V: Vehicle, s: Series, i: number, gust: number): LoadState => { const ip = Math.min(V.phases.length - 1, Math.max(0, Math.round(s.ph[i] / 2))), v = Math.max(1, s.v[i]); return { ip, tp: s.t[i] - (ip ? V.phases[0].dur : 0), M: s.M[i], q: s.q[i], F: s.F[i], D: s.D[i], al: Math.min(.35, s.aoa[i] * Math.PI / 180 + Math.atan(gust / v)), de: s.gimbal[i] * Math.PI / 180 }; };
/** Recorre todo el vuelo y se queda con lo peor de cada pieza. */
export function loadStudy(V: Vehicle, ser: Series, sum: Summary, Ts: [number, number], gust: number, fs = 1.5, tvc = false): LoadStudy {
  const o: LoadStudy = { t: [], body: [], fin: [], bend: [], parts: [], env: { x: [], N: [], B: [], T: [] }, joints: [], crit: 0, Ts, rec: { main: 0, mainG: 0, mainV: 0, drogue: 0, drogueV: 0, soft: 0 } }, w = new Map<string, LoadPart>(); let worst = 1e9, n = ser.t.length; for (let i = 0; i < n; i++) if (ser.ph[i] === 9) { n = i; break; } const st = Math.max(1, Math.floor(n / 700));
  for (let i = 0; i < n; i += st) { if (ser.v[i] < 15 || ser.q[i] < 80) continue; const s = stateAt(V, ser, i, gust), b = beam(V, s, Ts, fs, false); let tb = 1e9, tf = 1e9; for (const p of b.parts) { p.time = ser.t[i]; const fin = p.id.endsWith('fins'); if (fin) tf = Math.min(tf, p.sf); else tb = Math.min(tb, p.sf); if (!(w.get(p.id)?.sf! <= p.sf)) w.set(p.id, p); } if (Math.min(tb, tf) < worst) { worst = Math.min(tb, tf); o.crit = ser.t[i]; } o.t.push(ser.t[i]); o.body.push(tb); o.fin.push(tf > 1e8 ? NaN : tf); o.bend.push(Math.max(...b.B.map(Math.abs))); if (s.ip === 0) { if (!o.env.x.length) o.env = { x: b.x, N: b.x.map(() => 0), B: b.x.map(() => 0), T: b.x.map(() => 0) }; b.x.forEach((_, k) => { if (Math.abs(b.N[k]) > Math.abs(o.env.N[k])) o.env.N[k] = b.N[k]; o.env.T[k] = Math.max(o.env.T[k], -b.N[k]); o.env.B[k] = Math.max(o.env.B[k], Math.abs(b.B[k])); }); } }
  for (const p of w.values()) { const i = ser.t.findIndex(t => t >= p.time - 1e-9), q = beam(V, stateAt(V, ser, i, gust), Ts, fs).parts.find(x => x.id === p.id)!; q.time = p.time; o.parts.push(q); } o.parts.sort((a, b) => a.sf - b.sf);
  { const e = V.d.nose.len + V.d.body.len, at = (name: string, x: number) => { const k = o.env.x.findIndex(v => v >= x - 1e-9); if (k > 0) o.joints.push({ name, x, N: o.env.N[k], B: o.env.B[k] }); }; if (V.d.nose.len > 0) at('Ojiva y fuselaje', V.d.nose.len); if (V.d.booster) { at('Fuselaje e interetapa', e); at('Interetapa y 1.ª etapa', V.xBooster); } }
  // Apertura de paracaídas: cota de masa infinita con factor de apertura 1,8, y pico con el despliegue progresivo simulado
  const d = V.d, zA = sum.apogee, r0 = atmosphere(d.launch.alt + zA, d.launch.dT).rho, r1 = atmosphere(d.launch.alt + Math.min(zA, d.rec.mainAlt), d.launch.dT).rho, md = V.dry.m, vd = Math.sqrt(2 * md * 9.81 / (r1 * Math.max(.005, d.rec.drogueCdS + V.phases[V.phases.length - 1].aero.A * .8))); o.rec.drogueV = sum.vdep; o.rec.drogue = 1.8 * .5 * r0 * sum.vdep ** 2 * d.rec.drogueCdS; o.rec.mainV = vd; o.rec.main = 1.8 * .5 * r1 * vd * vd * d.rec.mainCdS; o.rec.mainG = o.rec.main / md / 9.81; for (let i = n; i < ser.t.length; i++) if (ser.ph[i] === 9) o.rec.soft = Math.max(o.rec.soft, ser.D[i]);
  if (tvc) { let side = 0; for (let i = 0; i < n; i++) side = Math.max(side, Math.abs(ser.F[i] * Math.sin(ser.gimbal[i] * Math.PI / 180))); const e = V.items.filter(i => i.kind === 'motor' && /^(Motor|Tobera)/.test(i.name) && i.stage === (V.phases.length > 1 ? 1 : 0)), J = e.reduce((a, i) => a + i.m * i.len ** 2 / 3, 0), Fm = Math.max(...ser.F.slice(0, n)); o.tvc = { side, de: sum.maxGimbal, torque: J * d.tvc.rate * Math.PI / 180 / .03 + Fm * .001 }; }
  return o;
}
