/** Descenso medido (altímetro y GPS) de 11 vuelos contra el del programa, desde el apogeo real. Uso: node validation/caidas.ts */
import { readFileSync, writeFileSync } from 'node:fs';
import { atmosphere } from '../src/core/atmosphere.ts';
import { descend, TUMBLE } from '../src/core/flight.ts';
import { interp } from '../src/core/math.ts';
export interface Caida { name: string; m: number; r: number; elev: number; z: number[]; u: number[]; v: number[]; T: number[]; p: number[]; drogue: number | null; main: number; zMain: number; lag: number; nota: string; t: number[]; h: number[]; gps?: { t: number[]; x: number[]; y: number[]; v0: number[] } }
export const CAIDAS: Caida[] = JSON.parse(readFileSync(new URL('./caidas.json', import.meta.url), 'utf8'));
/** Vuela la bajada. k = factor sobre el CdS publicado. Devuelve series desde el apogeo. */
export function baja(c: Caida, k = 1) {
  const A = Math.PI * c.r ** 2, air = (z: number) => { const T = interp(c.z, c.T, z), p = interp(c.z, c.p, z); return { ...atmosphere(c.elev + z), T, p, rho: p / (287.053 * T) }; }, t: number[] = [0], z = [c.h[0]], x = [0], y = [0], v0 = c.gps?.v0 ?? [0, 0];
  const e = descend([0, 0, c.h[0], v0[0], v0[1], 0], 0, c.m, A, { drogueCdS: c.drogue ?? 0, mainCdS: c.main, mainAlt: c.zMain }, air, q => [interp(c.z, c.u, q), interp(c.z, c.v, q), 0], c.elev, k, (tt, s) => { t.push(tt); z.push(s[2]); x.push(s[0]); y.push(s[1]); }, c.lag); return { t, z, x, y, end: e.t, v: e.v };
}
/** Tiempo en bajar desde el 90 % del apogeo hasta el final del registro. */
const dt = (t: number[], h: number[], a: number, b: number) => { const at = (q: number) => { const i = h.findIndex(x => x <= q); return i < 1 ? t[Math.max(0, i)] : t[i - 1] + (t[i] - t[i - 1]) * (h[i - 1] - q) / (h[i - 1] - h[i] || 1); }; return at(b) - at(a); };
export function resumen(c: Caida) {
  const a = .9 * c.h[0], b = Math.max(20, c.h[c.h.length - 1] + 5), med = dt(c.t, c.h, a, b), sim = (k: number) => { const s = baja(c, k); return dt(s.t, s.z, a, b); }, t1 = sim(1); let lo = .1, hi = 4; for (let i = 0; i < 20; i++) { const m = Math.sqrt(lo * hi); if (sim(m) < med) lo = m; else hi = m; } const k = Math.sqrt(lo * hi);
  let dr: { med: number; sim: number; err: number; ruta: number; dv: [number, number] } | undefined; if (c.gps) { const s = baja(c, c.drogue ? k : 1), n = c.gps.t.length - 1, T = c.gps.t[n], T0 = .2 * T, X = interp(s.t, s.x, T) - interp(s.t, s.x, T0), Y = interp(s.t, s.y, T) - interp(s.t, s.y, T0), mx = c.gps.x[n] - interp(c.gps.t, c.gps.x, T0), my = c.gps.y[n] - interp(c.gps.t, c.gps.y, T0); // el GPS se queda pillado cerca del apogeo: se compara desde el 20 % de la bajada
    dr = { med: Math.hypot(mx, my), sim: Math.hypot(X, Y), err: Math.hypot(X - mx, Y - my), ruta: 180 / Math.PI * Math.acos(Math.max(-1, Math.min(1, (X * mx + Y * my) / (Math.hypot(X, Y) * Math.hypot(mx, my) || 1)))), dv: [(mx - X) / (T - T0), (my - Y) / (T - T0)] }; }
  return { med, t1, k: c.drogue ? k : NaN, dr };
}
if (process.argv[1]?.endsWith('caidas.ts')) { console.log('vuelo        bajada medida / simulada [s]  error   factor de CdS que la iguala | deriva medida / simulada [m]  distancia entre puntos  rumbo');
  for (const c of CAIDAS) { const r = resumen(c); console.log(c.name.padEnd(11), r.med.toFixed(1).padStart(7), r.t1.toFixed(1).padStart(7), `${(100 * (r.t1 / r.med - 1)).toFixed(0)}%`.padStart(6), Number.isNaN(r.k) ? '   -  ' : r.k.toFixed(2).padStart(6), r.dr ? `| ${r.dr.med.toFixed(0)} / ${r.dr.sim.toFixed(0)}  ${r.dr.err.toFixed(0)} m (${(100 * r.dr.err / c.h[0]).toFixed(0)} % de la altura)  ${r.dr.ruta.toFixed(0)}°  viento real − modelo ${r.dr.dv.map(x => x.toFixed(1)).join(', ')} m/s` : '|', c.nota); }
  if (process.argv.includes('--guardar')) writeFileSync(new URL('../web/src/caidas.json', import.meta.url), JSON.stringify(CAIDAS.map(c => { const r = resumen(c); return { name: c.name, h: Math.round(c.h[0]), med: +r.med.toFixed(1), sim: +r.t1.toFixed(1), k: c.drogue ? +r.k.toFixed(2) : null, dr: r.dr && c.drogue ? [Math.round(r.dr.med), Math.round(r.dr.sim), Math.round(r.dr.ruta)] : null, nota: c.nota }; }))); }
