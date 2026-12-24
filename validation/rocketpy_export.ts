/** Exporta un caso para compararlo con RocketPy (validation/rocketpy_check.py). */
import { writeFileSync } from 'node:fs';
import { Vehicle, combine } from '../src/core/vehicle.ts'; import { fly } from '../src/core/flight.ts'; import { base, demoSolid } from '../src/core/presets.ts'; import { MACH } from '../src/core/aero.ts';
const cases: any[] = [];
for (const [name, k, wind, angle, dia] of [['subsonico, viento 5 m/s', 1, 5, 4, .15], ['supersonico, viento 5 m/s', 2.6, 5, 6, .11], ['supersonico rapido, sin viento', 4.2, 0, 5, .11]] as const) {
  const b = base(); const d = base({ prop: { ...demoSolid, F: demoSolid.F.map(f => f * k), massProp: 3 * Math.sqrt(k), massTotal: 3 * Math.sqrt(k) + 2.5 }, body: { ...b.body, dia }, launch: { ...b.launch, alt: 0, wind, angle } });
  const V = new Vehicle(d), cd = (M: number) => V.aero.drag(M, 1.2e7 * Math.max(M, .1)).total, r = fly(V, { cdOverride: cd });
  cases.push({ name, d, dry: combine(V.items.filter(i => i.name !== 'Carcasa motor')), motorDry: d.prop.type === 'solido' ? d.prop.massTotal - d.prop.massProp : 0, L: V.len, cd: MACH.map(m => [m, cd(m)]), mine: r.sum, events: r.events });
}
writeFileSync('validation/data/rocketpy_cases.json', JSON.stringify(cases));
