/** Estabilidad a lo largo de toda la misión: qué vuela en cada fase, dónde están su CG y su CP y en qué tramos falla. */
import type { Vehicle } from './vehicle.ts';
export interface FlightSeries { t: number[]; z: number[]; v: number[]; M: number[]; q: number[]; margin: number[]; aoa: number[]; F: number[]; roll: number[]; wn: number[]; zeta: number[]; ph: number[] }
export interface Limits { min: number; max: number; aoa?: number; roll?: number }
/** Un instante de la misión. tp es el tiempo desde que empieza la fase. */
export interface Moment { id: string; name: string; t: number; phase: number; tp: number; z: number; M: number; q: number; m: number; cg: number; cp: number; margin: number; propellant: number; aoa: number; loaded: boolean }
export interface Span { t0: number; t1: number; phase: number; kind: 'inestable' | 'bajo' | 'alto' | 'ataque' | 'resonancia' | 'sincontrol'; worst: number; at: number; M: number }
export interface PhaseReport { i: number; name: string; t0: number; t1: number; ign: number; off: number; min: number; tMin: number; max: number; ok: boolean }
export interface StabilityReport { moments: Moment[]; phases: PhaseReport[]; spans: Span[]; t1: number }
/** Por debajo de esta presión dinámica el aire ya no mueve el cohete y el margen no dice nada. */
export const QMIN = 60;
export function phaseAt(V: Vehicle, t: number): { phase: number; tp: number } { const d = V.phases[0].dur; return V.phases.length > 1 && t > d ? { phase: 1, tp: t - d } : { phase: 0, tp: t }; }
/** Estado del cohete en el instante t del vuelo. */
export function momentAt(V: Vehicle, s: FlightSeries, t: number, id = '', name = ''): Moment {
  let a = 0, b = s.t.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (s.t[m] <= t) a = m; else b = m; } const i = t - s.t[a] < s.t[b] - t ? a : b, { phase, tp } = phaseAt(V, t), ph = V.phases[phase], q = ph.mass(tp), M = s.M[i], cp = ph.aero.xcp(Math.max(.05, M)), full = ph.motor.propMass || 1, left = Math.max(0, q.m - ph.mass(1e9).m);
  return { id, name, t, phase, tp, z: s.z[i], M, q: s.q[i], m: q.m, cg: q.cg, cp, margin: (cp - q.cg) / ph.aero.g.dref, propellant: Math.min(1, left / full), aoa: s.aoa[i], loaded: s.q[i] > QMIN };
}
export function stabilityOf(V: Vehicle, s: FlightSeries, events: { t: number; name: string }[], lim: Limits): StabilityReport {
  const two = V.phases.length > 1, tA = events.find(e => /Apogeo/.test(e.name))?.t ?? s.t[s.t.length - 1], rail = events.find(e => /ra[ií]l/.test(e.name))?.t ?? 0, d0 = V.phases[0].dur, out: Moment[] = [], phases: PhaseReport[] = [], spans: Span[] = [];
  const idx = (i: number) => !two ? 0 : s.ph[i] === 0 ? 0 : 1; const push = (id: string, name: string, t: number) => { if (t >= 0 && t <= tA + 1e-6 && Number.isFinite(t)) out.push(momentAt(V, s, t, id, name)); };
  push('rail', 'Salida del raíl', rail); const im = s.M.findIndex((m, i) => m >= 1 && s.t[i] > rail); if (im > 0 && s.t[im] < tA) push('m1', 'Mach 1', s.t[im]);
  V.phases.forEach((ph, p) => {
    const t0 = p ? d0 : 0, t1 = p || !two ? tA : Math.min(d0, tA), off = t0 + ph.burnEnd; let mn = 1e9, tm = NaN, mx = -1e9, qx = -1, tq = NaN;
    for (let i = 0; i < s.t.length; i++) { const t = s.t[i]; if (t < Math.max(t0, rail) || t > t1 || idx(i) !== p) continue; if (s.q[i] > qx) { qx = s.q[i]; tq = t; } if (s.q[i] < QMIN || s.v[i] < 5) continue; const g = s.margin[i]; if (g < mn) { mn = g; tm = t; } if (g > mx) mx = g; }
    if (p) { push('sep', 'Separación', t0 + 1e-3); if (ph.ign > 0) push('ign', 'Encendido', t0 + ph.ign); }
    push('q' + p, 'Presión máxima', tq); push('off' + p, 'Apagado', off); if (Number.isFinite(tm)) push('min' + p, 'Margen mínimo', tm);
    phases.push({ i: p, name: two ? p ? 'Segunda etapa' : 'Las dos etapas juntas' : 'Cohete completo', t0, t1, ign: t0 + ph.ign, off, min: mn < 1e8 ? mn : NaN, tMin: tm, max: mx > -1e8 ? mx : NaN, ok: mn >= lim.min && mx <= lim.max });
  });
  push('apo', 'Apogeo', tA); out.sort((a, b) => a.t - b.t);
  /* Tramos seguidos que se salen de los límites. */
  let cur: Span | null = null; const tvc = !!V.d.tvc?.on, aoaMax = lim.aoa ?? 12, rs = lim.roll ?? .3;
  const add = (kind: Span['kind'] | null, i: number, x: number, worse: (a: number, b: number) => boolean) => { const p = idx(i); if (cur && (cur.kind !== kind || cur.phase !== p)) { if (cur.t1 - cur.t0 > .04) spans.push(cur); cur = null; } if (!kind) return; if (!cur) cur = { t0: s.t[i], t1: s.t[i], phase: p, kind, worst: x, at: s.t[i], M: s.M[i] }; else { cur.t1 = s.t[i]; if (worse(x, cur.worst)) { cur.worst = x; cur.at = s.t[i]; cur.M = s.M[i]; } } }, lo = (a: number, b: number) => a < b, hi = (a: number, b: number) => a > b;
  const scan = (f: (i: number) => [Span['kind'], number] | null, worse: (a: number, b: number) => boolean) => { cur = null; for (let i = 0; i < s.t.length; i++) { if (s.t[i] < rail || s.t[i] > tA || s.q[i] < QMIN || s.v[i] < 5) { add(null, i, 0, worse); continue; } const r = f(i); add(r ? r[0] : null, i, r ? r[1] : 0, worse); } if (cur) spans.push(cur); cur = null; };
  scan(i => { const g = s.margin[i]; if (g < 0) return tvc && s.F[i] > 0 ? null : [tvc ? 'sincontrol' : 'inestable', g]; return g < lim.min && !(tvc && s.F[i] > 0) ? ['bajo', g] : null; }, lo);
  scan(i => s.margin[i] > lim.max ? ['alto', s.margin[i]] : null, hi);
  scan(i => s.q[i] > 400 && s.t[i] < tA - 1 && Math.abs(s.aoa[i]) > aoaMax ? ['ataque', Math.abs(s.aoa[i])] : null, hi);
  scan(i => { const r = Math.abs(s.roll[i]), w = s.wn[i]; return r > .3 && w > 0 && Math.abs(r / w - 1) < rs ? ['resonancia', Math.abs(r / w - 1)] : null; }, lo);
  spans.sort((a, b) => a.t0 - b.t0);
  /* Une cortes breves y, si ya es inestable, no repite lo que solo es su consecuencia. */
  const out2: Span[] = []; for (const q of spans) { const p = [...out2].reverse().find(x => x.kind === q.kind && x.phase === q.phase); if (p && q.t0 - p.t1 < .6) { p.t1 = q.t1; if (q.kind === 'alto' || q.kind === 'ataque' ? q.worst > p.worst : q.worst < p.worst) { p.worst = q.worst; p.at = q.at; p.M = q.M; } } else out2.push(q); }
  const first = out2.find(q => q.kind === 'inestable' || q.kind === 'sincontrol')?.t0 ?? Infinity; return { moments: out, phases, spans: out2.filter(q => q.kind === 'inestable' || q.kind === 'sincontrol' || q.t0 < first), t1: tA };
}
