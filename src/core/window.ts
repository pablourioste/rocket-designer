/** Ventana de lanzamiento: vuela el cohete con el viento previsto de cada hora y dice qué horas valen. */
import { IX, Kernel } from './kernel.ts';
import { draws, DISP, type Disp } from './optimize.ts';
import type { Design } from './types.ts';
import { Vehicle } from './vehicle.ts';
import { verdict, type Hour, type Verdict } from './wind.ts';
export interface Slot { time: string; w10: number; d10: number; gust: number; rain: number; cloud: number; day: boolean; /** Ángulo de ataque al salir del raíl [°], percentil 90. */ aoa: number; /** Fracción de caídas fuera de la zona de seguridad. */ out: number; /** Radio que contiene el 95 % de las caídas [m] y centro. */ r95: number; x: number; y: number; apogee: number; v: Verdict }
/** Error de una previsión puntual por componente [m/s]: crece con el plazo. */
export const leadErr = (h: number) => 1.2 + .018 * Math.max(0, h);
export function launchWindow(d0: Design, H: Hour[], n = 40, D: Disp = DISP, lead = 0, fail = false): Slot[] {
  const d = structuredClone(d0), V = new Vehicle(d), R = d.launch.zone ?? 0; return H.map((h, k) => { d.launch.prof = h.prof; V.d.launch.prof = h.prof; const K = new Kernel(V), P = draws(n, { ...D, wloc: leadErr(lead + k) }, 5, h.prof), a: number[] = [], r: number[] = []; let x = 0, y = 0, z = 0; for (const p of P) { const f = K.fly(fail ? { ...p, fail } : p), X = f[IX.xImp], Y = f[IX.yImp]; a.push(f[IX.aoaRail]); r.push(Math.hypot(X, Y)); x += X / n; y += Y / n; z += f[0] / n; } a.sort((p, q) => p - q); r.sort((p, q) => p - q); const out = R > 0 ? r.filter(q => q > R).length / n : 0, s = { time: h.time, w10: h.w10, d10: h.d10, gust: h.gust, rain: h.rain, cloud: h.cloud, day: h.day, aoa: a[Math.floor(.9 * (n - 1))], out, r95: r[Math.floor(.95 * (n - 1))], x, y, apogee: z }; return { ...s, v: verdict({ ...s, zone: R > 0 }) }; });
}
