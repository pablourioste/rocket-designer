/** Todo lo pesado corre aquí. La página abre varios de estos hilos y reparte cada generación del optimizador entre ellos. */
import * as T from '../src/index.ts';
// @ts-expect-error módulo en JavaScript
import { tile } from './src/mvt.js';
let motors: T.SolidProp[] = [], f: ((x: number[]) => T.Score) | null = null;
const post = (m: unknown, t: Transferable[] = []) => (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(m, t);
const H: Record<string, (a: any) => unknown> = {
  motors: a => { motors = (a as T.MotorRow[]).map(T.toSolid); return a.length; },
  setup: (P: T.Problem) => { f = T.makeEval(P); return 1; },
  batch: (xs: number[][]) => xs.map(f!),
  six: ({ d }) => { const V = new T.Vehicle(d), r = T.fly(V, { dt: .01, every: 4 }); return r; },
  advice: ({ d, cons, target }) => { let needs: unknown[] = []; try { const V = new T.Vehicle(d); needs = T.feedNeeds(V).map(({ ok: _, ...n }) => n); } catch { /* diseño a medias */ } return { advice: T.advise(d, cons, target), needs }; },
  autofix: ({ d, cons, target }) => T.autofix(d, cons, target),
  find: ({ d, target, cons, stage }) => T.findMotors(d, motors, target, cons, stage),
  mc: ({ d, disp, n, from, to, seed, fail }) => { const V = new T.Vehicle(d), K = Object.assign(new T.Kernel(V), { bst: true }), P = T.draws(n, disp, seed, d.launch.prof).slice(from, to), W = T.OUT.length, o = new Float64Array(P.length * W); P.forEach((p, i) => o.set(K.fly(fail ? { ...p, fail } : p), i * W)); return { o, P }; },
  guide: ({ d, spec, only }) => T.guide(d, spec, 3, only),
  loads: ({ d, ser, sum, Ts, gust, fs, tvc }) => { const V = new T.Vehicle(d), r = T.loadStudy(V, ser, sum, Ts, gust, fs, tvc), J = d.joints ?? T.sizeJoints(V, r, ser, gust), two = V.phases.length > 1, last = V.phases[V.phases.length - 1]; return { ...r, J, js: T.jointStudy(V, r, ser, gust, J), f1: [T.bending(V, 0, 0).f, T.bending(V, two ? 1 : 0, last.burnEnd).f] }; },
  sizej: ({ d, ls, ser, gust, fs }) => T.sizeJoints(new T.Vehicle(d), ls, ser, gust, fs, d.joints),
  window: ({ d, H, n, disp, lead, fail }) => T.launchWindow(d, H, n, disp, lead, fail),
  fitcd: ({ d, apogee }) => T.fitCd(d, apogee),
  flexfix: ({ d, m, A }) => T.suggestFlex(d, m, A),
  sens: ({ d, ids, ms }) => T.sensitivity(d, ids, ms),
  tvc: ({ d, m, A }) => { const s = T.study(d, m, A); return s; },
  tile: a => tile(a),
  fan: ({ d, disp, n, seed, from, to, fail, Z }) => { const V = new T.Vehicle(d), K = new T.Kernel(V), P = T.draws(n, disp, seed, d.launch.prof).slice(from, to), o: Float32Array[] = []; for (const p of P) { const a = new Float32Array(Z.length).fill(NaN); let j = 0, t0 = 0, z0 = 0; K.fly(fail ? { ...p, fail } : p, q => { while (j < Z.length && Z[j] <= q[0]) { const u = q[0] > t0 ? (Z[j] - t0) / (q[0] - t0) : 1; a[j++] = z0 + (q[1] - z0) * u; } t0 = q[0]; z0 = q[1]; }); while (j < Z.length) a[j++] = z0; o.push(a); } return o; },
  runs: ({ ds }) => ds.map((d: T.Design) => { try { const V = new T.Vehicle(d, .1), K = new T.Kernel(V), tr: number[][] = Array.from({ length: 8 }, () => []); let top = -1; const f = d.prop.type === 'ninguno' ? new Float64Array(T.OUT.length) : Float64Array.from(K.fly(T.P0, q => { if (q[1] < top) return; top = q[1]; [0, 1, 4, 5, 6, 7, 8, 12].forEach((k, i) => tr[i].push(q[k])); })); return { f, tr, m: Object.fromEntries(T.METRICS.map(m => [m.id, m.get(V, f) * m.k])), bad: [...T.physical(V), ...T.limitsOf(V, f, T.CONS)].filter(g => g.g > 1e-6).map(g => g.label) }; } catch (e) { return { err: String((e as Error).message) }; } }),
  fitgrain: ({ q, b, pa }) => T.fitGrain(q, b, pa),
  grid: ({ ds, ms, cons }) => ds.map((d: T.Design) => { try { T.fitLength(d, .1); const V = new T.Vehicle(d, .1), f = Float64Array.from(new T.Kernel(V).fly()); return { m: Object.fromEntries((ms as string[]).map(k => { const m = T.metric(k); return [k, m.get(V, f) * m.k]; })), bad: [...T.physical(V), ...T.limitsOf(V, f, cons)].filter(g => g.g > 1e-6).map(g => g.label) }; } catch { return { err: 1 }; } }),
  nozzle: ({ d, stage, crit }) => T.nozzleStudy(d, stage, crit),
};
self.onmessage = async (e: MessageEvent) => { const { id, cmd, a } = e.data; try { const ok = await H[cmd](a) as { bmp?: Transferable }; post({ id, ok }, ok?.bmp ? [ok.bmp] : []); } catch (x) { post({ id, err: String((x as Error)?.message ?? x) }); } };
