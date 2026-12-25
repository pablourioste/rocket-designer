/** De la misión al cohete: estima un primer diseño y lo optimiza. Es un generador de problemas para poder repartirlos entre hilos. */
import { atmosphere } from './atmosphere.ts';
import { noseRadius } from './aero.ts';
import { MATERIALS, type Design, type GrainProp, type Prop, type SolidProp } from './types.ts';
import { Vehicle, fitLength } from './vehicle.ts';
import { PROPS } from './liquid.ts';
import { burnGrain, grainDefault, propellantOf, throatFor } from './grain.ts';
import { base, boosterDefault, liquidDefault } from './presets.ts';
import { boosterChute } from './booster.ts';
import { autoBounds, CONS, defaultVars, optimize, shortlist, variable, type Con, type OptOut, type Problem } from './optimize.ts';
export type Kind = 'comercial' | 'grano' | 'N2O/Etanol' | 'LOX/Etanol' | 'LOX/RP-1' | 'LOX/CH4';
export interface Mission { target: number; payload: number; payLen: number; payDia: number; kind: Kind; stages: 1 | 2 | 0; alt: number; wind: number; /** Aceleración máxima admisible [g]. */ gmax?: number }
export interface Task { P: Problem; budget: number; label: string; sigma?: number }
export interface Option { stages: 1 | 2; design: Design; ok: boolean; m0: number; apogee: number; len: number; mmax: number; amax: number; miss: string[] }
/** Paracaídas para 25 m/s con el de frenado y 6 m/s al tocar suelo. */
export function sizeRecovery(d: Design): void { const V = new Vehicle(d, .15), w = V.dry.m * 9.81, r = atmosphere(d.launch.alt).rho, S = 2 * w / (r * 36), Sd = Math.min(S / 3, 2 * w / (r * 625)); d.rec = { drogueCdS: Sd, mainCdS: S - Sd, mainAlt: d.rec.mainAlt || 450 }; if (d.booster) d.booster.cds = +boosterChute(V, 7).toFixed(3); }
/** Grano BATES casi neutro para un impulso y un diámetro dados, con la garganta a 45 bar. */
export function grainFor(I: number, Dmax: number, prop = 'KNSB', p = 45e5): GrainProp {
  const q = grainDefault({ prop }), rho = propellantOf(q).rho, isp = prop.startsWith('KN') ? 125 : 210, m = I / (isp * 9.81), D = Math.min(Dmax, Math.max(.03, Math.cbrt(m / (rho * .85 * Math.PI / 4 * 5.5)))), core = .34 * D, L = 1.5 * D + .5 * core, seg = Math.max(1, Math.min(10, Math.round(m / (rho * Math.PI / 4 * (D * D - core * core) * L))));
  q.grain = { ...q.grain, D, core, seg, L: Math.min(2.2 * D, m / (rho * Math.PI / 4 * (D * D - core * core) * seg)) }; if (!prop.startsWith('KN')) q.ero = 5e-5; q.dt = throatFor(q, p); q.eps = 7; const J = (q.dt / core) ** 2; if (J > .5) { q.grain.core = q.dt / Math.sqrt(.5); q.dt = throatFor(q, p); } return q;
}
const hot = (target: number) => Math.sqrt(2 * 9.81 * target) * 1.3 / 320 > 2 ? 'aluminio' : 'fibra';
function body(m: Mission, D: number, mat: string): Design {
  const d = base({ name: `Sonda ${(m.target / 1000).toFixed(m.target % 1000 ? 1 : 0).replace('.', ',')} km` }), wall = Math.max(.0015, D * .013); d.body = { dia: D, len: 1, mat: 'fibra', wall, auto: true }; d.tail = { len: 0, dia: D }; d.nose = { shape: 'vonkarman', len: 4.5 * D, mat, wall: mat === 'fibra' ? .002 : .0015 };
  let x0 = d.nose.len * .4; while (x0 < d.nose.len && noseRadius('vonkarman', x0, d.nose.len, D / 2) - d.nose.wall < m.payDia / 2 + .002) x0 += .005; const la = .18, lr = Math.max(.15, 1.5 * D);
  d.masses = [{ name: 'Carga útil', mass: m.payload, x: x0, len: m.payLen, dia: m.payDia }, { name: 'Aviónica', mass: .4 + .1 * m.payload, x: x0 + m.payLen + .02, len: la }, { name: 'Recuperación', mass: .4 + .12 * m.payload, x: x0 + m.payLen + la + .04, len: lr }];
  d.fins = { n: 4, root: 1.8 * D, tip: .7 * D, span: D, sweep: 1.1 * D, thick: Math.max(.003, D * .035), gap: .01, section: 'biselada', bevel: .2, mat, cant: 0 }; d.launch = { ...d.launch, alt: m.alt, wind: m.wind, rail: m.target > 6000 ? 12 : m.target < 1500 ? 4 : 8 }; return d;
}
const G0 = 9.81;
/** Agranda el cohete entero manteniendo proporciones y empuje/peso. */
function grow(d: Design, k: number): void {
  const D0 = d.nose.len, up = (q: Prop) => { if (q.type === 'liquido') { q.thrust *= k ** 2.6; q.burn *= k ** .4; } else if (q.type === 'grano') { const g = q.grain; g.D *= k; g.L *= k; g.core *= k; g.depth *= k; g.width *= k; g.offset *= k; q.dt *= k; } }, fin = (f: Design['fins']) => { f.root *= k; f.tip *= k; f.span *= k; f.sweep *= k; f.thick *= k; };
  d.nose.len *= k; for (const m of d.masses) m.x += d.nose.len - D0; d.body.dia *= k; d.tail.dia *= k; d.tail.len *= k; d.body.wall *= k; fin(d.fins); up(d.prop); if (d.booster) { const b = d.booster; b.body.dia *= k; b.body.wall *= k; b.tail.dia *= k; b.inter *= k; fin(b.fins); up(b.prop); } fitLength(d);
}
/** Genera los problemas en orden; recibe la solución de cada uno y devuelve el diseño final. */
export function* plan(m: Mission, stages: 1 | 2, rows: SolidProp[], budget = 1500): Generator<Task, Option, OptOut> {
  const mat = hot(m.target), Dp = Math.max(.054, Math.ceil((m.payDia + 2 * Math.max(.0015, m.payDia * .013) + .005) * 200) / 200), v = Math.sqrt(2 * G0 * m.target) * (1.42 + .15 * Math.exp(-m.target / 4000)), solid = m.kind === 'comercial' || m.kind === 'grano', isp = m.kind === 'grano' ? (m.target > 4000 ? 205 : 125) : m.kind === 'comercial' ? 200 : 215, cons: Con[] = CONS.map(c => ({ ...c, ...(c.m === 'amax' && m.gmax ? { max: m.gmax } : {}) }));
  // Masa por etapa con índice estructural típico: s = masa inerte / (inerte + propulsante).
  const s = m.kind === 'comercial' ? .42 : m.kind === 'grano' ? .3 : .38, up = m.payload * 1.25 + 1.5 + 90 * Dp * Dp, stage = (mu: number, dv: number) => { const r = Math.min(Math.exp(dv / (isp * G0)), .92 / s), m0 = mu * r * (1 - s) / (1 - r * s); return { mp: (m0 - mu) * (1 - s), m0 }; };
  const s2 = stage(up, stages === 2 ? v * .5 : v), s1 = stages === 2 ? stage(s2.m0 + 1.2, v * .5) : null, I2 = s2.mp * isp * G0, I1 = s1 ? s1.mp * isp * G0 : 0;
  const d = body(m, Dp, mat), din = (D: number) => D - 2 * Math.max(.0015, D * .013), launch = s1?.m0 ?? s2.m0; let motors: SolidProp[] | undefined, motorsB: SolidProp[] | undefined;
  const make = (I: number, m0: number, D: number, tw: number): Prop => {
    if (m.kind === 'grano') { const p = m.target > 4000 ? 'APCP' : 'KNSB', q = grainFor(I, din(D) - .014, p); return q; }
    const T = tw * m0 * G0; return liquidDefault({ prop: m.kind, of: PROPS[m.kind].ofBest, feed: m.kind.startsWith('N2O') ? 'autopresion' : 'regulado', thrust: T, burn: Math.max(1.8, I / T), peDesign: stages === 2 && tw < 7 ? .4e5 : .75e5 }); };
  // El diámetro crece hasta que el motor no resulta demasiado largo.
  let D = Dp; if (m.kind !== 'comercial') { const mp = s2.mp, rho = solid ? 1500 : 700; while (mp / (rho * Math.PI / 4 * D * D) > 9 * D) D += .005; if (D > Dp) Object.assign(d, { ...body(m, D, mat), name: d.name }); }
  if (m.kind === 'comercial') { for (let k = 0; ; k++) { motors = shortlist(rows, din(D * 1.3), I2, .4, 3); if (motors.length > 8 || k > 14) break; D += .01; } Object.assign(d, { ...body(m, D, mat), name: d.name }); const L = shortlist(rows, din(D) - .001, I2, .4, 3); d.prop = L[L.length >> 1] ?? motors![0] ?? rows[0]; } else d.prop = make(I2, s2.m0, D, stages === 2 ? 6 : 8);
  if (stages === 2) {
    let Db = D, q: Prop; if (m.kind === 'comercial') { for (let k = 0; ; k++) { motorsB = shortlist(rows, din(Db * 1.3), I1, .4, 3); if (motorsB.length > 8 || k > 14) break; Db += .01; } const L = shortlist(rows, din(Db) - .001, I1, .4, 3); q = L[L.length >> 1] ?? motorsB![0] ?? rows[0]; } else { const rho = solid ? 1500 : 700; while (s1!.mp / (rho * Math.PI / 4 * Db * Db) > 9 * Db) Db += .005; q = make(I1, launch, Db, 9); }
    d.booster = boosterDefault(Db, q); d.booster.body.auto = true; d.booster.inter = Math.max(.12, .8 * Db, (Db - D) * 1.6); d.booster.fins.mat = mat;
  }
  fitLength(d); sizeRecovery(d);
  const ids = [...defaultVars(d), ...(m.kind === 'comercial' ? ['motor', 'dia', ...(stages === 2 ? ['b.motor', 'b.dia'] : [])] : []), ...(stages === 2 ? ['b.ign'] : []), ...(stages === 2 && m.kind !== 'comercial' ? ['b.dia'] : [])], fixD = (b: { id: string; min: number; max: number }[]) => b.map(q => q.id === 'dia' ? { ...q, min: Dp, max: Math.max(q.max, Dp * 1.4) } : q);
  const spec = m.kind === 'comercial' ? { goals: [{ m: 'apogee', dir: 'val' as const, target: m.target, w: 1 }], cons } : { goals: [{ m: 'm0', dir: 'min' as const, w: 1 }], cons: [...cons, { m: 'apogee', min: m.target, on: true }] };
  const wide = (e: Design) => fixD(autoBounds(e, ids, .65).map(b => { const q = variable(b.id); return q.type ? b : { ...b, max: Math.min(q.max, Math.max(b.max, 2.3 * q.get(e))) }; }));
  let P: Problem = { d0: d, bounds: wide(d), spec, motors, motorsB }, r = yield { P, budget, label: `Diseño de ${stages} etapa${stages > 1 ? 's' : ''}` };
  for (let k = 0; k < 2 && r.ev.viol > 1e-3; k++) { const mv = r.ev.g.some(g => g.id === 'heat' && g.g > 0) ? (['fibra', 'aluminio', 'acero'][Math.min(2, ['fibra', 'aluminio', 'acero'].indexOf(r.design.nose.mat) + 1)]) : null, e = structuredClone(r.design); if (mv) { e.nose.mat = e.fins.mat = mv; if (e.booster) e.booster.fins.mat = mv; } const short = m.kind !== 'comercial' && r.ev.f[0] < .88 * m.target ? Math.min(1.45, (m.target / Math.max(100, r.ev.f[0])) ** .5) : 1; if (short > 1) grow(e, short); P = { ...P, d0: e, bounds: wide(e) }; const q = yield { P, budget, label: 'Corrigiendo restricciones' }; if (q.ev.viol < r.ev.viol) r = q; }
  sizeRecovery(r.design); P = { ...P, d0: r.design, bounds: fixD(autoBounds(r.design, ids, .25)) }; const q = yield { P, budget: Math.round(budget * .4), label: 'Afinando', sigma: .06 }; if (q.ev.viol <= 1e-3 && (r.ev.viol > 1e-3 || q.ev.obj <= r.ev.obj + 1e-6 || m.kind !== 'comercial')) r = q; sizeRecovery(r.design);
  const V = r.ev.V, f = r.ev.f; return { stages, design: r.design, ok: r.ev.viol <= 5e-3 && Math.abs(f[0] / m.target - 1) < .05, m0: V.m0, apogee: f[0], len: V.len, mmax: f[2], amax: f[3], miss: r.ev.g.filter(g => g.g > 5e-3).map(g => g.label) };
}
/** Decide entre una y dos etapas con los dos diseños ya optimizados. */
export function choose(o: Option[]): { best: Option; why: string } {
  const a = o.find(x => x.stages === 1), b = o.find(x => x.stages === 2), n = (x: number) => x.toFixed(1).replace('.', ','); if (!a || !b) return { best: o[0], why: '' };
  if (a.ok && !b.ok) return { best: a, why: 'Con dos etapas no ha salido un diseño que cumpla todos los límites; con una sí.' }; if (b.ok && !a.ok) return { best: b, why: `Con una sola etapa no se cumple todo (${a.miss.join(', ').toLowerCase() || 'no llega a la altura'}); con dos sí.` };
  const k = b.m0 / a.m0; return k < .8 ? { best: b, why: `Dos etapas pesan ${n(b.m0)} kg frente a ${n(a.m0)} kg: el ahorro compensa la separación y el segundo encendido.` } : { best: a, why: `Dos etapas pesarían ${n(b.m0)} kg frente a ${n(a.m0)} kg: no compensa añadir separación y un encendido en vuelo.` };
}
/** Versión de un solo hilo. */
export function fromMission(m: Mission, rows: SolidProp[], budget = 1500, seed = 1): { best: Option; all: Option[]; why: string } {
  const all = (m.stages ? [m.stages] : m.target < 2500 ? [1] : [1, 2]).map(s => { const g = plan(m, s as 1 | 2, rows, budget); let x = g.next(); while (!x.done) x = g.next(optimize(x.value.P, { budget: x.value.budget, sigma: x.value.sigma, seed })); return x.value; }); return { ...choose(all), all };
}
void burnGrain;
