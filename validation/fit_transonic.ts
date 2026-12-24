/** Barrido de los coeficientes TR de aero.ts y error al predecir una fuente ajustando solo con las demás. Uso: node validation/fit_transonic.ts */
import { TR } from '../src/core/aero.ts';
import { run, type Row } from './aero_wt.ts';
import { vueloLibre, CASOS } from './free_flight.ts';
const TUNEL = ['Cd Arcas sin aletas', 'Cd A53D02', 'Cd Blue Scout', 'Cd RM-10 (vuelo)', 'Cd L8A05 (vuelo)'], F = ['L9I30', 'L53I01', 'R-100', 'los 5 modelos anteriores'];
const e2 = (r: Row[]) => { const q = r.filter(p => p[0] >= .8 && p[0] < 1.75); return [q.reduce((a, p) => a + (100 * (p[2] / p[1] - 1)) ** 2, 0), q.length]; };
/** Suma de cuadrados y número de puntos de cada fuente. */
const ev = () => { const S = F.map(() => [0, 0]), add = (i: number, r: Row[]) => { const [a, n] = e2(r); S[i][0] += a; S[i][1] += n; }; for (const [k, r] of Object.entries(vueloLibre())) add(F.indexOf((CASOS[k] as unknown as { fuente: string }).fuente), r); const O = run(); for (const k of TUNEL) add(3, O[k]); return S; };
const rms = (S: number[][], no = -1) => { let a = 0, n = 0; S.forEach((s, i) => { if (i !== no) { a += s[0]; n += s[1]; } }); return Math.sqrt(a / n); };
const G: { S: number[][]; p: Record<string, number> }[] = [];
for (const amp of [.6, .8, 1]) for (const tl of [.55, .6, .65, .7, .75]) for (const ns of [.25, .3, .35, .4]) for (const ts of [.35, .5, .65]) { const p = { amp, tl, ns, ts }; Object.assign(TR, p); G.push({ S: ev(), p }); }
G.sort((a, b) => rms(a.S) - rms(b.S)); for (const g of G.slice(0, 6)) console.log(rms(g.S).toFixed(1) + ' %', JSON.stringify(g.p), g.S.map(s => Math.sqrt(s[0] / s[1]).toFixed(1)).join(' '));
F.forEach((f, i) => { const b = G.reduce((a, g) => rms(g.S, i) < rms(a.S, i) ? g : a); console.log(`sin ver ${f}:`.padEnd(38), Math.sqrt(b.S[i][0] / b.S[i][1]).toFixed(1) + ' %', JSON.stringify(b.p)); });
