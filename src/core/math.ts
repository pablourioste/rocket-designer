/** Utilidades numéricas pequeñas, sin dependencias. */
export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export const smooth = (x: number, a: number, b: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Interpolación lineal en xs creciente, con extremos fijos. */
export function interp(xs: ArrayLike<number>, ys: ArrayLike<number>, x: number): number {
  const n = xs.length;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let a = 0, b = n - 1;
  while (b - a > 1) { const m = (a + b) >> 1; if (xs[m] <= x) a = m; else b = m; }
  return ys[a] + (ys[b] - ys[a]) * (x - xs[a]) / (xs[b] - xs[a]);
}
/** Interpolación bilineal; z[i][j] con x[i], y[j]. */
export function interp2(xs: number[], ys: number[], z: number[][], x: number, y: number): number {
  let i = 0; while (i < xs.length - 2 && xs[i + 1] < x) i++;
  const t = clamp((x - xs[i]) / (xs[i + 1] - xs[i]), 0, 1);
  return interp(ys, z[i], y) * (1 - t) + interp(ys, z[i + 1], y) * t;
}
export function bisect(f: (x: number) => number, a: number, b: number, n = 60): number {
  let fa = f(a);
  for (let i = 0; i < n; i++) { const m = (a + b) / 2, fm = f(m); if ((fa < 0) === (fm < 0)) { a = m; fa = fm; } else b = m; }
  return (a + b) / 2;
}
/** Generador reproducible (mulberry32) y normal estándar. */
export function rng(seed: number) {
  let s = seed >>> 0;
  const u = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const n = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  return { u, n };
}
