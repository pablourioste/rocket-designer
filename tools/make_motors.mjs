/** Compila src/data/motors.json a partir de thrustcurve-db (npm, licencia ISC), que reúne los datos públicos de ThrustCurve.org. */
import { readFileSync, writeFileSync } from 'node:fs';
const read = f => JSON.parse(readFileSync('node_modules/thrustcurve-db/' + f, 'utf8')), all = read('thrustcurve-db.json'), ver = read('package.json').version, out = [];
/** Quita los puntos que menos área aportan hasta dejar n. */
const simplify = (P, n = 18) => { while (P.length > n) { let k = 1, best = Infinity; for (let i = 1; i < P.length - 1; i++) { const [a, b, c] = [P[i - 1], P[i], P[i + 1]], e = Math.abs((b[1] - a[1] - (c[1] - a[1]) * (b[0] - a[0]) / ((c[0] - a[0]) || 1)) * (c[0] - a[0])); if (e < best) { best = e; k = i; } } P.splice(k, 1); } return P; };
for (const m of all) {
  if (!m.samples || !(m.propWeightG > 0) || !(m.totalWeightG > m.propWeightG) || !(m.length > 0) || !(m.diameter > 0)) continue;
  const P = []; for (const [t, F] of typeof m.samples === 'string' ? JSON.parse(m.samples) : m.samples) if (!P.length || t > P[P.length - 1][0]) P.push([t, Math.max(0, F)]); if (P.length < 3) continue; if (P[0][0] > 0) P.unshift([0, 0]); if (P[P.length - 1][1] > 0) P.push([P[P.length - 1][0] + .01, 0]);
  let I = 0; for (let i = 1; i < P.length; i++) I += (P[i][1] + P[i - 1][1]) / 2 * (P[i][0] - P[i - 1][0]); if (Math.abs(I / (m.totImpulseNs || I) - 1) > .1) continue; // curva incoherente con el impulso certificado
  const Q = simplify(P); out.push([m.motorId, m.manufacturerAbbrev ?? m.manufacturer, m.designation, m.impulseClass, m.diameter, m.length, +m.totalWeightG.toFixed(1), +m.propWeightG.toFixed(1), +(m.totImpulseNs ?? I).toFixed(1), Q.map(p => +p[0].toFixed(3)), Q.map(p => +p[1].toFixed(1))]);
}
out.sort((a, b) => a[8] - b[8]); writeFileSync('src/data/motors.json', JSON.stringify({ fuente: `ThrustCurve.org, a través de thrustcurve-db ${ver} (npm, ISC)`, campos: ['id', 'fabricante', 'nombre', 'clase', 'diam_mm', 'largo_mm', 'masa_g', 'prop_g', 'impulso_Ns', 't', 'F'], motores: out })); console.log(out.length, 'motores de', all.length);
