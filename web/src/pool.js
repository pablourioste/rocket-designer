/** Hilos y optimización repartida. */
import * as T from '../../src/index.ts';
export const NT = Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
let W = [], rows = null, seq = 0; const wait = new Map();
function spawn() { const w = new Worker('worker.js'); w.onmessage = e => { const { id, ok, err } = e.data, q = wait.get(id); if (!q) return; wait.delete(id); err ? q.no(new Error(err)) : q.yes(ok); }; w.ask = (cmd, a) => new Promise((yes, no) => { const id = ++seq; wait.set(id, { yes, no }); w.postMessage({ id, cmd, a }); }); w.onerror = () => { for (const q of wait.values()) q.no(new Error('El simulador no ha podido arrancar en este navegador')); wait.clear(); }; if (rows) w.ask('motors', rows); return w; }
const at = i => W[i] ??= spawn();
/** El hilo 0 atiende a la interfaz; el resto, a los cálculos largos. */
export const ask = (cmd, a) => at(0).ask(cmd, a), askAt = (i, cmd, a) => at(i).ask(cmd, a);
export const setMotors = r => { rows = r; for (const w of W) w?.ask('motors', r); };
export class Job { stopped = false; stop() { this.stopped = true; } }
export async function optimize(P, o, job, onGen) {
  P = { ...P, ref: P.ref ?? T.refs(P) }; const ws = Array.from({ length: NT }, (_, i) => at(i + 1)); await Promise.all(ws.map(w => w.ask('setup', P)));
  const x0 = T.encode(P), G = T.cma(x0, { seed: (Math.random() * 1e6) | 0, steps: T.steps(P), lambda: 2 * NT, ...o }); let s = G.next(), last = 0;
  while (!s.done && !job.stopped) { const xs = s.value.xs, k = Math.min(NT, xs.length), parts = Array.from({ length: k }, (_, i) => xs.filter((_, j) => j % k === i)), r = await Promise.all(parts.map((p, i) => ws[i].ask('batch', p))), out = xs.map((_, j) => r[j % k][Math.floor(j / k)]), best = s.value.best; if (performance.now() - last > 120) { last = performance.now(); onGen?.(best); } s = G.next(out); if (!s.done && job.stopped) return T.finish(P, s.value.best); }
  return T.finish(P, s.done ? s.value : s.value.best);
}
/** Diseña desde la misión, con una o dos etapas, y compara. */
export async function mission(m, rowsS, job, onStep) {
  const list = m.stages ? [m.stages] : m.target < 2500 ? [1] : [1, 2], all = [], budget = 1500; for (const st of list) { const g = T.plan(m, st, rowsS, budget); let x = g.next(); while (!x.done) { if (job.stopped) return null; const t = x.value; onStep(t.label, 0, t.budget); x = g.next(await optimize(t.P, { budget: t.budget, sigma: t.sigma }, job, b => onStep(t.label, b.evals, t.budget, t.P, b.x))); } all.push(x.value); } return { ...T.choose(all), all };
}
/** Tras un fallo: quita uno a uno los límites que no se cumplen y busca el valor que sí se puede alcanzar con todo lo demás. */
export async function relax(P, r, budget, job, onStep) {
  const F = T.failing(r.ev, P.spec.cons).slice(0, 4), out = []; for (let i = 0; i < F.length && !job.stopped; i++) { const f = F[i]; onStep(f, i, F.length); const q = await optimize(T.without(P, f, r.design), { budget, sigma: .15 }, job).catch(() => null); const S = [r.design, ...(q && q.ev.viol <= 5e-3 ? [q.design] : [])].filter(d => T.restOk(d, P, f)).map(d => ({ d, v: T.reached(d, P, f) })).sort((a, b) => f.side === 'min' ? b.v - a.v : a.v - b.v); if (!S.length) { out.push({ f, ok: false }); continue; } const { v, d } = S[0], full = f.side === 'min' ? v >= f.c.min - 1e-9 : v <= f.c.max + 1e-9; out.push({ f, ok: true, v, full, design: d }); if (full) break; } return out;
}
export async function monteCarlo(d, disp, n, seed = 99, fail = false) { const k = NT, r = await Promise.all(Array.from({ length: k }, (_, i) => askAt(i + 1, 'mc', { d, disp, n, seed, fail, from: Math.floor(n * i / k), to: Math.floor(n * (i + 1) / k) }))), w = T.OUT.length, runs = [], P = []; for (const q of r) { for (let i = 0; i < q.o.length / w; i++) runs.push(q.o.subarray(i * w, (i + 1) * w)); P.push(...q.P); } return { runs, P }; }
/** Abanico de alturas de unos cientos de vuelos, para dibujar sus percentiles. */
export async function fan(d, disp, n, Z, fail = false) { const k = NT, r = await Promise.all(Array.from({ length: k }, (_, i) => askAt(i + 1, 'fan', { d, disp, n, seed: 7, fail, Z, from: Math.floor(n * i / k), to: Math.floor(n * (i + 1) / k) }))); return r.flat(); }
/** Los mapas van en dos hilos aparte, para no esperar a los cálculos. */
let mt = 0; export const tile = a => askAt(NT + 1 + (mt++ % 2), 'tile', a);
