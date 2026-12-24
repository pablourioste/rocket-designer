/** 38 modelos en vuelo libre (NACA RM L9I30 y L53I01, NASA TR R-100): CD total de Mach 0,75 a 1,7. Uso: node validation/free_flight.ts [-v] */
import { Aero } from '../src/core/aero.ts';
import { readFileSync } from 'node:fs';
import { body, REG, type Row } from './aero_wt.ts';
type Caso = { tipo: string; familia: string; ojiva?: string; ld?: number; rb?: number; conica?: number; esbeltez?: number; K?: number; cd: [number, number][] };
export const CASOS: Record<string, Caso> = JSON.parse(readFileSync(new URL('./data/vuelo-libre-nasa.json', import.meta.url), 'utf8')).casos;
const hex = (n: number, c: number, span: number, sweep: number, thick: number) => ({ n, root: c, tip: c, span, sweep, thick, section: 'biselada' as const, bevel: 1 / 3 });
const NOSE: Record<string, (s: number) => number> = {
  'cono': s => s, 'serie parabólica 1/2': s => (2 * s - .5 * s * s) / 1.5, 'serie parabólica 3/4': s => (2 * s - .75 * s * s) / 1.25, 'parábola': s => 2 * s - s * s, 'x^3/4': s => s ** .75,
  'von Kármán': s => { const t = Math.acos(1 - 2 * s); return Math.sqrt(Math.max(0, t - Math.sin(2 * t) / 2) / Math.PI); }, 'LV Haack': s => { const t = Math.acos(1 - 2 * s); return Math.sqrt(Math.max(0, t - Math.sin(2 * t) / 2 + Math.sin(t) ** 3 / 3) / Math.PI); } };
const HK: Record<string, number[]> = { '12.5': [11.35, 11.51, 11.84, 12.55], '8.91': [11.39, 11.61, 11.91, 12.62], '6.04': [11.54, 11.74, 12.01, 12.64] };
const tabla = (t: [number, number][]) => (x: number) => { let i = 0; while (i < t.length - 2 && t[i + 1][0] <= x) i++; return t[i][1] + (t[i + 1][1] - t[i][1]) * (x - t[i][0]) / (t[i + 1][0] - t[i][0]); };
/** Geometría y Reynolds por metro de cada caso. */
export function modelo(c: Caso) {
  const canon = (M: number) => (17.5 + (M - .8) / .45 * 15.3) * 1e6; // cañón de helio a nivel del mar (R-100: 8e6 a Mach 0,8 y 15e6 a 1,25 con 18 in)
  if (c.tipo === 'ojiva3') { const n = NOSE[c.ojiva!], r = (x: number) => x < 4.5 ? .75 * n(Math.max(0, x) / 4.5) : x < 10.5 ? .75 : .75 * (1 - .564 * (x - 10.5) / 7.5);
    return { re: canon, g: { ...body(18, 4.5, 1.5, r, [4.5, 10.5, 18], [[hex(3, 1.8, 1.8, 1.8, .05), 14.3, .5]]), noseShape: c.ojiva === 'cono' ? 'cono' as const : 'ogiva' as const } }; }
  if (c.tipo === 'conocilindro') return { re: canon, g: { ...body(15.6, 3.6, 1, x => Math.min(.5, .5 * x / 3.6), [3.6, 15.6], [[{ ...hex(4, 1.25, .5, 0, .05), bevel: .32 }, 13.6, .5]]), noseShape: 'cono' as const } };
  if (c.tipo === 'semiesfera') return { re: canon, g: { ...body(12, .5, 1, x => x < .5 ? Math.sqrt(Math.max(0, .25 - (.5 - x) ** 2)) : .5, [.5, 12], [[{ ...hex(4, 1.25, .5, 0, .05), bevel: .32 }, 10, .5]]), noseShape: 'elipse' as const } };
  if (c.tipo === 'n36') { const p = tabla([[0, .03], [.02, .15], [.05, .35], [.1, .6], [.15, .75], [.2, .83], [.3, 1], [.8667, 1], [1, .72]]); return { re: (M: number) => (18 + (M - .8) * 46) * 1e6 / (75 * .0254), g: body(75, 22.5, 5, x => 2.5 * p(x / 75), [22.5, 65, 75], [[hex(3, 9, 9, 9, .25), 61, 2.3]]) }; }
  if (c.tipo === 'cola') { const L = 10.69 + c.ld! * 1.5, rb = c.rb!, r = (x: number) => { if (x <= 10.69) { const s = 1 - x / 10.69; return .75 * (1 - s * s); } const s = (x - 10.69) / (c.ld! * 1.5); return .75 * (1 - (1 - rb) * (c.conica ? s : s * s)); }, xf = L - (c.ld === 1.78 ? 2.9 : 3.38);
    return { re: canon, g: body(L, 10.69, 1.5, r, [10.69, L], [[hex(3, 1.8, 1.8, 1.8, .05), xf, r(xf + .9)]]) }; }
  const L = 7.5 * c.esbeltez!, X = c.K! * L, rt = HK[String(c.esbeltez)][[.2, .4, .6, .8].indexOf(c.K!)], r = (x: number) => x < X ? 3.75 * (1 - (1 - x / X) ** 2) : 3.75 - 2.11 * ((x - X) / (L - X)) ** 2, xt = .9053 * L, ra = r(xt - 4.5);
  const q = ({ '12.5': [27, 42, 82], '8.91': [16.5, 28.5, 60], '6.04': [13.5, 21, 38.5] } as Record<string, number[]>)[String(c.esbeltez)];
  return { re: (M: number) => (M < 1 ? q[0] + (M - .73) / .27 * (q[1] - q[0]) : q[1] + (M - 1) / .6 * (q[2] - q[1])) * 1e6 / (L * .0254), g: body(L, X, 7.5, r, [X, L], [[hex(3, 9, rt - ra, rt - ra, .25), xt - 9, ra]]) };
}
export function vueloLibre(): Record<string, Row[]> { return Object.fromEntries(Object.entries(CASOS).map(([k, c]) => { const { g, re } = modelo(c), a = new Aero(g); return [k, c.cd.map(([M, v]): Row => [M, v, a.drag(M, re(M)).total])]; })); }
const est = (rows: Row[]) => { const e = rows.map(r => 100 * (r[2] / r[1] - 1)); return e.length ? `${Math.sqrt(e.reduce((a, x) => a + x * x, 0) / e.length).toFixed(1).padStart(5)} (${(e.reduce((a, x) => a + x, 0) / e.length).toFixed(1).padStart(5)})` : '    -        '; };
if (process.argv[1]?.endsWith('free_flight.ts')) { const O = vueloLibre(), fam: Record<string, Row[]> = {}, B: [string, number, number][] = [['<0,9', 0, .901], ['0,9-1,1', .901, 1.101], ['>1,1', 1.101, 9]];
  console.log('error cuadrático medio (sesgo), en %'.padEnd(36), B.map(b => b[0].padEnd(16)).join(''));
  for (const [k, r] of Object.entries(O)) { (fam[CASOS[k].familia] ??= []).push(...r); console.log(k.padEnd(36), B.map(([, a, b]) => est(r.filter(p => p[0] >= a && p[0] < b)).padEnd(16)).join('')); if (process.argv.includes('-v')) { const { g, re } = modelo(CASOS[k]), a = new Aero(g); for (const p of r) { const d = a.drag(p[0], re(p[0])); console.log('   ', p[0].toFixed(3), p[1].toFixed(3), p[2].toFixed(3), (p[2] - p[1]).toFixed(3).padStart(7), ' f', (d.body + d.fin).toFixed(3), 'base', d.base.toFixed(3), 'nariz', d.wave.toFixed(3), 'cola', d.tail.toFixed(3), 'aletas', d.finp.toFixed(3)); } } }
  fam.TODO = Object.values(O).flat(); for (const [k, r] of Object.entries(fam)) console.log(('· ' + k).padEnd(36), B.map(([, a, b]) => est(r.filter(p => p[0] >= a && p[0] < b)).padEnd(16)).join('')); }
