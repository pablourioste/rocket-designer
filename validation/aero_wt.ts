/** Compara el modelo con túnel de viento y vuelo libre. Uso: node validation/aero_wt.ts */
import { Aero, type Geometry, type FinSet } from '../src/core/aero.ts';
import type { Fins } from '../src/core/types.ts';
import { readFileSync } from 'node:fs';
const I = .0254;
export const body = (L: number, noseL: number, d: number, r: (x: number) => number, brk: number[], fins: [Partial<Fins>, number, number][], rough = 1e-6): Geometry => ({ len: L * I, dref: d * I, noseLen: noseL * I, noseShape: 'ogiva', r: x => Math.max(0, r(Math.min(x / I, L))) * I, brk: brk.map(b => b * I), rough,
  fins: fins.map(([f, x, rb]): FinSet => { const m = (v?: number) => (v ?? 0) * I; return { f: { n: f.n!, root: m(f.root), tip: m(f.tip), span: m(f.span), sweep: m(f.sweep), thick: m(f.thick), gap: 0, section: f.section!, bevel: f.bevel ?? .5, mat: 'aluminio', cant: 0 }, x: x * I, r: rb * I, after: Math.max(0, L - x - f.root!) * I }; }) });
const k = .726, R = 1.125, Ln = 9.375, rho = (R * R + Ln * Ln) / (2 * R) / k, al = Math.atan(R / Ln), hh = Math.hypot(R, Ln) / 2, dd = Math.sqrt(rho * rho - hh * hh), cx = Ln / 2 + dd * Math.sin(al), cy = R / 2 - dd * Math.cos(al);
const rA = (x: number) => x < Ln ? cy + Math.sqrt(Math.max(0, rho * rho - (x - cx) ** 2)) : x < 39.42 ? R : R - .39375 * Math.min(1, (x - 39.42) / 1.47);
const fA: [Partial<Fins>, number, number] = [{ n: 4, root: 3.38, tip: 2.165, span: 2.103, sweep: 1.214, thick: .123, section: 'biselada', bevel: .5 }, 36.945, R];
export const MODELS = {
  arcas: body(40.95, Ln, 2.25, rA, [Ln, 39.42, 40.95], [fA]), arcasSin: body(40.95, Ln, 2.25, rA, [Ln, 39.42, 40.95], []),
  a53: body(2.5, 1, .25, x => x < 1 ? Math.sqrt(4.0625 ** 2 - (1 - x) ** 2) + .125 - 4.0625 : .125, [1, 2.5], [[{ n: 4, root: .75, tip: .375, span: .125, sweep: .375, thick: .0225, section: 'cuna', bevel: .055 }, 1.75, .125]], 5e-8),
  d3182: { ...body(65.9, 25.9, 6, x => { const s = Math.min(1, x / 25.9); return 3 * (2 * s - .825 * s * s) / 1.175; }, [25.9, 65.9], [[{ n: 4, root: 9.15, tip: 6.54, span: 4.95, sweep: 4.95, thick: 1.37, section: 'cuna', bevel: 1 }, 56.75, 3]]), noseShape: 'parabola' as const },
  blue: { ...body(57.72, 2.56, 2.67, x => x < 2.56 ? 1.03 * x / 2.56 : x < 29.69 ? 1.03 : x < 32.9 ? 1.03 + .305 * (x - 29.69) / 3.21 : 1.335, [2.56, 29.69, 32.9, 57.72], [[{ n: 4, root: 2.42, tip: .47, span: 2.4, sweep: 1.93, thick: .17, section: 'cuna', bevel: 1 }, 54.76, 1.335]]), noseShape: 'cono' as const },
  rm10: body(73.25, 45, 6, x => x / 15 * (2 - x / 45), [45, 73.25], [[{ n: 4, root: 9.07, tip: 9.07, span: 6.85, sweep: 11.86, thick: .454, section: 'perfil' }, 64.5, 2.1]], 5e-7),
  l8a05: body(61, 38.8, 7.76, x => 3.88 - .002577 * (x - 38.8) ** 2, [38.8, 61], [[{ n: 3, root: 9.25, tip: 9.25, span: 5.9, sweep: 10.2, thick: .4625, section: 'perfil' }, 51.75, 2.75]], 5e-7),
};
export type Row = [number, number, number];
export function run(): Record<string, Row[]> {
  const J = (f: string) => JSON.parse(readFileSync('validation/data/' + f, 'utf8')), w = J('wind-tunnel-validation.json'), h = J('held-out-v1.json'), O: Record<string, Row[]> = {}, A = Object.fromEntries(Object.entries(MODELS).map(([k, g]) => [k, new Aero(g, k !== 'a53')])) as Record<keyof typeof MODELS, Aero>;
  const pts = (o: any): { mach: number; value: number }[] => (o.points ?? Object.values(o).find(v => Array.isArray(v) && (v as any)[0]?.mach !== undefined)).map((p: any) => ({ mach: p.mach, value: p.value ?? p.pass2 ?? p.pass1 })), fore = (a: Aero, M: number, re: number) => { const d = a.drag(M, re); return d.total - d.base; }, tot = (a: Aero, M: number, re: number) => a.drag(Math.min(8, M), re).total;
  O['CP Arcas'] = [...w.arcas.cp_percent_transonic.points, ...w.arcas.cp_percent_supersonic.points].map((p: any) => [p.mach, p.value, 100 * A.arcas.xcp(p.mach) / A.arcas.len]);
  O['Cd Arcas'] = [...w.arcas.ca_corr_transonic.points.map((p: any) => [p.mach, p.value, fore(A.arcas, p.mach, 9.8e6)]), ...w.arcas.ca_supersonic_single_pass.points.map((p: any) => [p.mach, p.ca_forebody, fore(A.arcas, p.mach, 9.84e6)])];
  O['Cd Arcas sin aletas'] = w.arcas.ca_corr_fins_off_transonic.points.map((p: any) => [p.mach, p.value, fore(A.arcasSin, p.mach, 9.8e6)]);
  const rn = w.naca_rm_a53d02.table1_rounds; O['Cd A53D02'] = w.naca_rm_a53d02.cd_points_pass2.map((p: any) => { const r = rn.reduce((a: any, b: any) => Math.abs(b.mach - p.mach) < Math.abs(a.mach - p.mach) ? b : a); return [p.mach, p.cd, tot(A.a53, p.mach, r.reynolds_millions * 1e6 / (2.5 * I))]; });
  const D = h.tn_d_3182_model_A; O['CP D-3182'] = pts(D.x_cp_over_d).map(p => [p.mach, 100 * p.value * 6 / 65.9, 100 * A.d3182.xcp(p.mach) / A.d3182.len]); O['CNa D-3182'] = pts(D.cn_alpha_per_rad).map(p => [p.mach, p.value, A.d3182.cna(p.mach)]);
  O['Cd D-3182'] = pts(D.ca_zero_normal_force).map(p => [p.mach, p.value, fore(A.d3182, p.mach, (p.mach === 2 || p.mach > 2.1 ? 2.42e6 : 5e6) / .3048)]);
  const B = h.blue_scout_tn_d_1958, rb = (M: number) => (3.18e6 + (M - .6) / .43 * .94e6) / .3048; O['CP Blue Scout'] = pts(B.x_cp_over_l).map(p => [p.mach, 100 * p.value, 100 * A.blue.xcp(p.mach) / A.blue.len]); O['CNa Blue Scout'] = pts(B.cn_alpha_per_deg).map(p => [p.mach, p.value * 57.2958, A.blue.cna(p.mach)]); O['Cd Blue Scout'] = pts(B.ca_alpha0).map(p => [p.mach, p.value, fore(A.blue, p.mach, rb(p.mach))]);
  O['CP RM-10'] = pts(h.rm10_naca_rm_e50d28.cp_diameters_ahead_of_base_alpha2).map(p => [p.mach, 100 * (73.25 - 6 * p.value) / 73.25, 100 * A.rm10.xcp(p.mach) / A.rm10.len]);
  const rr = (M: number) => (M < 1.5 ? 20e6 + (M - .93) / .57 * 38e6 : M < 2 ? 16e6 + (M - 1) * 60e6 : 15e6 + (M - 1.2) / 1.3 * 63e6) / (73.25 * I); O['Cd RM-10 (vuelo)'] = pts(h.rm10_flight_naca_tn_2944.cd_total).map(p => [p.mach, p.value, tot(A.rm10, p.mach, Math.max(1e7, rr(p.mach)))]);
  O['Cd L8A05 (vuelo)'] = pts(h.naca_rm_l8a05_fineness_7_87.cd_total_model_A).map(p => [p.mach, p.value, tot(A.l8a05, p.mach, (17e6 + (p.mach - .62) / .57 * 38e6) / (61 * I))]);
  return O;
}
export const REG: [string, number, number][] = [['sub', 0, .8], ['trans', .8, 1.2], ['super', 1.2, 99]];
export function errors(rows: Row[], pct: boolean) { return REG.map(([, a, b]) => { const e = rows.filter(r => r[0] >= a && r[0] < b).map(r => pct ? 100 * (r[2] / r[1] - 1) : r[2] - r[1]); return e.length ? { n: e.length, rms: Math.sqrt(e.reduce((q, x) => q + x * x, 0) / e.length), bias: e.reduce((q, x) => q + x, 0) / e.length } : null; }); }
if (process.argv[1]?.endsWith('aero_wt.ts')) { const O = run(), v = process.argv.includes('-v'); for (const [k, r] of Object.entries(O)) { const pct = !k.startsWith('CP'); console.log(k.padEnd(22), errors(r, pct).map((e, i) => e ? `${REG[i][0]} rms ${e.rms.toFixed(1)} sesgo ${e.bias.toFixed(1)}` : `${REG[i][0]} -`).map(x => x.padEnd(30)).join('')); if (v) for (const p of r) console.log('   ', p[0].toFixed(2), p[1].toFixed(3), p[2].toFixed(3), pct ? (100 * (p[2] / p[1] - 1)).toFixed(0) + '%' : (p[2] - p[1]).toFixed(1)); } }
