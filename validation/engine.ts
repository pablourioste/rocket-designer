/** Compara la tobera simplificada con CEA (equilibrio desplazado) y el N2O con CoolProp (validation/data/n2o.json). */
import { CEA, cstar, gammaOf, thrustCoef, n2o } from '../src/core/liquid.ts';
import { existsSync, readFileSync } from 'node:fs';
export function runEngine() {
  const r: any = { isp: [], n2o: [] };
  for (const [k, t] of Object.entries(CEA) as any) for (const [of, pc, eps, isp, , eps8, vac8] of t.check) {
    const c = cstar(k, of, pc * 1e5), g = gammaOf(k, of, pc * 1e5);
    r.isp.push([k, of, isp / 9.80665, c * thrustCoef(g, eps, pc * 1e5, 101325) / 9.80665, vac8 / 9.80665, c * thrustCoef(g, eps8, pc * 1e5, 0) / 9.80665]);
  }
  const f = 'validation/data/n2o.json';
  if (existsSync(f)) for (const [T, p, rl, rv, hfg] of JSON.parse(readFileSync(f, 'utf8'))) { const a = n2o(T); r.n2o.push([T, a.p / p - 1, a.rl / rl - 1, a.rv / rv - 1, (a.hv - a.hl) / hfg - 1]); }
  return r;
}
if (process.argv[1]?.endsWith('engine.ts')) {
  const r = runEngine(); let w = 0, wv = 0, s = 0, n = 0;
  for (const x of r.isp) { const e = x[3] / x[2] - 1, v = x[5] / x[4] - 1; w = Math.max(w, Math.abs(e)); wv = Math.max(wv, Math.abs(v)); s += e; n++; }
  console.log('Isp nivel del mar: peor', (100 * w).toFixed(2) + '%', 'sesgo', (100 * s / n).toFixed(2) + '%', ' vacío ε=8 peor', (100 * wv).toFixed(2) + '%');
  for (const x of r.n2o) console.log(x.map((y: number, i: number) => i ? (100 * y).toFixed(2) + '%' : y).join('  '));
}
