/** Inyector de N2O: flujo crítico contra CoolProp y coeficiente de descarga que piden los ensayos publicados. Uso: node validation/n2o_iny.ts */
import { readFileSync } from 'node:fs';
import { n2o, n2oCrit, n2oFlux } from '../src/core/liquid.ts';
/** [T, G crítico de CoolProp, presión crítica] con entrada de líquido saturado. */
export const CRIT: [number, number, number][] = JSON.parse(readFileSync(new URL('./data/n2o_critico.json', import.meta.url), 'utf8'));
/** Waxman et al., NTRS 20190001326, inyector 3, 280 K, 4,96 MPa: a 2,28 MPa de caída el Cd aparente (líquido) baja de 0,77 a 0,6. */
export const WAXMAN = () => { const T = 280, p1 = 4.96e6, dp = 2.28e6; return { sim: n2oFlux(T, p1, p1 - dp) / Math.sqrt(2 * n2o(T).rl * dp), med: .6 / .77 }; };
/** Aerospace 2021, 8(11), 317, inyector 1 (1,5 mm, L/D 2,7), 45 bar de entrada, 17 bar de caída: 45,4 ± 5 g/s. */
export const VARSOVIA = () => { const A = Math.PI * .0015 ** 2 / 4; let T = 288; for (let i = 0; i < 40; i++) T += (4.5e6 - n2o(T).p) / 1.05e5; return .0454 / (A * n2oFlux(T, 4.5e6, 2.8e6)); };
if (process.argv[1]?.endsWith('n2o_iny.ts')) { for (const [T, G, p] of CRIT) { const c = n2oCrit(T); console.log(T, 'G', G.toFixed(0), c.G.toFixed(0), `${(100 * (c.G / G - 1)).toFixed(1)} %`, 'p crítica [bar]', (p / 1e5).toFixed(1), (c.p / 1e5).toFixed(1)); } const w = WAXMAN(); console.log('Waxman: caudal real / líquido', w.med.toFixed(3), 'modelo', w.sim.toFixed(3), '\nVarsovia: Cd necesario', VARSOVIA().toFixed(2)); }
