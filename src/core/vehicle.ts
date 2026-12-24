/** Del diseño a la física: piezas con masa, motores, y las fases de vuelo (1 o 2 etapas) que consumen los simuladores. */
import { interp } from './math.ts';
import { atmosphere } from './atmosphere.ts';
import { Aero, geometry, noseRadius, type FinSet, type Seg } from './aero.ts';
import { MATERIALS, MISC, type Design, type Fins, type Prop } from './types.ts';
import { burnGrain, caseWall, type GrainRun } from './grain.ts';
import { divLen } from './nozzle.ts';
import { sizeLiquid, burnLiquid, thrustCoef, gammaOf, machExit, type LiquidSized, type BurnHistory } from './liquid.ts';
export interface Item { name: string; m: number; x: number; len: number; dia: number; kind: 'casco' | 'aleta' | 'carga' | 'deposito' | 'motor' | 'gas' | 'propulsante'; stage: number }
export interface MassState { m: number; cg: number; Iyy: number; Ixx: number }
export function combine(a: Item[]): MassState {
  let m = 0, s = 0; for (const i of a) { m += i.m; s += i.m * i.x; } const cg = m > 0 ? s / m : 0; let Iyy = 0, Ixx = 0;
  for (const i of a) { const r = i.dia / 2, ax = i.kind === 'aleta' || i.kind === 'casco' || i.kind === 'deposito' ? r * r : r * r / 2; Ixx += i.m * ax; Iyy += i.m * (ax / 2 + i.len * i.len / 12 + (i.x - cg) ** 2); }
  return { m, cg, Iyy, Ixx };
}
/** Memoria pequeña: el mismo motor se pide muchas veces mientras solo cambia la forma del cohete. */
const memo = new Map<string, unknown>();
const once = <A>(key: string, f: () => A): A => { let r = memo.get(key) as A | undefined; if (r === undefined) { r = f(); if (memo.size > 120) memo.clear(); memo.set(key, r); } return r; };
/** Motor de una etapa, colocado con su extremo trasero en xAft. */
export class Motor {
  q: Prop; stage: number; items: Item[] = []; tEnd = 0; Ae = 0; propMass = 0; Itot = 0; engineX: number; front: number; liq?: LiquidSized; burn?: BurnHistory; gr?: GrainRun; len = 0; dia = 0; lam = 1; xAft: number; private cfc?: { g: number; Me: number };
  constructor(q: Prop, xAft: number, bodyEnd: number, Din: number, pa: number, stage: number, dt: number) {
    this.q = q; this.stage = stage; this.xAft = this.engineX = this.front = xAft; const sfx = stage ? ' (1.ª etapa)' : '', put = (name: string, m: number, x: number, len: number, dia: number, kind: Item['kind']) => this.items.push({ name: name + sfx, m, x, len, dia, kind, stage });
    if (q.type === 'liquido') {
      const [s, h] = once(JSON.stringify(q) + Din + pa + dt, () => { const s = sizeLiquid(q, Din - .004, pa); return [s, burnLiquid(s, dt >= .1 ? q.burn / 40 : Math.max(dt, q.burn / 400))] as const; }); this.liq = s; this.burn = h; this.lam = s.lam; let x = xAft;
      x -= s.eng.len; put('Motor', s.eng.mass, x + s.eng.len / 2, s.eng.len, s.eng.dc, 'motor'); this.engineX = x;
      x = Math.min(x, bodyEnd) - .06; put('Válvulas y líneas', q.plumbing, x, .06, Din * .8, 'motor');
      x -= s.fu.len; put('Depósito combustible', s.fu.mass, x + s.fu.len / 2, s.fu.len, s.fu.dia, 'deposito');
      x -= .03 + s.ox.len; put('Depósito oxidante', s.ox.mass, x + s.ox.len / 2, s.ox.len, s.ox.dia, 'deposito');
      x -= .03 + s.gas.len; put('Botella N2', s.gas.mass + s.gas.mgas, x + s.gas.len / 2, s.gas.len, s.gas.dia, 'gas');
      this.front = x; this.Ae = s.Ae; this.propMass = s.mox + s.mfu; this.tEnd = h.end; this.Itot = once('I' + JSON.stringify(q) + Din + pa + dt, () => this.impulse(pa, 60));
      this.len = xAft - x; this.dia = Din;
    } else if (q.type === 'grano') {
      const g = this.gr = once(JSON.stringify(q) + pa + dt, () => dt >= .1 ? burnGrain(q, pa, 60, 80) : burnGrain(q, pa)), De = q.dt * Math.sqrt(q.eps), ln = divLen(q.dt / 2, q.eps, q.noz) + .7 * q.dt, w = caseWall(q, g.pmax); this.dia = q.grain.D + 2 * (q.liner + w); this.len = g.Lcase + ln;
      put('Tobera', g.mNoz, xAft - ln / 2, ln, De, 'motor'); put('Carcasa motor', g.mCase, xAft - ln - g.Lcase / 2, g.Lcase, this.dia, 'motor'); this.front = xAft - this.len; this.engineX = xAft - ln; this.Ae = Math.PI * De * De / 4; this.lam = g.lam; this.propMass = g.mp0; this.tEnd = g.t[g.t.length - 1];
      this.Itot = once('I' + JSON.stringify(q) + pa + dt, () => this.impulse(pa, dt >= .1 ? 80 : 200));
    } else if (q.type === 'solido') {
      this.len = q.len; this.dia = q.dia; this.front = xAft - q.len; this.propMass = q.massProp; this.tEnd = q.t[q.t.length - 1]; for (let i = 1; i < q.t.length; i++) this.Itot += (q.F[i] + q.F[i - 1]) / 2 * (q.t[i] - q.t[i - 1]);
      put('Carcasa motor', q.massTotal - q.massProp, xAft - q.len / 2, q.len, q.dia, 'motor');
    }
  }
  private impulse(pa: number, n: number) { let I = 0; for (let i = 0; i < n; i++) I += this.thrust((i + .5) / n * this.tEnd, pa); return I * this.tEnd / n; }
  /** Propulsante restante, como cilindros asentados hacia la cola. */
  contents(t: number): Item[] {
    const q = this.q, st = this.stage;
    if (q.type === 'solido') { let I = 0; for (let i = 1; i < q.t.length; i++) { const a = q.t[i - 1], b = q.t[i]; if (t >= b) I += (q.F[i] + q.F[i - 1]) / 2 * (b - a); else if (t > a) { const u = (t - a) / (b - a); I += (b - a) * u * (q.F[i - 1] + (q.F[i] - q.F[i - 1]) * u / 2); } } return [{ name: 'Propulsante', m: q.massProp * (1 - I / this.Itot), x: this.xAft - q.len / 2, len: q.len, dia: q.dia * .9, kind: 'propulsante', stage: st }]; }
    if (q.type === 'grano') { const g = this.gr!, L = (q.grain.L + q.grain.gapSeg) * Math.max(1, Math.round(q.grain.seg)), x = this.front + .15 * q.grain.D + L / 2; return [{ name: 'Propulsante', m: interp(g.t, g.mp, t), x: q.grain.kind === 'frontal' ? x - L / 2 * (1 - interp(g.t, g.mp, t) / g.mp0) : x, len: L, dia: q.grain.D, kind: 'propulsante', stage: st }]; }
    if (!this.liq) return []; const s = this.liq, h = this.burn!;
    return ([['oxidante', s.ox, h.mox], ['combustible', s.fu, h.mfu]] as const).map(([n, tk, y]) => { const i = this.items.find(i => i.name.startsWith('Depósito ' + n))!, m = interp(h.t, y, t), l = Math.max(.002, i.len * .88 * m / tk.m); return { name: n, m, x: i.x + i.len / 2 - l / 2, len: l, dia: tk.dia * .98, kind: 'propulsante' as const, stage: st }; });
  }
  thrust(t: number, pa: number): number {
    if (t < 0 || t >= this.tEnd) return 0; const q = this.q; if (q.type === 'solido') return interp(q.t, q.F, t); if (q.type === 'grano') { const g = this.gr!, pc = interp(g.t, g.pc, t); if (pc < 1.1 * pa) return 0; const At = interp(g.t, g.At, t), eps = q.eps * g.At[0] / At; return Math.max(0, q.etaN * this.lam * thrustCoef(g.g, eps, pc, pa, interp(g.t, g.M, t)) * pc * At); } if (q.type !== 'liquido') return 0;
    const s = this.liq!, h = this.burn!; if (!this.cfc) { const g = gammaOf(q.prop, q.of, q.pc); this.cfc = { g, Me: machExit(s.eps, g) }; }
    const pc = interp(h.t, h.pc, t); return Math.max(0, q.etaN * this.lam * thrustCoef(this.cfc.g, s.eps, pc, pa, this.cfc.Me) * pc * s.At);
  }
}
/** Ajusta el largo de los fuselajes marcados como automáticos para que carga y motor quepan con `gap` de holgura. */
export function fitLength(d: Design, dt = .15, gap = .05): Design {
  const pa = atmosphere(d.launch.alt, d.launch.dT).p; if (d.body.auto) { const m = new Motor(d.prop, d.tail.len, 0, d.body.dia - 2 * d.body.wall, pa, 0, dt), cargo = d.masses.reduce((a, m) => Math.max(a, m.x + m.len), d.nose.len * .3); d.body.len = Math.max(.05, d.fins.n > 0 ? d.fins.root + d.fins.gap + .02 : 0, cargo + gap - m.front - d.nose.len); }
  const b = d.booster; if (b?.body.auto) { const m = new Motor(b.prop, b.tail.len, 0, b.body.dia - 2 * b.body.wall, pa, 1, dt); b.body.len = Math.max(.05, b.fins.n > 0 ? b.fins.root + b.fins.gap + .02 : 0, .16 + gap - m.front); } return d;
}
const NM = 32;
/** Configuración aerodinámica y de masas constante durante un tramo del vuelo. t es el tiempo desde que empieza la fase. */
export class Phase {
  name: string; aero: Aero; motor: Motor; ign: number; /** Duración hasta separar; Infinity en la última. */ dur: number; engineX: number; len: number; private mm: MassState[] = [];
  constructor(name: string, aero: Aero, motor: Motor, fixed: Item[], ign: number, dur: number) {
    this.name = name; this.aero = aero; this.motor = motor; this.ign = ign; this.dur = dur; this.engineX = motor.engineX; this.len = aero.len;
    for (let i = 0; i <= NM; i++) this.mm.push(combine([...fixed, ...motor.contents(motor.tEnd * i / NM)]));
  }
  get burnEnd() { return this.ign + this.motor.tEnd; }
  thrust(t: number, pa: number) { return this.motor.thrust(t - this.ign, pa); }
  mass(t: number): MassState {
    const T = this.motor.tEnd, u = T > 0 ? Math.min(1, Math.max(0, (t - this.ign) / T)) * NM : 0, i = Math.min(NM - 1, Math.floor(u)), k = u - i, a = this.mm[i], b = this.mm[i + 1], l = (p: number, q: number) => p + (q - p) * k;
    return { m: l(a.m, b.m), cg: l(a.cg, b.cg), Iyy: l(a.Iyy, b.Iyy), Ixx: l(a.Ixx, b.Ixx) };
  }
  margin(t: number, M: number) { return (this.aero.xcp(M) - this.mass(t).cg) / this.aero.g.dref; }
}
export class Vehicle {
  d: Design; items: Item[] = []; phases: Phase[] = []; dry: MassState; upper: Motor; lower?: Motor; len: number; Din: number;
  /** Hueco libre en cada fuselaje [m]; negativo = no cabe. */ fit: number; fitB = 1; xBooster = 0;
  constructor(d: Design, dt = .05) {
    this.d = d; const b = d.booster, R = d.body.dia / 2, end = d.nose.len + d.body.len, rho = (k: string) => MATERIALS[k].rho, pa = atmosphere(d.launch.alt, d.launch.dT).p; this.Din = d.body.dia - 2 * d.body.wall;
    const tube = (name: string, x0: number, len: number, d0: number, d1: number, wall: number, mat: string, stage: number) => { if (len > 0) this.items.push({ name, m: Math.PI * ((d0 + d1) / 2 - wall) * Math.hypot(len, (d0 - d1) / 2) * wall * rho(mat), x: x0 + len / 2, len, dia: Math.max(d0, d1), kind: 'casco', stage }); };
    if (d.nose.len > 0) { let A = 0, X = 0; for (let i = 0; i < 30; i++) { const dx = d.nose.len / 30, r0 = noseRadius(d.nose.shape, i * dx, d.nose.len, R), r1 = noseRadius(d.nose.shape, (i + 1) * dx, d.nose.len, R), s = Math.PI * (r0 + r1) * Math.hypot(dx, r1 - r0); A += s; X += s * (i + .5) * dx; } this.items.push({ name: 'Ojiva', m: A * d.nose.wall * rho(d.nose.mat), x: X / A, len: d.nose.len, dia: 2 * R, kind: 'casco', stage: 0 }); }
    tube('Fuselaje', d.nose.len, d.body.len, 2 * R, 2 * R, d.body.wall, d.body.mat, 0); tube('Cola', end, d.tail.len, 2 * R, d.tail.dia, d.body.wall, d.body.mat, 0);
    const finset = (f: Fins, xEnd: number, r: number, L: number, stage: number): FinSet[] => { if (!(f.n > 0)) return []; const x = xEnd - f.gap - f.root, S = (f.root + f.tip) / 2 * f.span, xc = (f.root * f.root + f.root * f.tip + f.tip * f.tip + f.sweep * (f.root + 2 * f.tip)) / (3 * (f.root + f.tip)); this.items.push({ name: stage ? 'Aletas (1.ª etapa)' : 'Aletas', m: f.n * S * f.thick * (f.section === 'biselada' || f.section === 'perfil' ? .75 : 1) * rho(f.mat), x: x + xc, len: f.root, dia: 2 * (r + f.span / 2), kind: 'aleta', stage }); return [{ f, x, r, after: Math.max(0, L - x - f.root) }]; };
    const segs: Seg[] = [{ len: d.body.len, d0: 2 * R, d1: 2 * R }], tail: Seg[] = d.tail.len > 0 ? [{ len: d.tail.len, d0: 2 * R, d1: d.tail.dia }] : [], Lu = end + d.tail.len;
    const fu = finset(d.fins, end, R, Lu, 0); for (const m of d.masses) this.items.push({ name: m.name, m: m.mass, x: m.x + m.len / 2, len: m.len, dia: this.Din, kind: 'carga', stage: 0 });
    const up = this.upper = new Motor(d.prop, Lu, end, this.Din, pa, 0, dt); this.items.push(...up.items);
    const cargo = d.masses.reduce((a, m) => Math.max(a, m.x + m.len), d.nose.len * .3); this.fit = up.front - cargo;
    const upItems = this.items.slice(), aeroU = new Aero(geometry(d.nose.shape, d.nose.len, [...segs, ...tail], fu, d.rough)); aeroU.misc = d.misc ?? MISC; this.len = Lu;
    if (b) {
      const x0 = this.xBooster = end + b.inter, xe = x0 + b.body.len, L = xe + b.tail.len, din = b.body.dia - 2 * b.body.wall; tube('Interetapa', end, b.inter, 2 * R, b.body.dia, b.body.wall, b.body.mat, 1); tube('Fuselaje (1.ª etapa)', x0, b.body.len, b.body.dia, b.body.dia, b.body.wall, b.body.mat, 1); tube('Cola (1.ª etapa)', xe, b.tail.len, b.body.dia, b.tail.dia, b.body.wall, b.body.mat, 1);
      const fb = finset(b.fins, xe, b.body.dia / 2, L, 1), lo = this.lower = new Motor(b.prop, L, xe, din, pa, 1, dt); this.items.push(...lo.items, { name: 'Recuperación y separación (1.ª etapa)', m: b.extra, x: x0 + .08, len: .16, dia: din, kind: 'carga', stage: 1 });
      this.fitB = lo.front - (x0 + .16); this.len = L; const aeroF = new Aero(geometry(d.nose.shape, d.nose.len, [...segs, { len: b.inter, d0: 2 * R, d1: b.body.dia }, { len: b.body.len, d0: b.body.dia, d1: b.body.dia }, ...(b.tail.len > 0 ? [{ len: b.tail.len, d0: b.body.dia, d1: b.tail.dia }] : [])], [...fu.map(q => ({ ...q, after: L - q.x - q.f.root })), ...fb], d.rough)); aeroF.misc = aeroU.misc;
      this.phases.push(new Phase('1.ª etapa', aeroF, lo, [...this.items, ...up.contents(0)], 0, lo.tEnd + b.sepDelay));
      this.phases.push(new Phase('2.ª etapa', aeroU, up, upItems, b.ignDelay, Infinity));
    } else this.phases.push(new Phase('Vuelo', aeroU, up, upItems, 0, Infinity));
    this.dry = combine(upItems);
  }
  get aero() { return this.phases[0].aero; }
  /** Hueco radial entre motor y tubo [m] (mínimo entre etapas). */ get motorGap() { let c = (this.Din - this.upper.dia) / 2; if (this.lower) { const b = this.d.booster!; c = Math.min(c, (b.body.dia - 2 * b.body.wall - this.lower.dia) / 2); } return c; }
  /** Masa total al despegue. */ get m0() { return this.phases[0].mass(0).m; }
  get Itot() { return this.upper.Itot + (this.lower?.Itot ?? 0); }
  get motors() { return this.lower ? [this.lower, this.upper] : [this.upper]; }
  /** Holgura radial mínima de las cargas con diámetro propio [m]; negativa = no caben en la ojiva. */
  clearance(): number { const d = this.d; let c = 1; for (const m of d.masses) if (m.dia) c = Math.min(c, (m.x < d.nose.len ? noseRadius(d.nose.shape, m.x, d.nose.len, d.body.dia / 2) - d.nose.wall : this.Din / 2) - m.dia / 2); return c; }
  /** Caída de presión en el inyector al arrancar, relativa a pc (mínima entre etapas). Por debajo de ~0.15 hay riesgo de inestabilidad. */
  injectorDrop(): number { return Math.min(1, ...this.motors.map(m => m.liq ? Math.min(m.liq.ox.p, m.liq.fu.p) * (1 - .3 * m.liq.prop.dpLine) / m.liq.prop.pc - 1 : 1)); }
}
