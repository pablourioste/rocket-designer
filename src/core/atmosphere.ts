/** Atmósfera estándar US 1976 hasta 86 km; por encima, caída exponencial. */
const H = [0, 11000, 20000, 32000, 47000, 51000, 71000, 84852], L = [-0.0065, 0, 0.001, 0.0028, 0, -0.0028, -0.002];
const G0 = 9.80665, R = 287.0529, RE = 6356766;
const Tb = [288.15], Pb = [101325];
for (let i = 0; i < 7; i++) {
  const dh = H[i + 1] - H[i], T2 = Tb[i] + L[i] * dh;
  Tb.push(T2);
  Pb.push(L[i] ? Pb[i] * (Tb[i] / T2) ** (G0 / (R * L[i])) : Pb[i] * Math.exp(-G0 * dh / (R * Tb[i])));
}
export interface Air { T: number; p: number; rho: number; a: number; mu: number }
export function atmosphere(z: number, dT = 0): Air {
  const h = RE * z / (RE + z);
  let i = 0; while (i < 6 && h > H[i + 1]) i++;
  let T: number, p: number;
  if (h > H[7]) { T = Tb[7]; p = Pb[7] * Math.exp(-G0 * (h - H[7]) / (R * T)); }
  else { const dh = h - H[i]; T = Tb[i] + L[i] * dh; p = L[i] ? Pb[i] * (Tb[i] / T) ** (G0 / (R * L[i])) : Pb[i] * Math.exp(-G0 * dh / (R * Tb[i])); }
  T += dT;
  return { T, p, rho: p / (R * T), a: Math.sqrt(1.4 * R * T), mu: 1.458e-6 * T ** 1.5 / (T + 110.4) };
}
export const gravity = (z: number) => G0 * (RE / (RE + z)) ** 2;
