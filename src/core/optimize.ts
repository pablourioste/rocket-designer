/**
 * Optimizador.
 *  - Variables: cualquier parámetro del diseño, continuo, entero o de elección (número y sección de aletas, forma de ojiva, material, grano...).
 *  - Criterios: varias magnitudes del catálogo con peso, para maximizar, minimizar o acercar a un valor.
 *  - Restricciones: mínimo y máximo sobre cualquier magnitud, más las físicas (cabe, tobera en la cola, inyector...), que no se pueden apagar.
 *  - Monte Carlo: criterios y restricciones se evalúan sobre n vuelos dispersos y se exigen con una probabilidad dada.
 *  - Búsqueda: CMA-ES con orden de factibilidad (Deb) y reinicios, en forma de generador: quien lo usa decide cómo repartir cada generación.
 */
import { clamp, rng } from './math.ts';
import { Vehicle, fitLength } from './vehicle.ts';
import { IX, Kernel, OUT, type Pert } from './kernel.ts';
import { metric } from './metrics.ts';
import { GRAINS, PROPELLANTS } from './grain.ts';
import { MATERIALS, type Design, type Fins, type GrainProp, type LiquidProp, type NozzleOpt, type Prop, type SolidProp } from './types.ts';
import { NOZ } from './nozzle.ts';
import type { WindProf } from './wind.ts';
export interface Var { id: string; label: string; unit: string; k: number; min: number; max: number; group: string; type?: 'int' | 'cat'; opts?: string[]; names?: string[]; when: (d: Design) => boolean; get: (d: Design) => number; set: (d: Design, v: number) => void }
export const VARS: Var[] = [];
type VO = Partial<Var> & Pick<Var, 'id' | 'label' | 'group' | 'get' | 'set'>;
const add = (o: VO) => VARS.push({ unit: '', k: 1, min: 0, max: 1, when: () => true, ...o });
const cat = (id: string, label: string, group: string, opts: string[], names: string[], get: (d: Design) => string, set: (d: Design, v: string) => void, when: (d: Design) => boolean = () => true) => VARS.push({ id, label, group, unit: '', k: 1, min: 0, max: opts.length - 1, type: 'cat', opts, names, when, get: d => Math.max(0, opts.indexOf(get(d))), set: (d, v) => set(d, opts[clamp(Math.round(v), 0, opts.length - 1)]) });
/** Mueve la carga interna cuando cambia la ojiva. */
const setNose = (d: Design, v: number) => { const k = v - d.nose.len; d.nose.len = v; for (const m of d.masses) m.x = Math.max(.02, m.x + k); };
const MAT = ['fibra', 'carbono', 'aluminio', 'acero'], MATN = MAT.map(m => MATERIALS[m].name), SEC = ['cuadrada', 'redondeada', 'perfil', 'biselada', 'cuna'], SECN = ['Cuadrada', 'Redondeada', 'Perfil', 'Biselada', 'Doble cuña'], cm = { unit: 'cm', k: 100 }, hasNose = (d: Design) => d.nose.len > 0;
add({ id: 'nose', label: 'Largo de ojiva', group: 'Forma', ...cm, min: .1, max: 1.8, when: hasNose, get: d => d.nose.len, set: setNose });
cat('shape', 'Forma de ojiva', 'Forma', ['ogiva', 'vonkarman', 'cono', 'elipse', 'parabola'], ['Ogiva', 'Von Kármán', 'Cono', 'Elipse', 'Parábola'], d => d.nose.shape, (d, v) => { d.nose.shape = v as Design['nose']['shape']; }, hasNose);
add({ id: 'dia', label: 'Diámetro', group: 'Forma', ...cm, min: .03, max: .5, get: d => d.body.dia, set: (d, v) => { const r = d.tail.len > 0 ? d.tail.dia / d.body.dia : 1; if (d.booster && Math.abs(d.booster.body.dia - d.body.dia) < 1e-6) { d.booster.body.dia = v; d.booster.tail.dia = d.booster.tail.len > 0 ? r * v : v; } d.body.dia = v; d.tail.dia = r * v; } });
add({ id: 'len', label: 'Largo del fuselaje', group: 'Forma', ...cm, min: .2, max: 8, when: d => !d.body.auto, get: d => d.body.len, set: (d, v) => { d.body.len = v; } });
add({ id: 'wall', label: 'Espesor del tubo', group: 'Forma', unit: 'mm', k: 1000, min: .0008, max: .006, get: d => d.body.wall, set: (d, v) => { d.body.wall = v; } });
add({ id: 'taill', label: 'Largo de cola', group: 'Forma', ...cm, min: 0, max: .5, get: d => d.tail.len, set: (d, v) => { if (d.tail.len <= 0) d.tail.dia = Math.min(d.tail.dia, .85 * d.body.dia); d.tail.len = v; if (v < .005) { d.tail.len = 0; } } });
add({ id: 'taild', label: 'Diámetro final de cola', group: 'Forma', unit: '% Ø', k: 100, min: .5, max: 1, get: d => d.tail.len > 0 ? d.tail.dia / d.body.dia : 1, set: (d, v) => { d.tail.dia = v * d.body.dia; if (d.tail.len <= 0 && v < .995) d.tail.len = .8 * d.body.dia; } });
cat('nmat', 'Material de ojiva', 'Forma', MAT, MATN, d => d.nose.mat, (d, v) => { d.nose.mat = v; }, hasNose); cat('bmat', 'Material del fuselaje', 'Forma', MAT, MATN, d => d.body.mat, (d, v) => { d.body.mat = v; });
const fins = (p: string, group: string, F: (d: Design) => Fins, has: (d: Design) => boolean) => {
  const when = (d: Design) => has(d) && F(d).n > 0, o = { group, when };
  add({ ...o, id: p + 'n', label: 'Número de aletas', type: 'int', min: 3, max: 6, get: d => F(d).n, set: (d, v) => { F(d).n = Math.round(v); } });
  add({ ...o, ...cm, id: p + 'root', label: 'Cuerda en la raíz', min: .03, max: .8, get: d => F(d).root, set: (d, v) => { F(d).root = v; } });
  add({ ...o, id: p + 'taper', label: 'Estrechamiento', min: .1, max: 1, get: d => F(d).tip / F(d).root, set: (d, v) => { F(d).tip = v * F(d).root; } });
  add({ ...o, ...cm, id: p + 'span', label: 'Envergadura', min: .02, max: .5, get: d => F(d).span, set: (d, v) => { F(d).span = v; } });
  add({ ...o, ...cm, id: p + 'sweep', label: 'Flecha', min: 0, max: .8, get: d => F(d).sweep, set: (d, v) => { F(d).sweep = v; } });
  add({ ...o, unit: 'mm', k: 1000, id: p + 'thick', label: 'Espesor', min: .0015, max: .015, get: d => F(d).thick, set: (d, v) => { F(d).thick = v; } });
  add({ ...o, ...cm, id: p + 'gap', label: 'Distancia a la base', min: 0, max: .5, get: d => F(d).gap, set: (d, v) => { F(d).gap = v; } });
  cat(p + 'sec', 'Sección', group, SEC, SECN, d => F(d).section, (d, v) => { F(d).section = v as Fins['section']; }, when);
  add({ ...o, unit: '%', k: 100, id: p + 'bevel', label: 'Bisel', min: .05, max: .5, get: d => F(d).bevel, set: (d, v) => { F(d).bevel = v; } });
  add({ ...o, unit: '°', id: p + 'cant', label: 'Calado (giro)', min: 0, max: 3, get: d => F(d).cant, set: (d, v) => { F(d).cant = v; } });
  cat(p + 'fmat', 'Material de aletas', group, MAT, MATN, d => F(d).mat, (d, v) => { F(d).mat = v; }, when);
};
fins('', 'Aletas', d => d.fins, () => true);
add({ id: 'ballast', label: 'Lastre en la ojiva', group: 'Masas', unit: 'kg', min: 0, max: 5, when: hasNose, get: d => d.masses.find(m => m.name === 'Lastre')?.mass ?? 0, set: (d, v) => { const m = d.masses.find(m => m.name === 'Lastre'); if (m) m.mass = v; else if (v > .005) d.masses.push({ name: 'Lastre', mass: v, x: .05, len: .06 }); } });
add({ id: 'shift', label: 'Posición de la carga', group: 'Masas', ...cm, min: 0, max: 3, when: d => d.masses.some(m => m.name !== 'Lastre'), get: d => Math.min(...d.masses.filter(m => m.name !== 'Lastre').map(m => m.x)), set: (d, v) => { const a = d.masses.filter(m => m.name !== 'Lastre'), k = v - Math.min(...a.map(m => m.x)); for (const m of a) m.x += k; } });
const motor = (p: string, group: string, Q: (d: Design) => Prop | undefined) => {
  const liq = (d: Design) => Q(d)?.type === 'liquido', gr = (d: Design) => Q(d)?.type === 'grano', L = (d: Design) => Q(d) as LiquidProp, G = (d: Design) => Q(d) as GrainProp, noz = (d: Design): NozzleOpt => { const q = Q(d) as LiquidProp; return q.noz ??= { ...NOZ }; };
  const l = { group, when: liq }, g = { group, when: gr };
  add({ ...l, id: p + 'thrust', label: 'Empuje', unit: 'kN', k: 1e-3, min: 200, max: 60000, get: d => L(d).thrust, set: (d, v) => { L(d).thrust = v; } }); add({ ...l, id: p + 'burn', label: 'Tiempo de quemado', unit: 's', min: 1.5, max: 60, get: d => L(d).burn, set: (d, v) => { L(d).burn = v; } });
  add({ ...l, id: p + 'pc', label: 'Presión de cámara', unit: 'bar', k: 1e-5, min: 10e5, max: 60e5, get: d => L(d).pc, set: (d, v) => { L(d).pc = v; } }); add({ ...l, id: p + 'of', label: 'O/F', min: .8, max: 7, get: d => L(d).of, set: (d, v) => { L(d).of = v; } });
  add({ ...l, id: p + 'pe', label: 'Presión de salida', unit: 'bar', k: 1e-5, min: .12e5, max: 1.2e5, get: d => L(d).peDesign, set: (d, v) => { L(d).peDesign = v; } }); cat(p + 'feed', 'Presurización', group, ['regulado', 'autopresion'], ['Regulada con N2', 'Autopresión N2O'], d => L(d).feed, (d, v) => { L(d).feed = v as LiquidProp['feed']; }, d => liq(d) && L(d).prop.startsWith('N2O')); cat(p + 'tmat', 'Material de depósitos', group, ['aluminio', 'acero', 'carbono'], ['Aluminio', 'Acero', 'Carbono'], d => L(d).tankMat, (d, v) => { L(d).tankMat = v; }, liq);
  add({ ...g, ...cm, id: p + 'gD', label: 'Diámetro del grano', min: .015, max: .6, get: d => G(d).grain.D, set: (d, v) => { const q = G(d).grain, k = v / q.D; q.D = v; q.core *= k; q.depth *= k; q.width *= k; q.offset *= k; } }); add({ ...g, ...cm, id: p + 'gL', label: 'Largo de segmento', min: .02, max: 3, get: d => G(d).grain.L, set: (d, v) => { G(d).grain.L = v; } });
  add({ ...g, id: p + 'gN', label: 'Segmentos', type: 'int', min: 1, max: 10, get: d => G(d).grain.seg, set: (d, v) => { G(d).grain.seg = Math.round(v); } }); add({ ...g, id: p + 'gC', label: 'Canal / diámetro', min: .1, max: .75, get: d => G(d).grain.core / G(d).grain.D, set: (d, v) => { G(d).grain.core = v * G(d).grain.D; } });
  add({ ...g, id: p + 'gK', label: 'Garganta / canal (J)', min: .1, max: .8, when: d => gr(d) && G(d).grain.kind !== 'frontal', get: d => (G(d).dt / G(d).grain.core) ** 2, set: (d, v) => { G(d).dt = Math.sqrt(v) * G(d).grain.core; } }); add({ ...g, id: p + 'dt', label: 'Diámetro de garganta', unit: 'mm', k: 1000, min: .003, max: .3, when: d => gr(d) && G(d).grain.kind === 'frontal', get: d => G(d).dt, set: (d, v) => { G(d).dt = v; } });
  add({ ...g, id: p + 'eps', label: 'Relación de áreas', min: 2, max: 40, get: d => G(d).eps, set: (d, v) => { G(d).eps = v; } }); cat(p + 'gkind', 'Tipo de grano', group, Object.keys(GRAINS), Object.values(GRAINS).map(q => q.name), d => G(d).grain.kind, (d, v) => { G(d).grain.kind = v as GrainProp['grain']['kind']; }, gr); cat(p + 'gprop', 'Propelente', group, Object.keys(PROPELLANTS), Object.keys(PROPELLANTS), d => G(d).prop, (d, v) => { G(d).prop = v; }, d => gr(d) && !G(d).custom);
  add({ ...g, id: p + 'gdep', label: 'Profundidad de punta o ranura', ...cm, min: .002, max: .3, when: d => gr(d) && ['estrella', 'finocyl'].includes(G(d).grain.kind), get: d => G(d).grain.depth, set: (d, v) => { G(d).grain.depth = v; } });
  const nz = { group, when: (d: Design) => liq(d) || gr(d) }; cat(p + 'nk', 'Tipo de tobera', group, ['cono', 'campana'], ['Cono', 'Campana'], d => noz(d).kind, (d, v) => { noz(d).kind = v as NozzleOpt['kind']; }, nz.when); add({ ...nz, id: p + 'nf', label: 'Longitud de campana', unit: '%', k: 100, min: .6, max: .9, get: d => noz(d).frac, set: (d, v) => { noz(d).frac = v; } });
  VARS.push({ id: p + 'motor', label: 'Motor comercial', group, unit: '', k: 1, min: 0, max: 1, type: 'int', when: d => Q(d)?.type === 'solido', get: () => 0, set: () => {} });
};
motor('', 'Motor', d => d.prop);
const B = (d: Design) => !!d.booster;
add({ id: 'b.dia', label: 'Diámetro', group: '1.ª etapa', ...cm, min: .03, max: .6, when: B, get: d => d.booster!.body.dia, set: (d, v) => { const b = d.booster!; b.body.dia = Math.max(v, d.body.dia * .9); b.tail.dia = b.body.dia; } });
add({ id: 'b.len', label: 'Largo del fuselaje', group: '1.ª etapa', ...cm, min: .2, max: 8, when: d => B(d) && !d.booster!.body.auto, get: d => d.booster!.body.len, set: (d, v) => { d.booster!.body.len = v; } });
add({ id: 'b.inter', label: 'Largo de interetapa', group: '1.ª etapa', ...cm, min: .05, max: 1, when: B, get: d => d.booster!.inter, set: (d, v) => { d.booster!.inter = v; } });
add({ id: 'b.sep', label: 'Retardo de separación', group: '1.ª etapa', unit: 's', min: .1, max: 10, when: B, get: d => d.booster!.sepDelay, set: (d, v) => { d.booster!.sepDelay = v; } }); add({ id: 'b.ign', label: 'Retardo de encendido', group: '1.ª etapa', unit: 's', min: .1, max: 20, when: B, get: d => d.booster!.ignDelay, set: (d, v) => { d.booster!.ignDelay = v; } });
fins('b.', 'Aletas, 1.ª etapa', d => d.booster!.fins, B); motor('b.', 'Motor, 1.ª etapa', d => d.booster?.prop);
add({ id: 'angle', label: 'Inclinación del raíl', group: 'Lanzamiento', unit: '°', min: 0, max: 15, get: d => d.launch.angle, set: (d, v) => { d.launch.angle = v; } }); add({ id: 'rail', label: 'Largo del raíl', group: 'Lanzamiento', unit: 'm', min: 1, max: 20, get: d => d.launch.rail, set: (d, v) => { d.launch.rail = v; } });
add({ id: 'main', label: 'CdS del principal', group: 'Recuperación', unit: 'm²', min: .1, max: 60, get: d => d.rec.mainCdS, set: (d, v) => { d.rec.mainCdS = v; } }); add({ id: 'drogue', label: 'CdS del de frenado', group: 'Recuperación', unit: 'm²', min: .02, max: 8, get: d => d.rec.drogueCdS, set: (d, v) => { d.rec.drogueCdS = v; } }); add({ id: 'malt', label: 'Altura de apertura', group: 'Recuperación', unit: 'm', min: 100, max: 1500, get: d => d.rec.mainAlt, set: (d, v) => { d.rec.mainAlt = v; } });
export const variable = (id: string) => { const v = VARS.find(x => x.id === id); if (!v) throw new Error('Variable desconocida: ' + id); return v; };

export interface Goal { m: string; dir: 'max' | 'min' | 'val'; target?: number; w: number }
export interface Con { m: string; min?: number; max?: number; on: boolean }
export interface Bound { id: string; min: number; max: number }
/** Dispersiones (1σ). Las de Cd y CP son el error medido del modelo contra túnel de viento, no una tolerancia de fabricación. */
export interface Disp { thrust: number; mass: number; cdSub: number; cdTr: number; cdSup: number; cp: number; wind: number; windDir: number; angle: number; cds: number; rho: number; /** Error local de una previsión o un sondeo, por componente [m/s]. */ wloc?: number }
export const DISP: Disp = { thrust: .03, mass: .015, cdSub: .08, cdTr: .12, cdSup: .1, cp: .02, wind: 1.5, windDir: 30, angle: .5, cds: .15, rho: .01, wloc: 1.5 };
export interface MC { n: number; /** Probabilidad exigida a cada restricción. */ conf: number; disp?: Disp; seed?: number }
export const CONS: Con[] = [
  { m: 'minMargin', min: 1.5, on: true }, { m: 'maxMargin', max: 7, on: true }, { m: 'dampMin', min: .04, on: true }, { m: 'rollSep', min: .3, on: true }, { m: 'flutter', min: 1.4, on: true }, { m: 'heat', min: 0, on: true }, { m: 'sBody', min: 1.5, on: true }, { m: 'sFin', min: 1.5, on: true }, { m: 'vrail', min: 25, on: true }, { m: 'tw0', min: 5, on: true }, { m: 'amax', max: 40, on: true }, { m: 'slender', max: 28, on: true }, { m: 'pmax', max: 80e5, on: true }, { m: 'J', max: .6, on: true }, { m: 'pe0', min: .4, on: true }, { m: 'tilt', max: 25, on: false }, { m: 'range', max: 3000, on: false }, { m: 'cd11', max: .7, on: false }];
export interface Viol { id: string; label: string; g: number; phys: boolean }
/** Incumplimientos físicos: no dependen de gustos y siempre están activos. g > 0 = no se puede construir o no vuela. */
export function physical(V: Vehicle): Viol[] {
  const d = V.d, o: Viol[] = [], p = (id: string, label: string, g: number) => o.push({ id, label, g, phys: true }), fin = (f: Fins, L: number, s: string) => { if (!(f.n > 0)) return; p('aletaCuerpo' + s, 'Las aletas caben en el tubo', (f.root + f.gap - L) / L); p('aletaPunta' + s, 'Punta de aleta sin voladizo excesivo', (f.sweep + f.tip - 1.35 * f.root) / f.root); };
  p('motor', 'Hay motor', d.prop.type === 'ninguno' ? 1 : 0); p('cabe', 'Carga y motor caben en el tubo', (.02 - V.fit) / .5); if (d.booster) { p('cabeB', 'El motor cabe en la 1.ª etapa', (.02 - V.fitB) / .5); p('interetapa', 'Interetapa sin escalón brusco', (Math.abs(d.booster.body.dia - d.body.dia) / 2 / d.booster.inter - .35)); }
  if (V.motors.some(m => m.q.type === 'solido' || m.q.type === 'grano')) p('motorDia', 'El motor entra en el diámetro del tubo', (.001 - V.motorGap) / d.body.dia); fin(d.fins, d.body.len, ''); if (d.booster) fin(d.booster.fins, d.booster.body.len, 'B');
  const cl = V.clearance(); if (cl < 1) p('ojiva', 'La carga cabe en la ojiva', -cl / d.body.dia); if (V.motors.some(m => m.liq)) p('inyector', 'Caída de presión en el inyector ≥ 15 %', .15 - V.injectorDrop());
  V.motors.forEach((m, i) => { if (m.liq || m.gr) { const e = V.motors.length > 1 && i === 0 ? (d.booster!.tail.len > 0 ? d.booster!.tail.dia : d.booster!.body.dia) : d.tail.len > 0 ? d.tail.dia : d.body.dia; p('tobera' + i, 'La tobera cabe en la base', (Math.sqrt(4 * m.Ae / Math.PI) + .004 - e) / e); } if (m.gr) { const G = (m.q as GrainProp).grain, reach = G.kind === 'estrella' || G.kind === 'finocyl' ? G.core / 2 + G.depth : G.kind === 'excentrico' ? G.offset + G.core / 2 : G.core / 2; p('grano' + i, 'Geometría del grano válida', (reach - .47 * G.D) / G.D); p('apaga' + i, 'Presión de cámara suficiente', (8e5 - m.gr.pmax) / 8e5); } });
  if (d.tail.len > 0) p('cola', 'Cola sin estrechamiento brusco', ((d.body.dia - d.tail.dia) / 2 / d.tail.len - .3)); return o;
}
/** Restricciones del usuario, normalizadas por su propio límite. */
export function limitsOf(V: Vehicle, f: Float64Array, cons: Con[], q?: (id: string, side: 'min' | 'max') => number): Viol[] {
  const o: Viol[] = []; for (const c of cons) { if (!c.on) continue; const m = metric(c.m); if ((c.m === 'J' || c.m === 'pmax' || c.m === 'pe0') && !V.motors.some(x => x.gr || x.liq)) continue; if (c.min !== undefined) { const x = q ? q(c.m, 'min') : m.get(V, f); o.push({ id: c.m, label: m.label, g: (c.min - x) / Math.max(m.s, Math.abs(c.min)), phys: false }); } if (c.max !== undefined) { const x = q ? q(c.m, 'max') : m.get(V, f); o.push({ id: c.m, label: m.label, g: (x - c.max) / Math.max(m.s, Math.abs(c.max)), phys: false }); } } return o;
}
/** Normales cuasialeatorias (Halton rotado): 24 puntos cubren las dispersiones mejor que 100 al azar. */
const probit = (p: number) => { const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924], b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857], c = [-.00778489400243029, -.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878], d = [.00778469570904146, .32246712907004, 2.445134137143, 3.75440866190742]; if (p < .02425 || p > .97575) { const s = p < .5 ? 1 : -1, q = Math.sqrt(-2 * Math.log(p < .5 ? p : 1 - p)); return s * (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); } const q = p - .5, r = q * q; return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1); };
const PR = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31];
export function draws(n: number, D: Disp = DISP, seed = 7, prof?: WindProf): Pert[] {
  const R = rng(seed), sh = PR.map(() => R.u()), H = (i: number, b: number) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; }, z = (i: number, k: number) => probit(clamp((H(i + 1, PR[k]) + sh[k]) % 1, 1e-4, 1 - 1e-4));
  return Array.from({ length: n }, (_, i) => ({ thrust: 1 + D.thrust * z(i, 0), mass: 1 + D.mass * z(i, 1), cdSub: Math.max(.4, 1 + D.cdSub * z(i, 2)), cdTr: Math.max(.4, 1 + D.cdTr * z(i, 3)), cdSup: Math.max(.4, 1 + D.cdSup * z(i, 4)), cp: D.cp * z(i, 5), ...(prof ? { wind: 0, windDir: 0, mem: i, uL: (D.wloc ?? 1) * z(i, 6), vL: (D.wloc ?? 1) * z(i, 7) } : { wind: D.wind * z(i, 6), windDir: D.windDir * z(i, 7) }), angle: D.angle * z(i, 8), heading: 0, cds: Math.max(.3, 1 + D.cds * z(i, 9)), rho: 1 + D.rho * z(i, 10) }));
}
export const quantile = (a: ArrayLike<number>, p: number) => { const s = Float64Array.from(a).sort(), u = p * (s.length - 1), i = Math.floor(u); return s[i] + ((s[i + 1] ?? s[i]) - s[i]) * (u - i); };
export interface Spec { goals: Goal[]; cons: Con[]; mc?: MC }
export interface Eval { obj: number; viol: number; g: Viol[]; V: Vehicle; f: Float64Array; vals: Record<string, number> }
export function evaluate(d: Design, spec: Spec, ref: Record<string, number> = {}, dt = .15): Eval {
  const V = new Vehicle(d, dt), g = physical(V); let viol = 0; for (const x of g) if (!(x.g <= 0)) viol += Number.isFinite(x.g) ? 1 + x.g : 10;
  const zero = new Float64Array(OUT.length); let big = 0; for (const x of g) big = Math.max(big, x.g); if (dt > .1 && (big > .6 || !(viol < 99))) return { obj: 1e6, viol: 10 + viol, g, V, f: zero, vals: {} }; // lo que está lejos de poder construirse ni se vuela; lo que casi cabe sí, para no perder la pista
  const K = new Kernel(V), f = Float64Array.from(K.fly()); let q: ((id: string, side: 'min' | 'max') => number) | undefined, runs: Float64Array[] = []; const col = new Map<string, Float64Array>(), series = (id: string) => { let c = col.get(id); if (!c) { const m = metric(id); c = m.flight ? Float64Array.from(runs, r => m.get(V, r)) : Float64Array.of(m.get(V, f)); col.set(id, c); } return c; };
  if (spec.mc && f[0] > 0) { const mc = spec.mc; runs = draws(mc.n, mc.disp, mc.seed, d.launch.prof).map(p => Float64Array.from(K.fly(p))); q = (id, side) => quantile(series(id), side === 'min' ? 1 - mc.conf : mc.conf); }
  g.push({ id: 'despega', label: 'Despega y sale del raíl', g: f[0] > 1 && f[IX.vrail] > 0 ? 0 : 1, phys: true }, ...limitsOf(V, f, spec.cons, q)); viol = 0; for (const x of g) if (!(x.g <= 1e-9)) viol += Number.isFinite(x.g) ? x.g : 10;
  let obj = 0; const vals: Record<string, number> = {};
  for (const G of spec.goals) { const m = metric(G.m), x = m.get(V, f); vals[G.m] = x; const r = Math.max(m.s, Math.abs(ref[G.m] ?? 1));
    if (G.dir === 'max') obj -= G.w * (q ? quantile(series(G.m), .1) : x) / r; else if (G.dir === 'min') obj += G.w * (q ? quantile(series(G.m), .9) : x) / r; else { const T = G.target ?? 0, s = .02 * Math.max(m.s, Math.abs(T)); if (q) { const a = series(G.m); let e = 0; for (const z of a) e += ((z - T) / s) ** 2; obj += G.w * Math.sqrt(e / a.length); } else obj += G.w * Math.abs(x - T) / s; } }
  if (spec.goals.every(G => G.dir === 'val')) obj += .02 * V.m0; // desempate: a igual acierto, el más ligero
  if (!Number.isFinite(obj)) { obj = 1e9; viol += 10; } return { obj, viol, g, V, f, vals };
}
export interface Problem { d0: Design; bounds: Bound[]; spec: Spec; motors?: SolidProp[]; motorsB?: SolidProp[]; ref?: Record<string, number> }
/** Escala logarítmica cuando el intervalo abarca más de un factor 2: duplicar cuesta lo mismo en todo el rango. */
const toV = (b: Bound, x: number) => b.min > 0 && b.max > 2 * b.min ? b.min * (b.max / b.min) ** x : b.min + x * (b.max - b.min), toX = (b: Bound, v: number) => b.min > 0 && b.max > 2 * b.min ? Math.log(Math.max(1e-12, v) / b.min) / Math.log(b.max / b.min) : (v - b.min) / (b.max - b.min);
/** Longitudes que crecen con el diámetro: así engordar el cohete no rompe de golpe estabilidad y encaje. */
const PROP0 = new Set(['nose', 'root', 'span', 'sweep', 'thick', 'gD', 'gL', 'dt']), PROPB = new Set(['b.root', 'b.span', 'b.sweep', 'b.thick', 'b.gD', 'b.gL', 'b.dt']);
const couple = (P: Problem, x: number[]) => { const f = (id: string, d0: number) => { const i = P.bounds.findIndex(b => b.id === id); return i < 0 || !d0 ? 1 : toV(P.bounds[i], x[i]) / d0; }; const a = f('dia', P.d0.body.dia), b = P.d0.booster ? f('b.dia', P.d0.booster.body.dia) : 1; return (id: string) => PROP0.has(id) ? a : PROPB.has(id) ? b : 1; };
export const decode = (P: Problem, x: number[]): Design => { const d = structuredClone(P.d0), k = couple(P, x), ord = P.bounds.map((_, i) => i).sort((i, j) => +(P.bounds[j].id === 'dia' || P.bounds[j].id === 'b.dia') - +(P.bounds[i].id === 'dia' || P.bounds[i].id === 'b.dia')); for (const i of ord) { const b = P.bounds[i], v = variable(b.id); if (b.id === 'motor' || b.id === 'b.motor') { const L = b.id === 'motor' ? P.motors : P.motorsB; if (L?.length) { const m = L[clamp(Math.floor(x[i] * L.length), 0, L.length - 1)]; if (b.id === 'motor') d.prop = m; else d.booster!.prop = m; } } else v.set(d, v.type ? b.min + Math.min(b.max - b.min, Math.floor(x[i] * (b.max - b.min + 1))) : clamp(toV(b, x[i]) * k(b.id), b.min, b.max)); } return fitLength(d); };
export const encode = (P: Problem, d: Design = P.d0): number[] => { const r = (id: string, a?: number, b?: number) => P.bounds.some(q => q.id === id) && a && b ? a / b : 1, a = r('dia', d.body.dia, P.d0.body.dia), c = r('b.dia', d.booster?.body.dia, P.d0.booster?.body.dia); return P.bounds.map(b => { const v = variable(b.id); if (b.id === 'motor' || b.id === 'b.motor') { const L = (b.id === 'motor' ? P.motors : P.motorsB) ?? [], id = (b.id === 'motor' ? d.prop : d.booster!.prop) as SolidProp, i = L.findIndex(m => m.id === id.id); return (Math.max(0, i) + .5) / Math.max(1, L.length); } return clamp(v.type ? (v.get(d) - b.min + .5) / (b.max - b.min + 1) : toX(b, v.get(d) / (PROP0.has(b.id) ? a : PROPB.has(b.id) ? c : 1)), 0, 1); }); };
/** Referencias para normalizar los criterios: los valores del diseño de partida. */
export function refs(P: Problem): Record<string, number> { const V = new Vehicle(fitLength(structuredClone(P.d0))), f = Float64Array.from(new Kernel(V).fly()); return Object.fromEntries(P.spec.goals.map(g => { const x = metric(g.m).get(V, f); return [g.m, Number.isFinite(x) && x ? x : metric(g.m).s]; })); }
export type Score = { obj: number; viol: number };
export const makeEval = (P: Problem) => { const ref = P.ref ?? refs(P); return (x: number[]): Score => { try { const e = evaluate(decode(P, x), P.spec, ref); return { obj: e.obj, viol: e.viol }; } catch { return { obj: 1e9, viol: 1e3 }; } }; };
/** Saltos discretos por coordenada: 1/nº de opciones, o 0 si es continua. */
export const steps = (P: Problem) => P.bounds.map(b => b.id === 'motor' || b.id === 'b.motor' ? 1 / Math.max(1, ((b.id === 'motor' ? P.motors : P.motorsB) ?? []).length) : variable(b.id).type ? 1 / (b.max - b.min + 1) : 0);
export const better = (a: Score, b: Score) => a.viol <= 1e-6 && b.viol <= 1e-6 ? a.obj < b.obj : a.viol <= 1e-6 ? true : b.viol <= 1e-6 ? false : a.viol < b.viol;
export interface OptResult { x: number[]; obj: number; viol: number; evals: number; gens: number; hist: [number, number][] }
type F = (x: number[]) => Score;
/** Autovectores de una matriz simétrica (Jacobi cíclico). */
function eig(A: number[][]): { d: number[]; B: number[][] } {
  const n = A.length, a = A.map(r => r.slice()), V = a.map((_, i) => a.map((_, j) => +(i === j)));
  for (let s = 0; s < 30; s++) { let off = 0, tr = 0; for (let i = 0; i < n; i++) { tr += a[i][i] ** 2; for (let j = 0; j < i; j++) off += a[i][j] ** 2; } if (off < 1e-14 * tr) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) { if (Math.abs(a[p][q]) < 1e-300) continue; const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - s * y; a[k][q] = s * x + c * y; } for (let k = 0; k < n; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y; } for (let k = 0; k < n; k++) { const x = V[k][p], y = V[k][q]; V[k][p] = c * x - s * y; V[k][q] = s * x + c * y; } } }
  return { d: a.map((r, i) => Math.sqrt(Math.max(1e-16, r[i]))), B: V };
}
export interface CmaOpts { budget: number; seed: number; sigma?: number; restarts?: boolean; lambda?: number; steps?: number[] }
/** CMA-ES en [0,1]^n (Hansen 2016) con reflexión en los bordes. Entrega cada generación completa y espera las notas: se puede repartir entre hilos. */
export function* cma(x0: number[], o: CmaOpts): Generator<{ xs: number[][]; best: OptResult }, OptResult, Score[]> {
  const n = x0.length, R = rng(o.seed), best: OptResult = { x: x0.slice(), obj: Infinity, viol: Infinity, evals: 0, gens: 0, hist: [] }, refl = (v: number) => { const u = Math.abs(v) % 2; return u > 1 ? 2 - u : u; }, st = o.steps ?? x0.map(() => 0);
  const take = (xs: number[][], r: Score[]) => { for (let i = 0; i < xs.length; i++) { best.evals++; if (better(r[i], best)) { best.x = xs[i].slice(); best.obj = r[i].obj; best.viol = r[i].viol; best.hist.push([best.evals, r[i].viol <= 1e-6 ? r[i].obj : NaN]); } } best.gens++; };
  take([x0], yield { xs: [x0], best }); let lam = Math.max(o.lambda ?? 0, 4 + Math.floor(3 * Math.log(n))), start = x0.slice(), sig0 = o.sigma ?? .2, round = 0;
  while (best.evals < o.budget) {
    const mu = lam >> 1, w0 = Array.from({ length: mu }, (_, i) => Math.log((lam + 1) / 2) - Math.log(i + 1)), sw = w0.reduce((a, b) => a + b), w = w0.map(v => v / sw), me = 1 / w.reduce((a, b) => a + b * b, 0), cc = (4 + me / n) / (n + 4 + 2 * me / n), cs = (me + 2) / (n + me + 5), c1 = 2 / ((n + 1.3) ** 2 + me), cm = Math.min(1 - c1, 2 * (me - 2 + 1 / me) / ((n + 2) ** 2 + me)), ds = 1 + 2 * Math.max(0, Math.sqrt((me - 1) / (n + 1)) - 1) + cs, chi = Math.sqrt(n) * (1 - 1 / (4 * n) + 1 / (21 * n * n));
    let m = start.slice(), sig = sig0, pc = Array(n).fill(0), ps = Array(n).fill(0), C: number[][] = m.map((_, i) => m.map((_, j) => +(i === j))), E = eig(C), g = 0, flat = 0, last = Infinity;
    while (best.evals < o.budget) {
      const xs: number[][] = []; for (let k = 0; k < lam; k++) { const z = m.map(() => R.n()), x = m.map((v, i) => { let s = 0; for (let j = 0; j < n; j++) s += E.B[i][j] * E.d[j] * z[j]; let u = refl(v + sig * s); if (st[i] && R.u() < .15 && Math.abs(u - v) < st[i] / 2) u = R.u(); return u; }); xs.push(x); } // las variables discretas conservan una probabilidad mínima de cambiar
      const r = yield { xs, best }; take(xs, r); const P = xs.map((x, k) => ({ y: x.map((v, i) => (v - m[i]) / sig), r: r[k] })).sort((a, b) => better(a.r, b.r) ? -1 : better(b.r, a.r) ? 1 : 0);
      const yw = m.map((_, i) => { let s = 0; for (let k = 0; k < mu; k++) s += w[k] * P[k].y[i]; return s; }); m = m.map((v, i) => clamp(v + sig * yw[i], 0, 1));
      const Bt = yw.map((_, j) => { let s = 0; for (let i = 0; i < n; i++) s += E.B[i][j] * yw[i]; return s / E.d[j]; }), Ci = yw.map((_, i) => { let s = 0; for (let j = 0; j < n; j++) s += E.B[i][j] * Bt[j]; return s; }), a = Math.sqrt(cs * (2 - cs) * me); ps = ps.map((v, i) => (1 - cs) * v + a * Ci[i]); const pn = Math.hypot(...ps); g++;
      const hs = +(pn / Math.sqrt(1 - (1 - cs) ** (2 * g)) / chi < 1.4 + 2 / (n + 1)), b = Math.sqrt(cc * (2 - cc) * me); pc = pc.map((v, i) => (1 - cc) * v + hs * b * yw[i]);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { let s = 0; for (let k = 0; k < mu; k++) s += w[k] * P[k].y[i] * P[k].y[j]; C[i][j] = (1 - c1 - cm) * C[i][j] + c1 * (pc[i] * pc[j] + (1 - hs) * cc * (2 - cc) * C[i][j]) + cm * s; }
      sig = Math.min(.6, sig * Math.exp(Math.min(1, cs / ds * (pn / chi - 1)))); E = eig(C); const inf = P[0].r.viol > 1e-6, now = inf ? P[0].r.viol : P[0].r.obj; flat = Math.abs(now - last) < 1e-5 * (inf ? .1 : 1 + Math.abs(now)) ? flat + 1 : 0; last = now; if (sig * Math.max(...E.d) < 8e-4 || flat > 12) break;
    }
    if (o.restarts === false) break; round++; // alterna: refinar cerca del mejor / explorar con población mayor
    if (round % 2 && best.viol <= 1e-6) { start = best.x.slice(); sig0 = .06; } else { start = x0.map(() => R.u()); sig0 = .3; lam = Math.min(40, Math.round(lam * 1.5)); }
  }
  return best;
}
export function cmaes(f: F, x0: number[], o: CmaOpts & { onGen?: (b: OptResult) => void | boolean }): OptResult { const G = cma(x0, o); let s = G.next(); while (!s.done) { const r = s.value.xs.map(f), b = s.value.best; if (b.gens && o.onGen?.(b) === false) return b; s = G.next(r); } return s.value; }
/** Búsqueda multidireccional de Torczon como en OpenRocket: un solo arranque, reflejar o encoger, incumplir = valor enorme. Solo para comparar. */
export function mds(f: F, x0: number[], o: { budget?: number; tol?: number } = {}): OptResult {
  const best: OptResult = { x: x0.slice(), obj: Infinity, viol: Infinity, evals: 0, gens: 0, hist: [] }, cache = new Map<string, number>();
  const val = (x: number[]) => { if (x.some(v => !(v >= 0 && v <= 1))) return 1e300; const k = x.map(v => v.toFixed(8)).join(); const c = cache.get(k); if (c !== undefined) return c; const r = f(x); best.evals++; const v = r.viol > 1e-6 ? (1 + r.viol) * 1e200 : r.obj; cache.set(k, v); if (better(r, best)) { best.x = x.slice(); best.obj = r.obj; best.viol = r.viol; best.hist.push([best.evals, r.viol <= 1e-6 ? r.obj : NaN]); } return v; };
  let step = .5, S = [x0.slice(), ...x0.map((_, i) => x0.map((v, j) => v + (i === j ? step : 0)))];
  while (step >= (o.tol ?? .005) && best.evals < (o.budget ?? Infinity)) { S.sort((a, b) => val(a) - val(b)); const p = S[0], r = S.slice(1).map(x => x.map((v, i) => 2 * p[i] - v)); if (r.some(x => val(x) < val(p))) S = [p, ...r]; else { S = S.map((x, i) => i ? x.map((v, j) => (v + p[j]) / 2) : x); step /= 2; } }
  return best;
}
/** Límites alrededor del diseño actual, recortados por los globales. */
export const autoBounds = (d: Design, ids: string[], span = .6): Bound[] => ids.map(id => { const v = variable(id); if (v.type) return { id, min: v.min, max: v.max }; const x = v.get(d), W = Math.max(Math.abs(x) * span, id === 'ballast' ? 1 : id === 'cant' || id === 'b.cant' ? 1 : id === 'taill' ? 1.5 * d.body.dia : id === 'gap' || id === 'b.gap' ? .5 * d.body.dia : (v.max - v.min) * .02); return { id, min: Math.max(v.min, x - W), max: Math.min(v.max, x + W) }; });
/** Las variables que más mueven el resultado en cada tipo de cohete. */
export function defaultVars(d: Design): string[] { const Q = (p: string, q?: Prop) => q?.type === 'liquido' ? ['thrust', 'burn', 'pc', 'of', 'pe'].map(x => p + x) : q?.type === 'grano' ? ['gD', 'gL', 'gC', q.grain.kind === 'frontal' ? 'dt' : 'gK', 'eps'].map(x => p + x) : [], F = (p: string) => ['root', 'taper', 'span', 'sweep', 'thick'].map(x => p + x); return [...(d.nose.len > 0 ? ['nose'] : []), ...(d.prop.type === 'liquido' || d.prop.type === 'grano' ? ['dia'] : []), ...(d.fins.n > 0 ? F('') : []), ...Q('', d.prop), ...(d.booster ? [...(d.booster.fins.n > 0 ? F('b.') : []), ...Q('b.', d.booster.prop)] : [])].filter(id => variable(id).when(d)); }
export interface OptOut { design: Design; ev: Eval; res: OptResult }
export function finish(P: Problem, res: OptResult): OptOut { const design = fitLength(decode(P, res.x), .05); return { design, ev: evaluate(design, P.spec, P.ref ?? refs(P), .05), res }; }
export function optimize(P: Problem, o: { budget: number; seed?: number; sigma?: number; restarts?: boolean; lambda?: number; onGen?: (b: OptResult) => void | boolean }): OptOut { P = { ...P, ref: P.ref ?? refs(P) }; return finish(P, cmaes(makeEval(P), encode(P), { seed: 1, steps: steps(P), ...o })); }
/** Monte Carlo del diseño: n vuelos, con todas las salidas. */
export function monteCarlo(d: Design, n: number, D: Disp = DISP, seed = 99): { V: Vehicle; K: Kernel; runs: Float64Array[]; P: Pert[] } { const V = new Vehicle(d), K = new Kernel(V), P = draws(n, D, seed, d.launch.prof); return { V, K, P, runs: P.map(p => Float64Array.from(K.fly(p))) }; }
/** Cuánto mueve cada variable a cada magnitud: cambio [%] por +1 % de la variable (o diferencia por opción en las discretas). */
export function sensitivity(d: Design, ids: string[], ms: string[]): { id: string; label: string; group: string; v: number[] }[] {
  const val = (e: Design) => { const V = new Vehicle(fitLength(e), .1), f = new Kernel(V).fly(); return ms.map(m => metric(m).get(V, f)); }, x0 = val(structuredClone(d));
  return ids.map(id => { const v = variable(id), x = v.get(d), h = Math.max(Math.abs(x) * .02, (v.max - v.min) * .002), at = (y: number) => { const e = structuredClone(d); v.set(e, y); return val(e); }; if (v.type) return { id, label: v.label, group: v.group, v: ms.map(() => NaN) }; const a = at(x + h), b = at(x - h); return { id, label: v.label, group: v.group, v: ms.map((m, i) => (a[i] - b[i]) / (2 * h) * .01 * Math.max(Math.abs(x), h * 5) / Math.max(metric(m).s, Math.abs(x0[i])) * 100) }; });
}
/** Motores comerciales que caben y rondan el impulso pedido, ordenados por impulso (así la búsqueda ve una variable suave). */
export function shortlist(rows: SolidProp[], Din: number, I: number, lo = .6, hi = 1.7): SolidProp[] { const imp = (m: SolidProp) => { let s = 0; for (let i = 1; i < m.t.length; i++) s += (m.F[i] + m.F[i - 1]) / 2 * (m.t[i] - m.t[i - 1]); return s; }; return rows.filter(m => m.dia < Din - .002).map(m => ({ m, I: imp(m) })).filter(q => q.I > lo * I && q.I < hi * I).sort((a, b) => a.I - b.I).map(q => q.m); }
/** Una palanca: mover esta variable hasta `to` cambia la magnitud de x0 a x1. */
export interface Lever { id: string; label: string; from: string; to: string; toV: number; x0: number; x1: number; /** Incumplimiento que deja en el resto. */ side: number; label2: string }
export interface Guide { m: string; phys: boolean; label: string; levers: Lever[] }
const show = (v: Var, x: number) => v.type === 'cat' ? v.names![Math.round(x)] : (x * v.k).toFixed(v.type ? 0 : 2).replace('.', ',') + (v.unit ? ' ' + v.unit : '');
/** Qué tocar: para cada límite que falla prueba todas las variables, una a una, volando cada cambio, y ordena las que más ayudan sin estropear el resto. */
export function guide(d0: Design, spec: Spec, max = 3, only?: string[]): Guide[] {
  const d = fitLength(structuredClone(d0)), E = (e: Design) => evaluate(fitLength(e), { ...spec, mc: undefined }, {}, .1), b = E(d), bad = b.g.filter(x => x.g > 5e-3); if (!bad.length) return []; const tot = (g: Viol[]) => g.reduce((a, x) => a + (x.g > 0 ? Math.min(3, x.g) : 0), 0);
  const tries: { v: Var; to: number; e: Eval }[] = []; for (const v of VARS) { if (!v.when(d) || v.id.endsWith('motor') || (only && !only.includes(v.id))) continue; const x = v.get(d), T = v.type === 'cat' ? v.opts!.map((_, i) => i).filter(i => i !== x) : v.type === 'int' ? [x - 1, x + 1] : [.7, .85, 1.18, 1.4].map(k => x > 1e-6 ? x * k : (v.max - v.min) * .1 * k); for (const t of T) { if (t < v.min || t > v.max) continue; const e = structuredClone(d); try { v.set(e, t); tries.push({ v, to: t, e: E(e) }); } catch { /* cambio imposible */ } } }
  return bad.slice(0, 5).map(q => { const key = (g: Viol[]) => g.find(x => x.id === q.id && x.phys === q.phys && (x.g > 0) === true)?.g ?? 0, m = q.phys ? null : metric(q.id), S0 = tot(b.g) - q.g, seen = new Map<string, { s: number; l: Lever }>(); for (const t of tries) { const g = key(t.e.g), gain = q.g - g, side = tot(t.e.g) - Math.max(0, g), s = Math.min(gain, q.g) / q.g - 1.2 * Math.max(0, side - S0) / Math.max(.05, q.g); if (!(gain > .04 * q.g) || s <= .03) continue; const o = seen.get(t.v.id), l: Lever = { id: t.v.id, label: t.v.label, label2: t.v.group, from: show(t.v, t.v.get(d)), to: show(t.v, t.to), toV: t.to, x0: m ? m.get(b.V, b.f) : q.g, x1: m ? m.get(t.e.V, t.e.f) : g, side: Math.max(0, side - S0) }; if (!o || s > o.s + .02) seen.set(t.v.id, { s, l }); }
    return { m: q.id, phys: q.phys, label: q.label, levers: [...seen.values()].sort((a, c) => c.s - a.s).slice(0, max).map(x => x.l) }; });
}
/** Variables activas que el mejor diseño deja pegadas a un extremo que se puede ampliar. */
export interface Edge { id: string; label: string; side: 'min' | 'max'; at: number; to: number }
export function atEdge(P: Problem, x: number[]): Edge[] { return P.bounds.flatMap((b, i): Edge[] => { const v = variable(b.id); if (v.type) return []; const lo = x[i] < .025, hi = x[i] > .975, w = b.max - b.min; if (lo && b.min > v.min + 1e-9) return [{ id: b.id, label: v.label + (b.id.startsWith('b.') ? ' (1.ª etapa)' : ''), side: 'min' as const, at: b.min, to: Math.max(v.min, b.min > 0 ? b.min * .6 : b.min - .5 * w) }]; if (hi && b.max < v.max - 1e-9) return [{ id: b.id, label: v.label + (b.id.startsWith('b.') ? ' (1.ª etapa)' : ''), side: 'max' as const, at: b.max, to: Math.min(v.max, b.max + Math.max(.4 * b.max, .5 * w)) }]; return []; }); }
/** Límites que fallan, de mayor a menor, con el lado que falla. */
export const failing = (ev: Eval, cons: Con[]) => { const o: { c: Con; side: 'min' | 'max'; g: number }[] = []; for (const c of cons) { if (!c.on) continue; for (const side of ['min', 'max'] as const) { if (c[side] === undefined) continue; const g = limitsOf(ev.V, ev.f, [{ m: c.m, [side]: c[side], on: true }])[0]?.g ?? 0; const real = ev.g.filter(x => !x.phys && x.id === c.m).reduce((a, x) => Math.max(a, x.g), -9); if (real > 5e-3 && (g > 0 || c.min === undefined || c.max === undefined)) o.push({ c, side, g: Math.max(g, real) }); } } return o.sort((a, b) => b.g - a.g); };
/** El mismo problema sin un límite: ahora se busca llevar esa magnitud lo más cerca posible de lo pedido cumpliendo todo lo demás. */
export function without(P: Problem, f: { c: Con; side: 'min' | 'max' }, from: Design): Problem { const cons = P.spec.cons.map(c => c.m === f.c.m && c[f.side] === f.c[f.side] ? { ...c, [f.side]: undefined } : c); return { ...P, d0: from, ref: undefined, spec: { ...P.spec, cons, goals: [{ m: f.c.m, dir: f.side === 'min' ? 'max' : 'min', w: 1 }] } }; }
/** ¿Cumple el diseño todo menos ese límite? */
export const restOk = (d: Design, P: Problem, f: { c: Con; side: 'min' | 'max' }) => evaluate(fitLength(structuredClone(d), .05), without(P, f, d).spec, {}, .05).viol <= 5e-3;
/** Valor que alcanza una magnitud, medido igual que la restricción (cuantil si hay Monte Carlo). */
export function reached(d: Design, P: Problem, f: { c: Con; side: 'min' | 'max' }): number { const L = f.c[f.side]!, m = metric(f.c.m), e = evaluate(fitLength(structuredClone(d), .05), { ...P.spec, cons: [{ m: f.c.m, [f.side]: L, on: true }] }, {}, .05), g = e.g.find(x => !x.phys && x.id === f.c.m)?.g ?? 0, k = Math.max(m.s, Math.abs(L)); return f.side === 'min' ? L - g * k : L + g * k; }
