/** Buscador de piezas: motores sólidos reales (ThrustCurve.org) y componentes de alimentación con ficha pública. */
import { Vehicle, fitLength } from './vehicle.ts';
import { Kernel, IX } from './kernel.ts';
import { limitsOf, physical, shortlist, type Con } from './optimize.ts';
import type { Design, SolidProp } from './types.ts';
export type MotorRow = [string, string, string, string, number, number, number, number, number, number[], number[]];
export const toSolid = (m: MotorRow): SolidProp => ({ type: 'solido', id: m[0], name: `${m[1]} ${m[2]}`, dia: m[4] / 1000, len: m[5] / 1000, massTotal: m[6] / 1000, massProp: m[7] / 1000, t: m[9], F: m[10] });
/** Clase de un motor por impulso total (A = 1,26 a 2,5 N·s; se duplica en cada letra). */
export const motorClass = (I: number) => I <= 1.25 ? '½A' : (k => k < 26 ? String.fromCharCode(65 + k) : 'A' + String.fromCharCode(39 + k))(Math.max(0, Math.ceil(Math.log2(I / 2.5) - 1e-6)));
export interface MotorHit { prop: SolidProp; I: number; cls: string; apogee: number; mmax: number; m0: number; vrail: number; margin: number; bad: string[]; score: number }
/** Prueba cada motor que cabe en el tubo y lo vuela en el diseño actual. stage 1 = primera etapa. */
export function findMotors(d0: Design, rows: SolidProp[], target: number, cons: Con[], stage: 0 | 1 = 0, max = 14): MotorHit[] {
  const b = stage && d0.booster ? d0.booster.body : d0.body, Din = b.dia - 2 * b.wall, dry = new Vehicle({ ...structuredClone(d0), prop: { type: 'ninguno' } }, .2).m0, I0 = 1.35 * Math.sqrt(2 * 9.81 * Math.max(100, target)) * (dry + 1) * 1.25, L = shortlist(rows, Din, I0, .25, 5), hits: MotorHit[] = [];
  for (const m of L) { const e = structuredClone(d0); if (stage && e.booster) e.booster.prop = m; else e.prop = m; fitLength(e); const V = new Vehicle(e, .1), f = Float64Array.from(new Kernel(V).fly()), bad = [...physical(V), ...limitsOf(V, f, cons.filter(c => c.m !== 'apogee'))].filter(g => g.g > 1e-6).map(g => g.label), M = stage ? V.lower! : V.upper; hits.push({ prop: m, I: M.Itot, cls: motorClass(M.Itot), apogee: f[0], mmax: f[IX.mmax], m0: V.m0, vrail: f[IX.vrail], margin: f[IX.minMargin], bad: [...new Set(bad)], score: Math.abs(f[0] - target) / target + new Set(bad).size * .4 }); }
  return hits.sort((a, b) => a.score - b.score).slice(0, max);
}
export interface Part { kind: 'botella' | 'regulador' | 'valvula'; name: string; url: string; /** L */ vol?: number; /** bar */ p: number; pOut?: [number, number]; dia?: number; len?: number; kg?: number; cv?: number; note?: string }
export const PARTS: Part[] = [
  { kind: 'botella', name: 'Dominator HPA 68 ci (1,1 L)', url: 'https://www.evike.com/products/113032/Dominator-Carbon-Fiber-HPA-Tank-w-Regulator-Model-68ci-4500psi/', vol: 1.11, p: 310, dia: .1, len: .27, kg: 1.08 },
  { kind: 'botella', name: 'Best Fittings Weekender 1,1 L', url: 'https://gildersonline.co.uk/?p=29638', vol: 1.1, p: 300, dia: .085, len: .425, kg: 1.8, note: 'Peso y largo con válvula' },
  { kind: 'botella', name: 'Acecare 2 L CE', url: 'https://www.ebay.com/itm/235049423828', vol: 2, p: 300, dia: .115, len: .338, kg: 1.65 },
  { kind: 'botella', name: 'SEFIC 6,8 L', url: 'https://seficgroup.en.alibaba.com/product/60761519414-802834254/HPA_paintball_tank_composite_carbon_fiber_cylinder_air_tank_for_pcp_airgun_with_valve.html', vol: 6.8, p: 300, dia: .157, len: .53, kg: 3.9 },
  { kind: 'regulador', name: 'Aqua Environment 1247-1', url: 'https://erp.nuvair.com/manuals/AE/1247_Regulator.pdf', p: 414, pOut: [14, 69], cv: .03, kg: .15 },
  { kind: 'regulador', name: 'Aqua Environment 873-1500', url: 'https://www.nuvair.com/873-1500.html', p: 414, pOut: [0, 103], cv: .8, kg: 1.3, note: 'Peso publicado para el 873-400, mismo cuerpo' },
  { kind: 'regulador', name: 'Tescom 44-4200 (Cv 2)', url: 'https://emerson.com/documents/automation/catalog-44-4200-series-cng-pressure-regulator-tescom-en-5332600.pdf', p: 414, pOut: [0, 345], cv: 2, note: 'Carga por domo' },
  { kind: 'regulador', name: 'Tescom 26-1200 (Cv 3,3)', url: 'https://discreteautomation.emerson.com/product/tescom-26-1200', p: 414, pOut: [0, 414], cv: 3.3, note: 'Carga por domo; común en banco' },
  { kind: 'valvula', name: 'Swagelok SS-43GS4 (1/4")', url: 'https://products.swagelok.com/en/c/2-way-straight-pattern/p/SS-43GS4?q=SS-43GS4', p: 206, cv: 1.4 },
  { kind: 'valvula', name: 'Swagelok SS-45S8 (1/2")', url: 'https://products.swagelok.com/ja/c/2-way-직선형/p/SS-45S8?q=SS-45S8', p: 172, cv: 12 },
];
export interface Need { key: string; kind: Part['kind']; title: string; req: string; ok: (p: Part) => string[]; fits: { part: Part; why: string[] }[] }
/** Requisitos del sistema de alimentación y qué piezas del catálogo los cumplen. */
export function feedNeeds(V: Vehicle, stage: 0 | 1 = 0): Need[] {
  const s = (stage ? V.lower : V.upper)?.liq; if (!s) return []; const q = s.prop, bar = (x: number) => x / 1e5, self = q.feed === 'autopresion' && q.prop.startsWith('N2O');
  const pt = s.fu.p, mo = s.mdot * q.of / (1 + q.of), mf = s.mdot / (1 + q.of), Q = mf / s.fu.rho + (self ? 0 : mo / s.ox.rho), rhoG = pt / (296.8 * 280), mg = Q * rhoG;
  const p1 = 1.3 * pt, pr = Math.max(.528, pt / p1), flux = p1 / Math.sqrt(296.8 * 260) * Math.sqrt(2 * 1.4 / .4 * (pr ** (2 / 1.4) - pr ** (2.4 / 1.4))), cvR = mg / flux / 1.7e-5; // 1 Cv ≈ 1,7e-5 m² de área efectiva
 
  const dp = q.pc * Math.max(.03, q.dpLine / 2), cvO = mo / Math.sqrt(2 * s.ox.rho * dp) / 1.7e-5, cvF = mf / Math.sqrt(2 * s.fu.rho * dp) / 1.7e-5, vL = s.gas.vol * 1e3, Dm = s.ox.dia, f = (x: number, n = 1) => x.toFixed(n).replace('.', ',');
  const N: Omit<Need, 'fits'>[] = [
    { key: 'bot', kind: 'botella', title: 'Botella de N2', req: `≥ ${f(vL, 2)} L a 300 bar y Ø ≤ ${f(Dm * 100)} cm`, ok: p => [...(p.vol! < vL * .97 ? ['volumen insuficiente'] : []), ...(p.dia! > Dm ? ['no entra en el tubo'] : [])] },
    { key: 'reg', kind: 'regulador', title: 'Regulador de N2', req: `Cv ≥ ${f(cvR, 2)} con salida a ${f(bar(pt), 0)} bar`, ok: p => [...(p.cv! < cvR ? ['Cv insuficiente'] : []), ...(p.pOut![0] > bar(pt) || p.pOut![1] < bar(pt) ? ['fuera de su rango de salida'] : [])] },
    { key: 'vox', kind: 'valvula', title: 'Válvula principal de oxidante', req: `Cv ≥ ${f(cvO, 2)} a ${f(bar(s.ox.p), 0)} bar`, ok: p => [...(p.cv! < cvO ? ['Cv insuficiente'] : []), ...(p.p < bar(s.ox.p) * 1.5 ? ['presión nominal justa (menos de 1,5 veces)'] : []), ...(q.prop.startsWith('LOX') ? ['confirmar servicio criogénico y limpieza de oxígeno'] : [])] },
    { key: 'vfu', kind: 'valvula', title: 'Válvula principal de combustible', req: `Cv ≥ ${f(cvF, 2)} a ${f(bar(pt), 0)} bar`, ok: p => [...(p.cv! < cvF ? ['Cv insuficiente'] : []), ...(p.p < bar(pt) * 1.5 ? ['presión nominal justa (menos de 1,5 veces)'] : [])] }];
  return N.map(n => ({ ...n, fits: PARTS.filter(p => p.kind === n.kind).map(part => ({ part, why: n.ok(part) })).sort((a, b) => a.why.length - b.why.length || (a.part.vol ?? a.part.cv ?? 0) - (b.part.vol ?? b.part.cv ?? 0)) }));
}
