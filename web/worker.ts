/** Todo lo pesado corre aquí. La página abre varios de estos hilos y reparte cada generación del optimizador entre ellos. */
import * as T from '../src/index.ts';
let motors: T.SolidProp[] = [], f: ((x: number[]) => T.Score) | null = null;
const post = (m: unknown) => (self as unknown as { postMessage(m: unknown): void }).postMessage(m);
const H: Record<string, (a: any) => unknown> = {
  motors: a => { motors = (a as T.MotorRow[]).map(T.toSolid); return a.length; },
  setup: (P: T.Problem) => { f = T.makeEval(P); return 1; },
  batch: (xs: number[][]) => xs.map(f!),
  six: ({ d }) => { const V = new T.Vehicle(d), r = T.fly(V, { dt: .01, every: 4 }); return r; },
  advice: ({ d, cons, target }) => { let needs: unknown[] = []; try { const V = new T.Vehicle(d); needs = T.feedNeeds(V).map(({ ok: _, ...n }) => n); } catch { /* diseño a medias */ } return { advice: T.advise(d, cons, target), needs }; },
  autofix: ({ d, cons, target }) => T.autofix(d, cons, target),
  find: ({ d, target, cons, stage }) => T.findMotors(d, motors, target, cons, stage),
  mc: ({ d, disp, n, from, to, seed, fail }) => { const V = new T.Vehicle(d), K = new T.Kernel(V), P = T.draws(n, disp, seed).slice(from, to), W = T.OUT.length, o = new Float64Array(P.length * W); P.forEach((p, i) => o.set(K.fly(fail ? { ...p, fail } : p), i * W)); return { o, P }; },
  guide: ({ d, spec, only }) => T.guide(d, spec, 3, only),
  loads: ({ d, ser, sum, Ts, gust, fs, tvc }) => T.loadStudy(new T.Vehicle(d), ser, sum, Ts, gust, fs, tvc),
  sens: ({ d, ids, ms }) => T.sensitivity(d, ids, ms),
  tvc: ({ d, m, A }) => { const s = T.study(d, m, A); return s; },
  nozzle: ({ d, stage, crit }) => T.nozzleStudy(d, stage, crit),
};
self.onmessage = (e: MessageEvent) => { const { id, cmd, a } = e.data; try { post({ id, ok: H[cmd](a) }); } catch (x) { post({ id, err: String((x as Error)?.message ?? x) }); } };
