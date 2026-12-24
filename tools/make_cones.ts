/** Resuelve Taylor-Maccoll y escribe src/data/cones.json. Uso: node tools/make_cones.ts */
import { writeFileSync } from 'node:fs';
const g = 1.4;
/** Dado M y ángulo de onda b: semiángulo de cono, Cp y Mach en superficie. */
export function shock(M: number, b: number) {
  const s = M * Math.sin(b), d = Math.atan(2 / Math.tan(b) * (s * s - 1) / (M * M * (g + Math.cos(2 * b)) + 2));
  const m2n = Math.sqrt((1 + .2 * s * s) / (g * s * s - .2)), M2 = m2n / Math.sin(b - d);
  const p2 = 1 + 2 * g / (g + 1) * (s * s - 1);
  const V = 1 / Math.sqrt(1 + 2 / ((g - 1) * M2 * M2));
  let th = b, vr = V * Math.cos(b - d), vt = -V * Math.sin(b - d);
  const f = (t: number, r: number, w: number) => { const k = (g - 1) / 2 * (1 - r * r - w * w); return (w * w * r - k * (2 * r + w / Math.tan(t))) / (k - w * w); };
  const h = -b / 1500;
  while (th > 1e-4) {
    const k1 = f(th, vr, vt), k2 = f(th + h / 2, vr + h / 2 * vt, vt + h / 2 * k1), k3 = f(th + h / 2, vr + h / 2 * (vt + h / 2 * k1), vt + h / 2 * k2), k4 = f(th + h, vr + h * (vt + h / 2 * k2), vt + h * k3);
    const nr = vr + h * vt + h * h / 6 * (k1 + k2 + k3), nt = vt + h / 6 * (k1 + 2 * k2 + 2 * k3 + k4);
    if (nt >= 0) { const q = vt / (vt - nt); th += h * q; vr += (nr - vr) * q; break; }
    th += h; vr = nr; vt = nt;
  }
  const ms = Math.sqrt(2 / (g - 1) * vr * vr / (1 - vr * vr));
  const pc = p2 * ((1 + .2 * M2 * M2) / (1 + .2 * ms * ms)) ** 3.5;
  return { th, cp: (pc - 1) / (.7 * M * M), ms };
}
if (process.argv[1]?.endsWith('make_cones.ts')) {
  const M = [1.05, 1.1, 1.15, 1.2, 1.3, 1.4, 1.5, 1.75, 2, 2.5, 3, 3.5, 4, 5, 6, 8, 10], th = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16, 18, 20, 23, 26, 30, 34, 38, 42, 46, 50, 54].map(d => d * Math.PI / 180);
  const cp: (number | null)[][] = [], ms: (number | null)[][] = [], det: number[] = [];
  for (const m of M) {
    const mu = Math.asin(1 / m), n = 500, S = Array.from({ length: n }, (_, i) => shock(m, mu + 1e-5 + (Math.PI / 2 - mu - 2e-3) * ((i + 1) / n) ** 1.5));
    let k = 0; while (k < n - 1 && S[k + 1].th > S[k].th) k++;
    det.push(+S[k].th.toFixed(5));
    const at = (t: number, q: 'cp' | 'ms') => { if (t === 0) return q === 'cp' ? 0 : m; if (t > S[k].th) return null; let i = 0; while (S[i].th < t) i++; if (!i) return q === 'cp' ? S[0].cp * t / S[0].th : S[0].ms; const a = S[i - 1], b = S[i]; return +(a[q] + (b[q] - a[q]) * (t - a.th) / (b.th - a.th)).toFixed(5); };
    cp.push(th.map(t => at(t, 'cp'))); ms.push(th.map(t => at(t, 'ms')));
  }
  writeFileSync('src/data/cones.json', JSON.stringify({ M, th: th.map(t => +t.toFixed(6)), cp, ms, det }));
  const s = cp[M.indexOf(2)]; console.log('M2 cono 10º cp', s[9], 'det', det[M.indexOf(2)] * 57.3);
}
