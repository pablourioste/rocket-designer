/**
 * Primer modo de flexión del fuselaje como viga libre-libre (Stodola con los modos rígidos eliminados) y su efecto en el lazo del TVC.
 * La rigidez es la del tubo solo: no cuenta el motor ni la holgura de los acoples, así que conviene medirla antes de fiarse.
 */
import { itemsAt } from './loads.ts';
import { MATERIALS } from './types.ts';
import type { Vehicle } from './vehicle.ts';
export interface Mode { /** Frecuencia [Hz]. */ f: number; x: number[]; /** Forma normalizada con la masa (∫m·φ² = 1). */ phi: number[]; slope: number[] }
const N = 120;
/** Modo de una viga dada por celdas de largo dx, con masa m [kg por celda] y rigidez EI [N·m²]. */
export function firstMode(dx: number, m: ArrayLike<number>, EI: ArrayLike<number>): Mode {
  const n = m.length, x = Array.from({ length: n }, (_, i) => (i + .5) * dx); let M0 = 0, M1 = 0, M2 = 0; for (let i = 0; i < n; i++) { M0 += m[i]; M1 += m[i] * x[i]; } const cg = M1 / M0; for (let i = 0; i < n; i++) M2 += m[i] * (x[i] - cg) ** 2;
  const clean = (y: Float64Array) => { let a = 0, b = 0; for (let i = 0; i < n; i++) { a += m[i] * y[i]; b += m[i] * y[i] * (x[i] - cg); } a /= M0; b /= M2; for (let i = 0; i < n; i++) y[i] -= a + b * (x[i] - cg); let s = 0; for (let i = 0; i < n; i++) s += m[i] * y[i] * y[i]; s = Math.sqrt(s) || 1; for (let i = 0; i < n; i++) y[i] /= s; return [s, b / s]; };
  let y = Float64Array.from(x, v => ((v - x[0]) / (x[n - 1] - x[0]) - .5) ** 2), sl = new Float64Array(n), w2 = 0; clean(y);
  for (let k = 0; k < 60; k++) { const z = new Float64Array(n), s = new Float64Array(n); let V = 0, B = 0, th = 0, d = 0; for (let i = 0; i < n; i++) { const V1 = V + m[i] * y[i], Bm = B + (V + (V1 - V) / 4) * dx / 2; B += (V + V1) / 2 * dx; V = V1; const kp = Bm / EI[i]; z[i] = d + th * dx / 2 + kp * dx * dx / 8; s[i] = th + kp * dx / 2; d += th * dx + kp * dx * dx / 2; th += kp * dx; } const [q, b] = clean(z), old = w2; w2 = 1 / q; for (let i = 0; i < n; i++) sl[i] = s[i] / q - b; y = z; if (Math.abs(w2 - old) < 1e-9 * w2) break; }
  const sg = y[n - 1] < 0 ? -1 : 1; return { f: Math.sqrt(w2) / (2 * Math.PI), x, phi: Array.from(y, v => v * sg), slope: Array.from(sl, v => v * sg) };
}
/** Primer modo en una fase y un instante. */
export function bending(V: Vehicle, ip: number, tp: number): Mode {
  const d = V.d, b = d.booster, ph = V.phases[ip], L = ph.len, dx = L / N, m = new Float64Array(N), EI = new Float64Array(N), e = d.nose.len + d.body.len, r = ph.aero.g.r; for (const i of itemsAt(V, ip, tp)) { if (!(i.m > 0)) continue; const x0 = Math.max(0, Math.min(L - dx, i.x - i.len / 2)), x1 = Math.min(L, Math.max(x0 + dx * .5, i.x + i.len / 2)); for (let k = Math.floor(x0 / dx); k <= Math.min(N - 1, Math.floor((x1 - 1e-12) / dx)); k++) m[k] += i.m * (Math.min(x1, (k + 1) * dx) - Math.max(x0, k * dx)) / (x1 - x0); }
  for (let k = 0; k < N; k++) { const x = (k + .5) * dx, [t, mat] = x < d.nose.len ? [d.nose.wall, d.nose.mat] : b && ip === 0 && x > e ? [b.body.wall, b.body.mat] : [d.body.wall, d.body.mat], R = Math.max(r(x), .2 * d.body.dia / 2); EI[k] = MATERIALS[mat].E * Math.PI * R ** 3 * t; m[k] = Math.max(m[k], 1e-4); } return firstMode(dx, m, EI);
}
const at = (M: Mode, y: number[], x: number) => { const n = M.x.length, dx = M.x[1] - M.x[0], u = Math.max(0, Math.min(n - 1.001, x / dx - .5)), i = Math.floor(u); return y[i] + (y[i + 1] - y[i]) * (u - i); };
export const shapeAt = (M: Mode, x: number) => at(M, M.phi, x);
export const slopeAt = (M: Mode, x: number) => at(M, M.slope, x);
export interface Filter { kind: 'ninguno' | 'muesca' | 'pasobajo'; /** Frecuencia [Hz]. */ f: number }
/** Respuesta del filtro en ω: [re, im]. La muesca es ancha para que siga sirviendo si la frecuencia real cambia. */
export function filterAt(F: Filter | undefined, w: number): [number, number] { if (!F || F.kind === 'ninguno' || !(F.f > 0)) return [1, 0]; const u = w / (2 * Math.PI * F.f), a = 1 - u * u; if (F.kind === 'pasobajo') { const i = 1.4142 * u, D = a * a + i * i; return [a / D, -i / D]; } const n = .2 * u, i = 1.4 * u, D = a * a + i * i; return [(a * a + n * i) / D, (n * a - a * i) / D]; }
/** Retraso equivalente a baja frecuencia [s]. */
export const filterLag = (F?: Filter) => !F || F.kind === 'ninguno' || !(F.f > 0) ? 0 : (F.kind === 'pasobajo' ? 1.4142 : 1.2) / (2 * Math.PI * F.f);
export interface FlexLoop { stable: boolean; /** Ganancia del lazo en la resonancia [dB]. */ peak: number }
/**
 * Estabilidad con el modo flexible: g = T·φ(tobera)·φ'(sensor). El lazo rígido ya es estable, así que basta con ver si 1 + L da
 * alguna vuelta de más al origen que 1 + L rígido cuando se recorre la frecuencia (criterio de Nyquist aplicado al cociente).
 */
export function flexLoop(a: number, b: number, c: number, kp: number, kd: number, ka: number, tau: number, T: number, wf: number, g: number, zf = .01, F?: Filter): FlexLoop {
  const L = (w: number, flex: boolean): [number, number] => { const dr = -w * w - a, di = c * w, D = dr * dr + di * di; let xr = b * dr / D, xi = -b * di / D; if (flex) { const fr = wf * wf - w * w, fi = 2 * zf * wf * w, E = fr * fr + fi * fi; xr += g * fr / E; xi -= g * fi / E; } const [q, r] = filterAt(flex ? F : undefined, w), kr = kp * q - kd * w * r, ki = kp * r + kd * w * q; let nr = xr * kr - xi * ki + ka, ni = xr * ki + xi * kr; const m = 1 / Math.hypot(1, tau * w), ph = -Math.atan(tau * w) - w * T, cr = m * Math.cos(ph), ci = m * Math.sin(ph); return [nr * cr - ni * ci, nr * ci + ni * cr]; };
  const W: number[] = []; for (let i = 0; i <= 500; i++) W.push(10 ** (-1.5 + 5 * i / 500)); for (let i = -500; i <= 500; i++) W.push(wf * (1 + .4 * Math.sign(i) * (Math.abs(i) / 500) ** 2)); W.sort((p, q) => p - q); let turn = 0, last = NaN, peak = -300;
  for (const w of W) { const [r, i] = L(w, true), [r0, i0] = L(w, false), ph = Math.atan2(i, 1 + r) - Math.atan2(i0, 1 + r0); if (!Number.isNaN(last)) { let d = ph - last; d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); turn += d; } last = ph; if (Math.abs(w / wf - 1) < .15) peak = Math.max(peak, 20 * Math.log10(Math.hypot(r, i))); }
  return { stable: Math.abs(turn) < Math.PI, peak };
}
