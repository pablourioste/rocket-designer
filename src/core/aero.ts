/**
 * Aerodinámica por componentes, de Mach 0 a 8.
 *  - Cuerpo supersónico: choque-expansión de segundo orden (Syvertson y Dennis, NACA TR 1328) con punta de Taylor-Maccoll.
 *  - Fuerza normal del cuerpo: Barrowman (subsónico) y cartas DATCOM 4.2.1.1-21 / 4.2.2.1-23 (supersónico).
 *  - Aletas: Helmbold-Diederich (subsónico), teoría lineal con efecto de punta (supersónico),
 *    interferencia de NACA TR 1307 (en supersónico, con la parte de cuerpo que alcanza el cono de Mach).
 *  - Fricción: Prandtl-Schlichting con corrección de compresibilidad (DATCOM / Hoerner).
 */
import { interp, smooth, clamp } from './math.ts';
import { cone, coneDetach, cpStag, nu, machOfNu, p0p } from './gas.ts';
import datcom from '../data/datcom.json' with { type: 'json' };
import type { Fins, NoseShape } from './types.ts';

export const MACH = [0, .3, .5, .6, .7, .8, .85, .9, .95, 1, 1.05, 1.1, 1.2, 1.3, 1.4, 1.5, 1.75, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8];
const D = datcom as unknown as Record<string, [number, [number, number][]][]>;
function chart(k: string, ratio: number, u: number): number {
  const c = D[k], v = c.map(([, p]) => interp(p.map(q => q[0]), p.map(q => q[1]), u));
  return interp(c.map(q => q[0]), v, ratio);
}
export function noseRadius(shape: NoseShape, x: number, L: number, R: number): number {
  const s = clamp(x / L, 0, 1);
  switch (shape) {
    case 'cono': return R * s;
    case 'ogiva': { const p = (R * R + L * L) / (2 * R); return Math.sqrt(Math.max(0, p * p - (L - x) ** 2)) + R - p; }
    case 'elipse': return R * Math.sqrt(1 - (1 - s) ** 2);
    case 'parabola': return R * (2 * s - s * s);
    case 'vonkarman': { const t = Math.acos(1 - 2 * s); return R * Math.sqrt(Math.max(0, t - Math.sin(2 * t) / 2) / Math.PI); }
  }
}
/** Un juego de aletas colocado: x = borde de ataque de la raíz, r = radio del cuerpo ahí, after = cuerpo que queda detrás. */
export interface FinSet { f: Fins; x: number; r: number; after: number }
/** Cuerpo de revolución por tramos (brk = finales de tramo) con cualquier número de juegos de aletas. dref = diámetro máximo. */
export interface Geometry { len: number; dref: number; noseLen: number; noseShape: NoseShape; r: (x: number) => number; brk: number[]; fins: FinSet[]; rough: number }
export interface Seg { len: number; d0: number; d1: number }
export function geometry(shape: NoseShape, noseLen: number, segs: Seg[], fins: FinSet[], rough: number): Geometry {
  segs = segs.filter(q => q.len > 1e-6); const R0 = (segs[0]?.d0 ?? .1) / 2, brk = [noseLen]; for (const q of segs) brk.push(brk[brk.length - 1] + q.len);
  const r = (x: number) => { if (x <= noseLen) return noseLen > 0 ? noseRadius(shape, x, noseLen, R0) : R0; for (let i = 0; i < segs.length; i++) if (x <= brk[i + 1] + 1e-9) return (segs[i].d0 + (segs[i].d1 - segs[i].d0) * (x - brk[i]) / segs[i].len) / 2; return segs[segs.length - 1].d1 / 2; };
  return { len: brk[brk.length - 1], dref: Math.max(2 * R0, ...segs.map(q => Math.max(q.d0, q.d1))), noseLen, noseShape: shape, r, brk, fins: fins.filter(q => q.f.n > 0 && q.f.span > 0), rough };
}

/** Resistencia de presión del cuerpo en supersónico: antes (fore) y después (aft) del final de la ojiva, sobre el área de referencia. */
export function bodyWave(g: Geometry, M: number): { nose: number; tail: number } {
  const xs: number[] = [0], rs: number[] = [g.r(0)], put = (x: number) => { xs.push(x); rs.push(g.r(x)); };
  const N = 36; for (let i = 1; i <= N; i++) put(g.noseLen * (i / N) ** 1.5);
  for (let k = 1; k < g.brk.length; k++) { const a = g.brk[k - 1], b = g.brk[k], n = Math.abs(g.r(b) + g.r(a) - 2 * g.r((a + b) / 2)) > 1e-3 * g.dref ? 24 : Math.abs(g.r(b) - g.r(a)) > 1e-9 ? 6 : 5; for (let i = 1; i <= n; i++) put(a + (b - a) * i / n); }
  const q = .7 * M * M, A = Math.PI * g.dref ** 2 / 4, det = coneDetach(M), cps = cpStag(M);
  const Om = (m: number) => ((1 + .2 * m * m) / 1.2) ** 3 / m;
  let started = false, p = 1, Me = M, th = 0, dpds = 0, pt = 1, nose = 0, tail = 0;
  for (let i = 0; i < xs.length - 1; i++) {
    const dx = xs[i + 1] - xs[i], t2 = Math.atan((rs[i + 1] - rs[i]) / dx), r = Math.max(rs[i], 1e-9), dA = Math.PI * (rs[i + 1] ** 2 - rs[i] ** 2);
    let pm: number;
    if (!started) {
      const c = t2 < det * .97 ? cone(M, t2) : null;
      if (!c) pm = 1 + q * cps * Math.sin(t2) ** 2; // zona roma: Newton modificado
      else { started = true; p = pm = 1 + q * c.cp; Me = c.ms; pt = p * p0p(Me); th = t2; dpds = 0; }
    } else {
      const M2 = Math.max(1.0001, machOfNu(Math.max(1e-6, nu(Me) + th - t2))), p2 = pt / p0p(M2), O = Om(Me) / Om(M2);
      const b1 = Math.max(Me * Me - 1, .02), b2 = Math.max(M2 * M2 - 1, .02);
      const B1 = 1.4 * p * Me * Me / (2 * b1), B2 = 1.4 * p2 * M2 * M2 / (2 * b2);
      const g2 = B2 / r * (O * Math.sin(th) - Math.sin(t2)) + B2 / B1 * O * dpds;
      const c = cone(M, t2), pc = t2 > 0 ? 1 + q * (c ? c.cp : cps * Math.sin(t2) ** 2) : 1, dP = pc - p2;
      const ds = dx / Math.cos(t2), k = Math.abs(dP) > 1e-9 ? g2 / dP : 0; // si k<0 se degrada a choque-expansión simple
      if (k > 0) { const e = Math.exp(-k * ds), z = k * ds; pm = pc - dP * (z > 1e-6 ? (1 - e) / z : 1); p = pc - dP * e; dpds = g2 * e; }
      else { pm = p = p2; dpds = 0; }
      Me = Math.sqrt(Math.max(1.0002, 5 * ((pt / p) ** (1 / 3.5) - 1))); th = t2;
    }
    if (xs[i + 1] <= g.noseLen + 1e-9) nose += (pm - 1) / q * dA / A; else tail += (pm - 1) / q * dA / A;
  }
  return { nose, tail };
}
export interface FinAero { cna: number; xcp: number; kwb: number; kbw: number; xb: number }
/** Término de segundo orden de Busemann para perfiles de cuña (borde de salida romo): ganancia relativa 2·C2·θ/C1. */
export function wedge2(f: Fins, M: number): number {
  if (f.section !== 'cuna' || M < 1.2) return 0;
  const b2 = M * M - 1, C1 = 2 / Math.sqrt(b2), C2 = (2.4 * M ** 4 - 4 * b2) / (2 * b2 * b2);
  return Math.min(.8, 2 * C2 * f.thick / (f.root + f.tip) / C1);
}
/** CNα de UNA aleta (sobre su área) y factores de interferencia. xcp desde el borde de ataque de la raíz. */
export function finNormal(f: Fins, r: number, M: number, after = 0): FinAero {
  const S = (f.root + f.tip) / 2 * f.span, AR = 2 * f.span * f.span / S, lam = f.tip / f.root;
  const mac = 2 / 3 * f.root * (1 + lam + lam * lam) / (1 + lam), ym = f.span / 3 * (1 + 2 * lam) / (1 + lam), xm = f.sweep * ym / f.span;
  const tanMid = (f.sweep + (f.tip - f.root) / 2) / f.span, cosMid = 1 / Math.hypot(1, tanMid);
  const sub = (m: number) => 2 * Math.PI * AR / (2 + Math.sqrt(4 + (1 - m * m) * (AR / cosMid) ** 2));
  let cna: number, xc: number;
  if (M < 1) { cna = sub(M); xc = M < .8 ? .25 : .25 + .05 * (M - .8) / .2; }
  else {
    const b = Math.sqrt(M * M - 1), x = b * AR;
    if (x < 1) { cna = AR * (Math.PI / 2 + (2 - Math.PI / 2) * x); xc = .30 + (1 / 3 - .30) * x; }
    else { cna = 4 / b * (1 - 1 / (2 * x)) * (1 + wedge2(f, M)); xc = (x - 2 / 3) / (2 * x - 1); }
  }
  if (M > 1 && f.sweep > 0) { // borde de ataque subsónico: factor del ala delta, E(k') por la aproximación de Jones
    const b = Math.sqrt(M * M - 1), m = b * f.span / f.sweep; if (m < 1) cna *= 1 - (1 - (Math.PI / 2 * m) / Math.sqrt(1 + (Math.PI ** 2 / 4 - 1) * m * m)) * Math.min(1, b * AR);
  }
  const s = r + f.span, tau = r / s, kwb = (2 / Math.PI) * ((1 + tau ** 4) * (.5 * Math.atan(.5 * (1 / tau - tau)) + Math.PI / 4) - tau * tau * ((1 / tau - tau) + 2 * Math.atan(tau))) / (1 - tau) ** 2;
  let kbw = ((1 + tau) ** 2 - kwb) * (M < 1.2 && after < f.root ? TR.kb + (1 - TR.kb) * smooth(M, .9, 1.2) : 1), xb = xc * mac + xm; // xb: centro de presión del arrastre sobre el cuerpo
  if (M > 1.02) {
    const b = Math.sqrt(M * M - 1), m = f.sweep > 0 ? f.span / f.sweep : 1e3, bm = Math.max(1.02, b * m), k = 1 / Math.sqrt(1 - 1 / (bm * bm));
    const nx = 14, ny = 6, len = f.root + after, w = 2 * r; let I = 0, X = 0;
    for (let i = 0; i < nx; i++) { const xi = (i + .5) / nx * len, top = Math.min(xi / b, w); for (let j = 0; j < ny; j++) { const t = b * ((j + .5) / ny * top) / xi; const e = k * Math.acos((t + 1 / bm) / (1 + t / bm)) / Math.PI * top / ny * len / nx; I += e; X += e * xi; } }
    const sup = 4 / b * I / (S * cna);
    if (sup < kbw) { kbw = sup; xb = X / I; }
  }
  return { cna, xcp: xm + xc * mac, kwb, kbw, xb };
}
/** Entre Mach 0,95 y 1,2 ninguna de las dos teorías lineales vale: se unen con una recta en lugar de dejar un diente en Mach 1. */
export function finBlend(f: Fins, r: number, M: number, after: number): FinAero { if (M <= .95 || M >= 1.2) return finNormal(f, r, M, after); const a = finNormal(f, r, .95, after), b = finNormal(f, r, 1.2, after), u = (M - .95) / .25, l = (k: keyof FinAero) => a[k] + (b[k] - a[k]) * u; return { cna: l('cna'), xcp: l('xcp'), kwb: l('kwb'), kbw: l('kbw'), xb: l('xb') }; }
/** Fricción de placa plana media, turbulenta o con transición, con compresibilidad y rugosidad. */
export function cf(Re: number, M: number, kL: number, trip = false): number {
  if (Re < 1e4) Re = 1e4;
  const tu = .455 / Math.log10(Re) ** 2.58 - (trip ? 0 : 1700 / Re), rough = .032 * kL ** .2;
  const lam = 1.328 / Math.sqrt(Re);
  const c = (!trip && Re < 5e5) ? lam : Math.max(tu, lam);
  return M < 1 ? Math.max(c * (1 - .09 * M * M), rough * (1 - .12 * M * M)) : Math.max(c / (1 + .144 * M * M) ** .65, rough / (1 + .18 * M * M));
}
export const baseCd = (M: number) => M < 1 ? .12 + .13 * M * M : .25 / M;
/** Coeficientes semiempíricos del transónico (kb: arrastre sobre el cuerpo sin fuselaje detrás). Ajustados en validation/fit_transonic.ts. */
export const TR = { amp: 1.3, exp: 2, shift: .2, w0: .93, w1: 1.05, kb: .5 };
/** Resistencia de presión de una aleta por área de aleta. */
export function finPressure(f: Fins, M: number): number {
  const c = (f.root + f.tip) / 2, tc = f.thick / c, cosL = 1 / Math.hypot(1, f.sweep / f.span), front = tc * cosL ** 2;
  const sharp = f.section === 'biselada' || f.section === 'cuna' || f.section === 'perfil';
  const le = (m: number) => m < .9 ? (1 - m * m) ** -.417 - 1 : m < 1 ? 1 - 1.785 * (m - .9) : 1.214 - .502 / (m * m) + .1095 / m ** 4;
  let cd = 0;
  if (f.section === 'cuadrada') cd += cpStag(M) * .85 * front;
  else if (f.section === 'redondeada') cd += le(M) * front;
  if (f.section === 'cuadrada' || f.section === 'cuna') cd += baseCd(M) * tc;
  else if (f.section === 'redondeada') cd += baseCd(M) * tc / 2;
  if (sharp) { // onda por espesor (con alivio tridimensional si β·AR < 1), 4/β por la pendiente media al cuadrado: k = 2/bisel (4 en doble cuña), 1/bisel en cuña simétrica
    const k = f.section === 'perfil' ? 5.33 : f.section === 'cuna' ? 1 / clamp(f.bevel, .02, 1) : 2 / clamp(f.bevel, .02, .5);
    // Pico transónico acotado por alargamiento y flecha; los tres coeficientes de TR se ajustan con seis modelos de la NASA/NACA.
    const peak = Math.min(.9 * tc, TR.amp * k * tc * tc * 2 * f.span / c * cosL ** TR.exp, 3.4 * (k / 4) * tc ** (5 / 3)), Mn = M * cosL, bn = Math.sqrt(Math.max(1e-6, Mn * Mn - 1)), Mc = cosL ** -TR.shift;
    cd += M < 1.05 * Mc ? peak * smooth(M, .85 * Mc, 1.05 * Mc) : Math.min(peak, k * tc * tc * cosL / bn * (1 + wedge2(f, M) / 2));
  }
  return cd;
}
const Rn0 = (g: Geometry) => g.r(g.noseLen);
/** Coeficientes a ángulo pequeño en una rejilla de Mach. Todo sobre el área de referencia (diámetro máximo). */
export class Aero {
  g: Geometry; A: number; len: number; wetBody = 0; plan = 0; xplan = 0; fb: number; trip: boolean; baseDia: number;
  wave: number[] = []; tail: number[] = []; finp: number[] = []; Sfin: number[]; mac: number[];
  /** Momentos de CNα: N0 = ΣCNα, N1 = ΣCNα·x, N2 = ΣCNα·x². Con ellos salen CP, momento corrector y amortiguamiento para cualquier CG. */
  N0: number[] = []; N1: number[] = []; N2: number[] = []; cnFin: number[][] = []; xFin: number[][] = [];
  private flares: { cn: number; x: number; sub: number }[] = []; private xn: number; private kBase = 1; private phi = 0; private nk: number;
  constructor(g: Geometry, trip = false) {
    this.g = g; this.trip = trip; this.A = Math.PI * g.dref ** 2 / 4; this.len = g.len; this.fb = g.len / g.dref; this.baseDia = 2 * g.r(g.len);
    let vol = 0, xp = 0; const Rn = g.r(g.noseLen), add = (a: number, b: number, n: number, nose: boolean) => { for (let i = 0; i < n; i++) { const dx = (b - a) / n, x = a + i * dx, r0 = g.r(x), r1 = g.r(x + dx), m = (r0 + r1) / 2; this.wetBody += 2 * Math.PI * m * Math.hypot(dx, r1 - r0); this.plan += 2 * m * dx; xp += 2 * m * dx * (x + dx / 2); if (nose) vol += Math.PI * m * m * dx; } };
    if (g.noseLen > 0) add(0, g.noseLen, 50, true);
    for (let k = 1; k < g.brk.length; k++) { const a = g.brk[k - 1], b = g.brk[k], ra = g.r(a + 1e-9), rb = g.r(b), curved = Math.abs(ra + rb - 2 * g.r((a + b) / 2)) > 1e-3 * g.dref; add(a, b, curved ? 30 : 4, false);
      if (Math.abs(rb - ra) > 1e-7) { const A0 = Math.PI * ra * ra, A1 = Math.PI * rb * rb, L = b - a; let V = 0; for (let i = 0; i < 24; i++) V += Math.PI * g.r(a + (i + .5) / 24 * L) ** 2 * L / 24; const cn = 2 * (A1 - A0) / this.A; // Barrowman: x = a + (L·A1 - V)/(A1 - A0)
        this.flares.push({ cn, x: a + (L * A1 - V) / (A1 - A0), sub: rb < ra ? (1 - (rb / ra) ** 2) * (ra * ra * Math.PI / this.A) * clamp((3 - L / (2 * (ra - rb))) / 2, 0, 1) * .5 : 0 }); } }
    { const k = g.brk.length - 1, a = k > 0 ? g.brk[k - 1] : 0, ra = g.r(a + 1e-9), rb = g.r(g.len); if (rb < ra - 1e-6) this.kBase = 1 - (1 - (rb / ra) ** 2) * clamp((g.len - a) / (2 * (ra - rb)) / 3, 0, 1); } // cola suave: la recompresión sube la presión de base
    if (g.noseLen > 0) { const e = .02 * g.noseLen; this.phi = Math.atan((Rn0(g) - g.r(g.noseLen - e)) / e); if (this.phi < .03) this.phi = 0; }
    this.xplan = xp / this.plan; this.nk = (2 * Rn / g.dref) ** 2; this.xn = g.noseLen > 0 ? g.noseLen - vol / (Math.PI * Rn * Rn) : 0;
    this.Sfin = g.fins.map(({ f }) => (f.root + f.tip) / 2 * f.span); this.mac = g.fins.map(({ f }) => { const l = f.tip / f.root; return 2 / 3 * f.root * (1 + l + l * l) / (1 + l); });
    const dn = 2 * Rn, fn = g.noseLen / dn, cyl = g.brk.length > 1 && Math.abs(g.r(g.brk[1]) - Rn) < 1e-6 ? g.brk[1] - g.noseLen : 0, ratio = Math.min(3, cyl / Math.max(1e-6, g.noseLen)), con = g.noseShape === 'cono';
    for (const M of MACH) {
      let n0 = 0, n1 = 0, n2 = 0; const sum = (c: number, x: number) => { n0 += c; n1 += c * x; n2 += c * x * x; };
      this.finp.push(g.fins.reduce((q, { f }, i) => q + f.n * finPressure(f, M) * this.Sfin[i] / this.A, 0));
      if (g.noseLen > 0) {
        let cb = 2, xb = this.xn;
        if (M >= 1) { const b = Math.sqrt(M * M - 1), u = b <= fn ? b / fn : 2 - fn / b, lb = g.noseLen * (1 + Math.min(2, ratio)), u0 = Math.max(.4, u), cn = chart(con ? '21b_cone_cna' : '21a_ogive_cna', ratio, u0), xc = chart(con ? '23b_cone_xcp' : '23a_ogive_xcp', Math.min(2, ratio), u0) * lb, t = clamp(u / .4, 0, 1); cb = 2 + (cn - 2) * t; xb = this.xn + (xc - this.xn) * t; }
        sum(cb * this.nk, xb);
      }
      // La cola resta fuerza normal en subsónico; en supersónico se anula (capa límite gruesa y expansión). Ajustado con Arcas.
      for (const q of this.flares) sum(q.cn * (q.cn < 0 ? 1 - smooth(M, 1, 1.5) : 1), q.x);
      const cf: number[] = [], xf: number[] = [];
      g.fins.forEach(({ f, x, r, after }, i) => { const F = finBlend(f, r, M, after), k = (f.n >= 3 ? f.n / 2 : 1) * F.cna * this.Sfin[i] / this.A, a = k * F.kwb, c = k * F.kbw, xc = x + (a * F.xcp + c * F.xb) / (a + c); cf.push(a + c); xf.push(xc); sum(a + c, xc); });
      this.cnFin.push(cf); this.xFin.push(xf); this.N0.push(n0); this.N1.push(n1); this.N2.push(n2);
    }
  }
  /** Resistencia de onda del cuerpo, calculada solo en los Mach que se visitan. */
  private node(i: number) {
    if (this.wave[i] !== undefined) return; const g = this.g, M = MACH[i];
    if (M >= 1.2) { const w = bodyWave(g, M); this.wave[i] = w.nose; this.tail[i] = w.tail; return; }
    const i12 = MACH.indexOf(1.2), t = smooth(M, TR.w0, TR.w1); if (t > 0) this.node(i12);
    const sub = this.flares.reduce((q, f) => q + f.sub, 0) * baseCd(M);
    // Ojiva con quiebro en el hombro (cono): hay presión ya en subsónico y CD(M=1) ≈ sin φ (Hoerner; Niskanen 2009).
    let cone = 0; if (this.phi > 0) { this.node(i12); const s = Math.sin(this.phi), c0 = .8 * s * s, c1 = s, w12 = this.wave[i12] / this.nk; cone = this.nk * (M <= 1 ? c0 + (c1 - c0) * M ** (4 / 2.4 * (1 - .5 * c1) / (c1 - c0)) : c1 + (w12 - c1) * (M - 1) / .2); }
    this.wave[i] = this.phi > 0 ? cone : t > 0 ? this.wave[i12] * t : 0; this.tail[i] = Math.max(t > 0 ? this.tail[i12] * t : 0, sub);
  }
  private onda(M: number): [number, number] {
    let i = 0; while (i < MACH.length - 2 && MACH[i + 1] <= M) i++; this.node(i); this.node(i + 1); const u = clamp((M - MACH[i]) / (MACH[i + 1] - MACH[i]), 0, 1);
    return [this.wave[i] + (this.wave[i + 1] - this.wave[i]) * u, this.tail[i] + (this.tail[i + 1] - this.tail[i]) * u];
  }
  cna(M: number) { return interp(MACH, this.N0, M); }
  xcp(M: number) { return interp(MACH, this.N1, M) / interp(MACH, this.N0, M); }
  /** CNα aportado por un juego de aletas. */
  finCn(i: number, M: number) { let k = 0; while (k < MACH.length - 2 && MACH[k + 1] <= M) k++; const u = clamp((M - MACH[k]) / (MACH[k + 1] - MACH[k]), 0, 1); return this.cnFin[k][i] + (this.cnFin[k + 1][i] - this.cnFin[k][i]) * u; }
  /** [ΣCNα, ΣCNα·x, ΣCNα·x²] a un Mach. */
  moments(M: number): [number, number, number] { return [interp(MACH, this.N0, M), interp(MACH, this.N1, M), interp(MACH, this.N2, M)]; }
  /** Σ CNα_i (x_i - cg)²: brazo cuadrático para el amortiguamiento de cabeceo. */
  damp(M: number, cg: number) { return Math.max(0, interp(MACH, this.N2, M) - 2 * cg * interp(MACH, this.N1, M) + cg * cg * interp(MACH, this.N0, M)); }
  /** Desglose de CD a ángulo nulo. ReL = Reynolds por metro; nozzle = área de salida que tapa la base con motor encendido. */
  drag(M: number, ReL: number, nozzle = 0) {
    const g = this.g, L = this.len, ff = 1 + 60 / this.fb ** 3 + .0025 * this.fb, body = cf(ReL * L, M, g.rough / L, this.trip) * (M < 1 ? ff : 1 + (ff - 1) * Math.max(0, 2 - M)) * this.wetBody / this.A;
    let fin = 0; g.fins.forEach(({ f }, i) => { const tc = f.thick / ((f.root + f.tip) / 2); fin += cf(ReL * this.mac[i], M, g.rough / this.mac[i], this.trip) * (1 + (M < 1 ? 2 * tc : 0)) * 2 * f.n * this.Sfin[i] / this.A; });
    const base = baseCd(M) * this.kBase * Math.max(0, Math.PI * this.baseDia ** 2 / 4 - nozzle) / this.A, [wave, tail] = this.onda(M), finp = interp(MACH, this.finp, M);
    return { body, fin, base, wave, tail, finp, total: body + fin + base + wave + tail + finp };
  }
}
/** Constante K de flameo (Martin, NACA TN 4197): V = K·a/√p. */
export function flutterConst(f: Fins, G: number): number {
  const c = (f.root + f.tip) / 2, AR = f.span / c, lam = f.tip / f.root;
  return Math.sqrt(G / (1.337 * AR ** 3 * (lam + 1) / (2 * (AR + 2) * (f.thick / c) ** 3)));
}
