/**
 * Motor bipropelente alimentado por presión.
 * Combustión: tablas de equilibrio de NASA CEA (tools/make_cea_tables.py). Tobera: gas ideal con γ de garganta.
 * Alimentación: regulada con N2, o autopresurizada (N2O saturado, correlaciones ESDU 91022, vaciado adiabático en equilibrio).
 */
import cea from '../data/cea.json' with { type: 'json' };
import { bisect, interp2, clamp } from './math.ts';
import { areaRatio, divLen, divLoss, machExit, pRatio, thrustCoef } from './nozzle.ts';
export { machExit, pRatio, thrustCoef };
import { MATERIALS, type LiquidProp } from './types.ts';
type Tab = { of: number[]; pc: number[]; cstar: number[][]; gamma: number[][]; Tc: number[][]; mw: number[][] };
export const CEA = cea as unknown as Record<string, Tab>;
export const PROPS: Record<string, { ox: string; fu: string; rhoOx: number; rhoFu: number; ofBest: number; Lstar: number; note: string }> = {
  'N2O/Etanol': { ox: 'N2O', fu: 'Etanol', rhoOx: 786, rhoFu: 789, ofBest: 3.5, Lstar: 1.2, note: 'Autopresurizable y sin criogenia' },
  'LOX/Etanol': { ox: 'LOX', fu: 'Etanol', rhoOx: 1141, rhoFu: 789, ofBest: 1.3, Lstar: 1.2, note: 'Más Isp; el LOX exige criogenia' },
  'LOX/RP-1': { ox: 'LOX', fu: 'RP-1', rhoOx: 1141, rhoFu: 810, ofBest: 2.3, Lstar: 1.1, note: 'Denso y con buen Isp' },
  'LOX/CH4': { ox: 'LOX', fu: 'CH4', rhoOx: 1141, rhoFu: 422, ofBest: 3.0, Lstar: 1.0, note: 'Mejor Isp; dos criogénicos' },
};
export const cstar = (p: string, of: number, pc: number) => interp2(CEA[p].of, CEA[p].pc, CEA[p].cstar, of, pc / 1e5);
export const gammaOf = (p: string, of: number, pc: number) => interp2(CEA[p].of, CEA[p].pc, CEA[p].gamma, of, pc / 1e5);
export const Tcomb = (p: string, of: number, pc: number) => interp2(CEA[p].of, CEA[p].pc, CEA[p].Tc, of, pc / 1e5);
/** N2O saturado (ESDU 91022): p [Pa], densidades [kg/m3], entalpías [J/kg]. */
export function n2o(T: number) {
  T = clamp(T, 183, 309.2); const Tr = T / 309.57, t = 1 - Tr, c = Math.cbrt(t), z = 1 / Tr - 1, d = Math.cbrt(z);
  return {
    p: 7251e3 * Math.exp((-6.71893 * t + 1.35966 * t ** 1.5 - 1.3779 * t ** 2.5 - 4.051 * t ** 5) / Tr),
    rl: 452 * Math.exp(1.72328 * c - .8395 * c * c + .5106 * t - .10412 * t * c),
    rv: 452 * Math.exp(-1.009 * d - 6.28792 * d * d + 7.50332 * z - 7.90463 * z * d + .629427 * z * d * d),
    hl: 1e3 * (-200 + 116.043 * c - 917.225 * c * c + 794.779 * t - 589.587 * t * c),
    hv: 1e3 * (-200 + 440.055 * c - 459.701 * c * c + 434.081 * t - 485.338 * t * c),
  };
}
/** Entropía del líquido saturado en rejilla de temperatura, integrando T·ds = dh − v·dp. */
const S0 = 183, DS = .5, NS = 253, SL = (() => { const a = [0]; for (let i = 1; i < NS; i++) { const A = n2o(S0 + (i - 1) * DS), B = n2o(S0 + i * DS), T = S0 + (i - .5) * DS; a.push(a[i - 1] + (B.hl - A.hl - (1 / A.rl + 1 / B.rl) / 2 * (B.p - A.p)) / T); } return a; })();
const slOf = (T: number) => { const u = clamp((T - S0) / DS, 0, NS - 1.001), i = u | 0; return SL[i] + (SL[i + 1] - SL[i]) * (u - i); };
/** Propiedades de saturación en rejilla uniforme de ln p: [hl, hlv, vl, vlv, sl, slv]. El flujo crítico se evalúa miles de veces al optimizar. */
const LP0 = Math.log(n2o(S0).p), LP1 = Math.log(n2o(309).p), NP = 500, SAT = Array.from({ length: NP + 1 }, (_, i) => { const p = Math.exp(LP0 + (LP1 - LP0) * i / NP), T = bisect(q => n2o(q).p - p, S0, 309.2, 40), b = n2o(T), h = b.hv - b.hl; return [b.hl, h, 1 / b.rl, 1 / b.rv - 1 / b.rl, slOf(T), h / T]; });
/** Flujo homogéneo en equilibrio [kg/m²s] desde (h0, s0) hasta p2, sin rozamiento. */
function hem(h0: number, s0: number, p2: number): number { const u = clamp((Math.log(p2) - LP0) / (LP1 - LP0) * NP, 0, NP - 1e-6), i = u | 0, f = u - i, A = SAT[i], B = SAT[i + 1], g = (k: number) => A[k] + (B[k] - A[k]) * f, x = clamp((s0 - g(4)) / g(5), 0, 1); return Math.sqrt(Math.max(0, 2 * (h0 - g(0) - x * g(1)))) / (g(2) + x * g(3)); }
export interface Crit { p: number; G: number; h0: number; s0: number }
/** Presión y flujo críticos del N2O: por debajo, bajar más la cámara no aumenta el caudal. */
export function n2oCrit(T: number, p1 = n2o(T).p): Crit { const q = n2o(T), ps = Math.min(p1, q.p), h0 = q.hl + Math.max(0, p1 - q.p) / q.rl, s0 = slOf(T); let lo = .4 * ps, hi = .995 * ps; for (let i = 0; i < 16; i++) { const a = lo + .382 * (hi - lo), b = hi - .382 * (hi - lo); if (hem(h0, s0, a) < hem(h0, s0, b)) lo = a; else hi = b; } const p = (lo + hi) / 2; return { p, G: hem(h0, s0, p), h0, s0 }; }
/** Flujo del N2O por el inyector [kg/m²s], sin coeficiente de descarga. Entre líquido (SPI) y equilibrio (HEM) con el peso κ de Dyer y Solomon. */
export function n2oFlux(T: number, p1: number, p2: number, c = n2oCrit(T, p1), a = n2o(T)): number { const pe = Math.max(p2, c.p), dp = Math.max(0, p1 - pe), spi = Math.sqrt(2 * a.rl * dp); if (pe >= a.p || dp <= 0) return spi; const k = Math.sqrt(dp / Math.max(1, a.p - pe)); return (k * spi + hem(c.h0, c.s0, pe)) / (1 + k); }
/** Coeficiente de descarga de un orificio recto de canto vivo: 0,66 a 0,72 en los ensayos (validation/n2o_iny.ts). */
export const CD_N2O = .69;
export interface Tank { m: number; vol: number; dia: number; len: number; wall: number; mass: number; p: number; rho: number }
export interface LiquidSized {
  prop: LiquidProp; At: number; Ae: number; eps: number; lam: number; mdot: number; mox: number; mfu: number; ox: Tank; fu: Tank;
  gas: { vol: number; p0: number; mass: number; mgas: number; dia: number; len: number }; eng: { mass: number; len: number; dc: number }; Isp0: number; cdaOx: number; cdaFu: number; wet: number; dry: number; len: number;
}
/** Dimensiona motor, depósitos y presurización a partir de empuje, tiempo, pc y O/F. D = diámetro interior útil del fuselaje. */
export function sizeLiquid(q: LiquidProp, D: number, pa: number): LiquidSized {
  const P = PROPS[q.prop], cs = cstar(q.prop, q.of, q.pc) * q.etaC, g = gammaOf(q.prop, q.of, q.pc);
  const Me = bisect(M => pRatio(M, g) * q.pc - q.peDesign, 1, 8), eps = Math.max(1.2, areaRatio(Me, g));
  const lam = divLoss(1, eps, q.noz), CF = q.etaN * lam * thrustCoef(g, eps, q.pc, pa), At = q.thrust / (CF * q.pc), mdot = q.pc * At / cs;
  const self = q.feed === 'autopresion' && P.ox === 'N2O', sat = n2o(q.T0);
  const pt = q.pc * (1 + q.dpInj + q.dpLine), pox = self ? sat.p : pt, rhoOx = P.ox === 'N2O' ? sat.rl : P.rhoOx;
  const mox = mdot * q.burn * q.of / (1 + q.of) * 1.03, mfu = mdot * q.burn / (1 + q.of) * 1.03;
  const mat = MATERIALS[q.tankMat];
  const tank = (m: number, rho: number, p: number): Tank => {
    const vol = m / rho / (1 - q.ullage), wall = Math.max(.0012, p * D / 2 * q.fs / mat.yield), di = D - 2 * wall;
    const cyl = Math.max(.02, vol / (Math.PI * di * di / 4) - di / 3), len = cyl + di / 2; // fondos elípticos 2:1
    return { m, vol, dia: D, len, wall, p, rho, mass: mat.rho * wall * (Math.PI * D * cyl + 2 * 1.084 * Math.PI * D * D / 4) * 1.15 };
  };
  const ox = tank(mox, rhoOx, pox), fu = tank(mfu, P.rhoFu, pt);
  // N2 a 300 bar hasta 1.3 veces la presión de depósito, con 25 % de margen por enfriamiento.
  const Vg = (self ? 0 : ox.vol) + fu.vol, p0 = 300e5, vb = 1.25 * pt * Vg / (p0 - 1.3 * pt), mgas = p0 * vb / (1.12 * 296.8 * 293);
  // Masa y tamaño de la botella: ajuste a cilindros comerciales de 300 bar (2 L/1.65 kg; 6.8 L/3.9 kg).
  const dg = Math.min(D, Math.max(.06, Math.cbrt(vb * 1.35 * 4 / Math.PI / 3))), lg = vb * 1.35 / (Math.PI * dg * dg / 4) + dg / 4;
  const gas = { vol: vb, p0, mass: .25 + .7 * (vb * 1e3) ** .9, mgas, dia: dg, len: lg };
  const Ac = At * clamp(8 * (At / 1e-4) ** -.2, 3, 10), dc = Math.sqrt(4 * Ac / Math.PI), lc = P.Lstar * At / Ac * .9 + dc / 2;
  const de = Math.sqrt(eps * 4 * At / Math.PI), dt = Math.sqrt(4 * At / Math.PI), ln = divLen(dt / 2, eps, q.noz);
  const cm = MATERIALS[q.chamberMat], wc = Math.max(.003, q.pc * dc * 3 / (2 * cm.yield * .5));
  const eng = { dc, len: lc + ln + .04, mass: 1.4 * cm.rho * wc * Math.PI * (dc * lc + (de + dt) / 2 * ln) + cm.rho * Ac * .025 + .15 };
  const Isp0 = q.thrust / (mdot * 9.80665), dp = (p: number) => Math.max(.05 * q.pc, p * (1 - .3 * q.dpLine) - q.pc);
  const cdaOx = mdot * q.of / (1 + q.of) / (P.ox === 'N2O' ? n2oFlux(q.T0, q.pc + dp(pox), q.pc) : Math.sqrt(2 * rhoOx * dp(pox))), cdaFu = mdot / (1 + q.of) / Math.sqrt(2 * P.rhoFu * dp(pt));
  const dry = ox.mass + fu.mass + gas.mass + eng.mass + q.plumbing;
  return { prop: q, At, Ae: eps * At, eps, lam, mdot, mox, mfu, ox, fu, gas, eng, Isp0, cdaOx, cdaFu, dry, wet: dry + mox + mfu + mgas, len: ox.len + fu.len + gas.len + eng.len + .12 };
}
export interface BurnHistory { t: number[]; pc: number[]; mdot: number[]; of: number[]; mox: number[]; mfu: number[]; pox: number[]; Tox: number[]; end: number; why: string }
/** Transitorio cuasiestacionario: equilibrio inyector-cámara en cada paso. */
export function burnLiquid(s: LiquidSized, dt = .05): BurnHistory {
  const q = s.prop, P = PROPS[q.prop], self = q.feed === 'autopresion' && P.ox === 'N2O';
  const h: BurnHistory = { t: [], pc: [], mdot: [], of: [], mox: [], mfu: [], pox: [], Tox: [], end: 0, why: '' };
  let ml = s.mox, mf = s.mfu, T = q.T0, mv = 0; const sat0 = n2o(T), V = s.ox.vol;
  if (self) { ml = s.mox; mv = Math.max(0, V - ml / sat0.rl) * sat0.rv; }
  let U = self ? ml * (sat0.hl - sat0.p / sat0.rl) + mv * (sat0.hv - sat0.p / sat0.rv) : 0, m = ml + mv, t = 0, pc = q.pc;
  while (t < q.burn * 4) {
    const st = n2o(T), po = (self ? st.p : s.ox.p) * (1 - .3 * q.dpLine), pf = s.fu.p * (1 - .3 * q.dpLine), ro = self ? st.rl : s.ox.rho, nit = P.ox === 'N2O', cr = nit ? n2oCrit(T, po) : null;
    const flow = (p: number) => { const o = s.cdaOx * (nit ? n2oFlux(T, po, p, cr!, st) : Math.sqrt(Math.max(0, 2 * ro * (po - p)))), f = s.cdaFu * Math.sqrt(Math.max(0, 2 * P.rhoFu * (pf - p))); return [o, f]; };
    const res = (p: number) => { const [o, f] = flow(p); return (o + f) * cstar(q.prop, o / Math.max(f, 1e-9), p) * q.etaC - p * s.At; };
    pc = bisect(res, 1e5, Math.min(po, pf) * .9999, 26);
    const [o, f] = flow(pc);
    h.t.push(t); h.pc.push(pc); h.mdot.push(o + f); h.of.push(o / Math.max(f, 1e-9)); h.mox.push(self ? m : ml); h.mfu.push(mf); h.pox.push(self ? st.p : s.ox.p); h.Tox.push(T);
    const mfp = mf, mlp = ml, mp = m; mf -= f * dt;
    if (self) {
      m -= o * dt; U -= o * dt * st.hl;
      // Nueva T: el volumen y la energía interna totales deben cuadrar.
      const liq = (x: number) => { const a = n2o(x), l = (m - V * a.rv) / (1 - a.rv / a.rl); return { a, l, v: m - l }; };
      const fT = (x: number) => { const { a, l, v } = liq(x); return l * (a.hl - a.p / a.rl) + v * (a.hv - a.p / a.rv) - U; };
      let lo = T - 6, hi = T + .5; T = bisect(fT, lo, hi, 24); ml = liq(T).l;
    } else ml -= o * dt;
    // Apagado dentro del paso: fracción exacta en la que se agota cada propulsante.
    const lo = .03 * s.mox / 1.03, lf = .03 * s.mfu / 1.03, uo = ml <= lo ? (mlp - lo) / Math.max(1e-12, mlp - ml) : 2, uf = mf <= lf ? (mfp - lf) / Math.max(1e-12, mfp - mf) : 2, u = Math.min(uo, uf);
    if (u <= 1) { t += u * dt; h.why = uo < uf ? 'oxidante agotado' : 'combustible agotado'; const k = h.t.length - 1; h.t.push(t); h.pc.push(pc); h.mdot.push(o + f); h.of.push(h.of[k]); h.mox.push((self ? mp : mlp) - u * o * dt); h.mfu.push(mfp - u * f * dt); h.pox.push(h.pox[k]); h.Tox.push(T); break; }
    t += dt;
  }
  h.end = t; return h;
}
