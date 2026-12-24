# Rocket Designer

**[Abrir la aplicación](https://pablourioste.github.io/rocket-designer/)**

![Simulación de un cohete de dos etapas](web/portada.png)

Diseño, simulación y optimización de cohetes sonda en el navegador. Núcleo propio en TypeScript, sin dependencias en ejecución.
Versión 0.5, para diseño conceptual: no sustituye una revisión de seguridad ni ensayos.

```bash
npm install
npm test           # 24 pruebas (unos 2 min)
npm run build      # deja la web en dist/ (sírvela con cualquier servidor estático)
node validation/aero_wt.ts      # túnel de viento; -v para el detalle
node validation/flights.ts       # 13 vuelos reales con altímetro
node validation/bench_opt.ts    # comparación de optimizadores (unos 4 min)
node tools/examples.ts          # rehace los ejemplos de la pantalla de inicio
node tools/make_motors.mjs      # rehace el catálogo de motores
npm run deploy                  # publica dist/ en la rama gh-pages
```

## Qué hay

| Archivo | Qué hace |
|---|---|
| `src/core/aero.ts` | Mach 0 a 8: choque-expansión de 2.º orden, aletas supersónicas con Busemann, interferencia NACA 1307, transónico semiempírico |
| `src/core/vehicle.ts` | Del diseño a masas, inercias y fases de vuelo (1 o 2 etapas); largo automático |
| `src/core/kernel.ts` | Vuelo rápido para optimizar y Monte Carlo: 3D con viento y cabeceo integrado de forma exacta |
| `src/core/flight.ts` | 6 grados de libertad: raíl, viento, ráfaga, giro, etapas, TVC, paracaídas |
| `src/core/grain.ts` | Balística interna: 8 tipos de grano, Vieille por tramos, erosión, carcasa |
| `src/core/liquid.ts` | Bipropelente: tablas NASA CEA, inyector, N2O autopresurizado, depósitos y botella |
| `src/core/nozzle.ts`, `nozzlestudy.ts` | Contornos cono y Rao, desprendimiento, Bartz, erosión; análisis a lo largo de la trayectoria |
| `src/core/tvc.ts` | TVC por maniobra: LQR con actuador o PD, márgenes, deflexión mínima, mapa de actuadores |
| `src/core/loads.ts` | Cargas: viga libre-libre con ráfaga y TVC, resistencia y abolladura (NASA SP-8007), raíz de aletas, uniones y paracaídas |
| `src/core/joints.ts` | Uniones: acoples, tornillos, pasadores, pegado de aletas, bancada y anclaje del paracaídas |
| `src/core/modes.ts` | Primera flexión del fuselaje y estabilidad del lazo del TVC con ella |
| `src/core/wind.ts`, `window.ts` | Viento por alturas (Open-Meteo, sondeo propio) y qué horas valen para lanzar |
| `src/core/validate.ts` | Vuelos reales, lectura de altímetros y ajuste del Cd con un vuelo propio |
| `src/core/ork.ts` | Lectura y escritura de `.ork` de OpenRocket, y curvas `.eng` y `.rse` |
| `src/core/metrics.ts` | Catálogo de magnitudes: todas sirven de criterio o de restricción |
| `src/core/optimize.ts` | Variables, restricciones, Monte Carlo y CMA-ES con reinicios; guía de qué variable o límite tocar cuando no hay solución |
| `src/core/mission.ts` | De la misión al cohete, y elección entre una y dos etapas |
| `src/core/advisor.ts` | Asistente: cada arreglo se vuelve a volar antes de proponerlo |
| `web/src/app.js`, `ui.js` | Interfaz y gráficas; el optimizador se reparte entre varios Web Workers |
| `web/src/plus.js` | Previsión, vuelos reales, comparación de dos diseños, OpenRocket e informe en PDF |
| `web/src/map.js` | Mapa de caídas: teselas, brújula, bases de lanzamiento y clasificación de cada punto (habitado, vías, agua) |
| `web/src/draw.js`, `scene.js` | Dibujos acotados y arrastrables; animaciones del vuelo, el grano y el chorro |

## Añadir una variable o una magnitud

- Variable: una línea `add({ id, label, group, unit, k, min, max, get, set })` en `optimize.ts` (o `cat(...)` si es de elección). Aparece sola en la tabla de Optimización.
- Magnitud: una línea `fl(...)` (sale del vuelo) o `st(...)` (sale del diseño) en `metrics.ts`. Queda disponible como criterio, restricción, Monte Carlo y sensibilidad.

## Validación

### Vuelos reales

Trece cohetes de equipos universitarios, de 459 m a 9,3 km y hasta Mach 1,4, con las masas, el motor y la atmósfera que publica RocketPy (`validation/vuelos/`, extraídos con `extraer_vuelos.py`). Error de apogeo contra el altímetro:

| Simulador | Resistencia | Sesgo | Medio absoluto | Cuadrático | Peor |
|---|---|---|---|---|---|
| RocketPy | la curva de cada equipo | −0,8 % | 4,5 % | 5,3 % | 9,0 % |
| Este programa | la misma curva | −0,8 % | 4,5 % | 5,3 % | 8,9 % |
| Este programa | calculada solo con la geometría | +1,9 % | 5,1 % | 5,9 % | 10,6 % |

- Con la misma curva de resistencia, los dos simuladores se separan un 0,1 % de media y un 0,3 % como mucho.
- Los equipos no publican grosor ni canto de las aletas ni acabado. Se suponen 4 mm, canto redondeado y 30 µm, iguales para todos y sin ajustar. Con otros valores razonables el error medio va del 5 al 8 %.
- Los 13 apogeos medidos caen dentro de la banda del 95 % que da Monte Carlo con las dispersiones por defecto. Con 13 vuelos es compatible con una banda bien puesta, no una demostración.
- El margen estático sale entre 0,2 y 1,5 calibres mayor que el de RocketPy, porque aquí se cuenta la sustentación que las aletas inducen en el cuerpo. No lo compares con una regla pensada para Barrowman sin tenerlo en cuenta.
- Cuatro casos traen solo el apogeo o una curva de altura inservible (Valetudo, Juno III, Defiance) o vuelan con atmósfera estándar (Valkyrie). Fuera quedan Camões (aerofrenos), Hedy (faltan archivos) y Halcyon (su cuaderno no terminó a tiempo).

### Túnel de viento y otras referencias

Error cuadrático medio contra túnel de viento o vuelo (CP en % de la longitud):

| Referencia | Subsónico | Transónico (0,8–1,2) | Supersónico |
|---|---|---|---|
| CP, Arcas (TN D-4013/4014) | 4,3 | 5,8 | 1,2 |
| CP, Blue Scout | 1,6 | 1,2 | – |
| CP, RM-10 | – | – | 3,9 |
| CP, TN D-3182 | – | – | 1,6 |
| CNα, Blue Scout | 3,6 % | 6,8 % | – |
| CNα, TN D-3182 | – | – | 2,5 % |
| Cd, Arcas | 6,1 % | 21,7 % | 2,7 % |
| Cd, Arcas sin aletas | 1,6 % | 13,7 % | 14,0 % |
| Cd, RM A53D02 (hasta Mach 10) | 6,1 % | 11,7 % | 16,4 % |
| Cd, TN D-3182 | – | – | 13,7 % |
| Cd, Blue Scout | 5,0 % | 16,9 % | – |
| Cd, RM-10 (vuelo) | – | 10,1 % | 5,5 % |
| Cd, L8A05 (vuelo) | 12,9 % | 22,3 % | – |

- Los coeficientes transónicos (`TR` en `aero.ts`) se ajustaron con estos mismos modelos. Dejando uno fuera cada vez, el error transónico va del 14 al 48 %: con una forma muy distinta de estas puede ser peor que la tabla.
- Vuelo de 6 GDL contra RocketPy con la misma curva de Cd: apogeo a menos del 0,5 % en tres casos hasta Mach 4,3. La velocidad al salir del raíl sale hasta un 10 % mayor porque RocketPy descuenta la posición de los botones.
- Núcleo rápido contra 6 GDL: apogeo y Mach a menos del 1 % con viento de 8 m/s, sólidos y dos etapas.
- Isp contra CEA: menos del 2,5 %. N2O saturado contra CoolProp: menos del 0,5 % en presión y densidad de líquido.
- Grano BATES del cohete sonda de la UPC (2026): 193,6 kg frente a 193,9; presión máxima 2,74 MPa en ambos; empuje máximo 35,3 frente a 35,1 kN.
- Presión máxima contra openMotor (`validation/openmotor_check.py`, con el perímetro calculado por scikit-image): BATES 0 %, finocyl +1 %, excéntrico −4 %. Los demás granos no se han contrastado.
- Flexión: la frecuencia de una viga libre-libre uniforme sale a menos del 0,1 % de la exacta, y la estabilidad del lazo con flexión coincide con la simulación en el tiempo en todos los casos probados.
- `.ork`: los archivos exportados se abren en OpenRocket 24.12 con la misma masa en seco. Con motor comercial, el centro de gravedad queda a menos de 1 mm; con motor propio, a menos de 2,5 cm y la masa a menos del 1 %. El apogeo de tres diseños subsónicos difiere entre un 1 y un 5 %. Importando los ejemplos oficiales de una y dos etapas, el apogeo queda a menos del 13 % del que guardó OpenRocket, salvo en los que tienen piezas sin equivalente, que el programa avisa.
- TVC, uniones, térmica de tobera, erosión, calentamiento de la piel y cargas estructurales: sin contraste con ensayos. La viga cierra en equilibrio y las fórmulas coinciden con el cálculo a mano (pruebas).

## Optimizador contra búsqueda multidireccional

El método de OpenRocket (y de Roketo) es local y con un solo arranque. Reimplementado aquí y comparado con el mismo simulador, 8 arranques y el mismo presupuesto (medianas):

| Problema | Un arranque | Con reinicios | CMA-ES |
|---|---|---|---|
| Sólido comercial, máximo apogeo (6 variables) | 5,53 km  | 5,55 km  | **5,57 km** |
| Líquido, mínima masa para 5 km (12 variables) | 19,83 kg  | 17,41 kg  | **16,29 kg** |
| Líquido, máximo apogeo (12 variables) | 8,54 km  | 8,77 km  | **13,15 km** |
| Dos etapas de grano propio, mínima masa para 5 km (22 variables) | 16,55 kg (4/8 válidos) | 16,28 kg (6/8 válidos) | **13,20 kg** |

## Límites conocidos

- Cargas: casi estáticas, con cuerpo rígido. Las uniones se comprueban con fórmulas y valores de catálogo, contra la rotura y sin fatiga ni vibraciones: ensaya el pegado y los pasadores.
- Mapa: OpenStreetMap puede no tener casas aisladas. Sirve para comparar rumbos, no para autorizar un lanzamiento.
- Viento: la previsión tiene rejilla de unos 25 km y no ve el relieve ni la brisa local. Mide el viento en la plataforma antes de lanzar.
- Las ondas de choque y los diamantes del chorro son un esquema a partir de fórmulas sencillas, no CFD.
- Transónico: sigue siendo lo más flojo. Mejorarlo exige más datos o CFD.
- Dos etapas en serie como máximo; sin aceleradores laterales; los racimos de un `.ork` se convierten en un motor equivalente.
- Combustión erosiva: se avisa por garganta/canal, no se simula.
- La masa de refrigeración o ablativo no se incluye. Motor, carcasa y depósitos son estimaciones de primer orden.
- El N2O usa flujo monofásico en el inyector: sobrestima el caudal si hay ebullición.
- TVC: solo la primera flexión, con la rigidez de los tubos. Sin chapoteo ni ruido de sensores. La trayectoria se vuela con cuerpo rígido.
- El catálogo de piezas de alimentación es una muestra de 10.

## Origen y licencias

Escrito desde literatura pública, no portado de OpenRocket, Roketo ni openMotor.

- Granos: ley de Vieille por tramos y presentación al estilo de la hoja SRM de Richard Nakka, con sus coeficientes para KNSB, KNDX y KNSU. El caso de validación y la extensión de caras vienen de un proyecto de cohete sonda de cinco estudiantes de la UPC-ESEIAAT, entre ellos Pablo Urioste, basado a su vez en SRM-GrainBurn2D de Alejandro Hernández Rubio (TFG, UPC, 2018).
- `src/data/motors.json`: ThrustCurve.org, a través de `thrustcurve-db` (ISC).
- `src/data/datcom.json` y los datos de túnel: digitalización de `lo-fi-rocket` (MIT, licencia en `validation/data/`).
- `validation/vuelos/`: ejemplos de RocketPy (MIT), con los datos que cedió cada equipo; el permiso figura en cada archivo.
- Viento: Open-Meteo (CC BY 4.0), con el modelo IFS del ECMWF. Se pide desde el navegador.
- `src/data/cea.json`: calculado con NASA CEA.
- Mapa y zonas: © colaboradores de OpenStreetMap (ODbL). Foto aérea: PNOA, © Instituto Geográfico Nacional (CC-BY 4.0). Se piden desde el navegador, no se incluyen en el repositorio.
- Coordenadas de las bases: web de SpainRocketry (Alcolea de Cinca), guía de operaciones de EuRoC 2022 (Santa Margarida), web de la RRS (Mojave) y Wikipedia (las demás).

Los textos completos están en [AVISOS.txt](AVISOS.txt).

© 2026 Pablo Urioste. Todos los derechos reservados; ver [LICENSE](LICENSE).
