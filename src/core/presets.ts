import { MISC } from './types.ts';
import type { Booster, Design, LiquidProp, Prop, SolidProp } from './types.ts';
export const liquidDefault = (o: Partial<LiquidProp> = {}): LiquidProp => ({ type: 'liquido', prop: 'N2O/Etanol', thrust: 2500, burn: 7, pc: 30e5, of: 3.5, etaC: .92, etaN: .95, feed: 'autopresion', dpInj: .25, dpLine: .1, tankMat: 'aluminio', fs: 2, ullage: .12, peDesign: .8e5, T0: 293.15, plumbing: 1.5, chamberMat: 'acero', ...o });
export const base = (o: Partial<Design> = {}): Design => ({
  name: 'Cohete nuevo', nose: { shape: 'vonkarman', len: .6, mat: 'fibra', wall: .002 }, body: { dia: .15, len: 2.7, mat: 'fibra', wall: .002 }, tail: { len: 0, dia: .15 },
  fins: { n: 4, root: .26, tip: .1, span: .14, sweep: .16, thick: .005, gap: .01, section: 'biselada', bevel: .2, mat: 'fibra', cant: 0 },
  masses: [{ name: 'Carga útil', mass: 2, x: .3, len: .25 }, { name: 'Aviónica', mass: 1, x: .6, len: .2 }, { name: 'Recuperación', mass: 1.5, x: .82, len: .3 }],
  rec: { drogueCdS: .4, mainCdS: 8, mainAlt: 450 }, prop: liquidDefault(),
  launch: { alt: 100, rail: 8, angle: 3, heading: 0, wind: 3, windDir: 0, dT: 0 }, rough: 2e-5, misc: MISC, tvc: { on: false, max: 5, rate: 60, kp: 3, kd: 1 }, ...o });
export const demoSolid: SolidProp = { type: 'solido', id: 'demo', name: 'Demo M', dia: .075, len: .7, massTotal: 5.5, massProp: 3, t: [0, .05, 1, 2, 3, 3.4], F: [0, 2200, 2100, 1900, 1500, 0] };

/** Primera etapa por defecto, del diámetro dado. */
export const boosterDefault = (dia: number, prop: Prop, o: Partial<Booster> = {}): Booster => ({ body: { dia, len: 1.2, mat: 'fibra', wall: Math.max(.0015, dia * .013) }, inter: Math.max(.12, .9 * dia), tail: { len: 0, dia }, fins: { n: 4, root: 1.9 * dia, tip: .8 * dia, span: 1.15 * dia, sweep: 1.1 * dia, thick: Math.max(.003, .035 * dia), gap: .01, section: 'biselada', bevel: .2, mat: 'fibra', cant: 0 }, prop, extra: .8, cds: 1.5, sepDelay: .5, ignDelay: 1, ...o });
/** Lienzo en blanco: solo las condiciones de lanzamiento. */
export const blank = (): Design => { const b = base(); return { ...b, name: 'Sin título', nose: { ...b.nose, len: 0 }, body: { ...b.body, len: 0, dia: .1 }, tail: { len: 0, dia: .1 }, fins: { ...b.fins, n: 0 }, masses: [], prop: { type: 'ninguno' } }; };
