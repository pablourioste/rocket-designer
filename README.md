# Rocket Designer

**[Open the app](https://pablourioste.github.io/rocket-designer/)** · **[Abrir la aplicación](https://pablourioste.github.io/rocket-designer/)**

*Design, simulate and optimize sounding rockets in the browser. The app is available in English, Catalan and Spanish; this document is in Spanish.*

![Simulación de un cohete de dos etapas](web/portada.png)

Diseño, simulación y optimización de cohetes sonda en el navegador. Núcleo propio en TypeScript, sin dependencias en ejecución.
Interfaz en inglés (por defecto), catalán y castellano. Versión 0.9, para diseño conceptual: no sustituye una revisión de seguridad ni ensayos.

```bash
npm install
npm test           # 36 pruebas (alrededor de 1 min)
npm run build      # deja la web en dist/ (sírvela con cualquier servidor estático)
node validation/aero_wt.ts      # túnel de viento; -v para el detalle
node validation/free_flight.ts  # 38 modelos de la NASA en vuelo libre
node validation/flights.ts      # 13 vuelos reales con altímetro
node validation/caidas.ts       # bajada de 11 vuelos, con altímetro y GPS
node validation/n2o_iny.ts      # inyector de N2O
node validation/bench_opt.ts    # comparación de optimizadores (unos 4 min)
node tools/examples.ts          # rehace los ejemplos de la pantalla de inicio
node tools/textos.mjs --faltan   # textos de la interfaz sin traducir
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
| `src/core/liquid.ts` | Bipropelente: tablas NASA CEA, inyector (bifásico para el N2O), autopresurización, depósitos y botella |
| `src/core/nozzle.ts`, `nozzlestudy.ts` | Contornos cono y Rao, desprendimiento, Bartz, erosión; análisis a lo largo de la trayectoria |
| `src/core/tvc.ts` | TVC por maniobra: LQR con actuador o PD, márgenes, deflexión mínima, mapa de actuadores |
| `src/core/loads.ts` | Cargas: viga libre-libre con ráfaga y TVC, resistencia y abolladura (NASA SP-8007), raíz de aletas, uniones y paracaídas |
| `src/core/joints.ts` | Uniones: acoples, tornillos, pasadores, pegado de aletas, bancada y anclaje del paracaídas |
| `src/core/modes.ts` | Flexión del fuselaje y chapoteo de los depósitos, y estabilidad del lazo del TVC con ellos |
| `src/core/wind.ts`, `window.ts` | Viento por alturas (Open-Meteo, sondeo propio) y qué horas valen para lanzar |
| `src/core/validate.ts` | Vuelos reales, lectura de altímetros y ajuste del Cd con un vuelo propio |
| `src/core/ork.ts` | Lectura y escritura de `.ork` de OpenRocket, y curvas `.eng` y `.rse` |
| `src/core/booster.ts` | Primera etapa tras la separación: estabilidad, volteo, paracaídas, distancia al cohete y dónde cae |
| `src/core/bench.ts` | Ensayos en banco: lee el CSV de la célula de carga, corrige cero y deriva, y ajusta el grano a lo medido |
| `src/core/make.ts` | Fabricación: STL, DXF, plantillas a escala real y lista de materiales |
| `src/core/kml.ts` | Trayectoria y caídas para Google Earth |
| `src/core/stability.ts` | Estabilidad en cada instante y en cada fase: CG, CP, margen y tramos que fallan |
| `src/core/metrics.ts` | Catálogo de magnitudes: todas sirven de criterio o de restricción |
| `src/core/optimize.ts` | Variables, restricciones, Monte Carlo y CMA-ES con reinicios; guía de qué variable o límite tocar cuando no hay solución |
| `src/core/mission.ts` | De la misión al cohete, y elección entre una y dos etapas |
| `src/core/advisor.ts` | Asistente: cada arreglo se vuelve a volar antes de proponerlo |
| `web/src/app.js`, `ui.js` | Interfaz y gráficas; el optimizador se reparte entre varios Web Workers |
| `web/src/lab.js` | Configuraciones guardadas, barridos, comparador, vistas por momento del vuelo y ayuda guiada |
| `web/src/plan.js` | Optimización por pasos encadenados |
| `web/src/tour.js` | Tutorial y guías que oscurecen la pantalla y dejan iluminado lo que toca |
| `web/src/extra.js` | Panel de la primera etapa, ensayo en banco, Fabricar y compartir con un enlace |
| `web/src/traj.js` | Trayectoria en 3D sobre el mapa |
| `web/sw.js` | Uso sin conexión |
| `web/src/gl.js` | Cohete en 3D, entero o abierto (WebGL, sin bibliotecas) |
| `web/src/plus.js` | Previsión, vuelos reales, OpenRocket e informe en PDF |
| `web/src/map.js`, `mvt.js` | Mapa de caídas con teselas vectoriales de OpenFreeMap: dibujo, densidad y qué hay debajo de cada caída |
| `web/src/i18n.js`, `textos.txt` | Idiomas: tabla castellano, inglés y catalán que se aplica al pintar |
| `web/src/draw.js`, `scene.js` | Dibujos acotados y arrastrables; animaciones del vuelo, el grano y el chorro |

## Cómo se usa

1. Elige una altura y deja que el programa proponga un cohete, o empieza en blanco: el botón Ayuda dice qué falta y lo pone si se lo pides.
2. En Diseño, pulsa cada momento del vuelo para ver qué etapa vuela, cuánto propulsante queda y si es estable.
3. Guarda configuraciones con «Comprobar y guardar» y compáralas en Simulación o en Comparar. Un barrido prueba muchas de golpe.
4. En Optimización, un paso basta; con varios, cada uno sale del mejor cohete del anterior.
5. El tutorial sale la primera vez y se repite desde Ayuda. En Ayuda también puedes escribir qué quieres hacer: te lleva al sitio y lo ilumina.
6. En Archivo, «Compartir con un enlace» mete el diseño en la propia dirección. No se sube nada; el enlace incluye las coordenadas de la base.
7. La aplicación se guarda en el navegador en la primera visita y luego abre sin conexión. La previsión de viento y la foto aérea sí la necesitan.

Los diseños y configuraciones se guardan solo en tu navegador.

## Añadir una variable o una magnitud

- Variable: una línea `add({ id, label, group, unit, k, min, max, get, set })` en `optimize.ts` (o `cat(...)` si es de elección). Aparece sola en la tabla de Optimización.
- Magnitud: una línea `fl(...)` (sale del vuelo) o `st(...)` (sale del diseño) en `metrics.ts`. Queda disponible como criterio, restricción, Monte Carlo y sensibilidad.

- Texto: escríbelo en castellano en el código y añade una línea `castellano|inglés|catalán` en `web/src/textos.txt`; `*` marca la parte que cambia.

## Validación

### Vuelos reales

Trece cohetes de equipos universitarios, de 459 m a 9,3 km y hasta Mach 1,4, con las masas, el motor y la atmósfera que publica RocketPy (`validation/vuelos/`, extraídos con `extraer_vuelos.py`). Error de apogeo contra el altímetro:

| Simulador | Resistencia | Sesgo | Medio absoluto | Cuadrático | Peor |
|---|---|---|---|---|---|
| RocketPy | la curva de cada equipo | −0,8 % | 4,5 % | 5,3 % | 9,0 % |
| Este programa | la misma curva | −0,8 % | 4,5 % | 5,3 % | 8,9 % |
| Este programa | calculada con la geometría | +0,3 % | 4,8 % | 5,8 % | 9,3 % |

- Con la misma curva de resistencia, los dos simuladores se separan un 0,1 % de media y un 0,3 % como mucho.
- Los equipos no publican grosor ni canto de las aletas ni acabado. Se suponen 4 mm, canto redondeado y 30 µm, iguales para todos.
- Un cohete real lleva guías, tornillos, juntas y antenas que no están en la geometría. Se añade un 13 % a la resistencia del cohete limpio sin la base, ajustado con estos mismos 13 vuelos; sin él, el apogeo sale un 4 % alto de media. Ajustándolo sin ver cada vuelo, el error medio es del 5,3 % y el peor del 9,7 %. Se cambia en Fuselaje.
- Los 13 apogeos medidos caen dentro de la banda del 95 % que da Monte Carlo con las dispersiones por defecto. Con 13 vuelos es compatible con una banda bien puesta, no una demostración.
- El margen estático sale entre 0,2 y 1,5 calibres mayor que el de RocketPy, porque aquí se cuenta la sustentación que las aletas inducen en el cuerpo. No lo compares con una regla pensada para Barrowman sin tenerlo en cuenta.
- Cuatro casos traen solo el apogeo o una curva de altura inservible (Valetudo, Juno III, Defiance) o vuelan con atmósfera estándar (Valkyrie). Fuera quedan Camões (aerofrenos), Hedy (faltan archivos) y Halcyon (su cuaderno no terminó a tiempo).

### Bajada

Once vuelos con altímetro durante la caída, tres de ellos con paracaídas y GPS (`validation/caidas.json`, extraído con `extraer_caidas.py`):

- La ley de caída se cumple: en cada vuelo, el CdS que sale de la velocidad medida es casi constante con la altura.
- El CdS publicado suele ser optimista. En 7 de 9 vuelos el real fue entre 0,69 y 0,96 veces el publicado. En Camões y Halcyon sale 1,65 y 2,36: ahí el CdS o la masa publicados no cuadran.
- Deriva contra GPS, con el viento de reanálisis del día: rumbo a 4–24° del real y distancia final a un 5–6 % de la altura del apogeo en dos vuelos y a un 31 % en Halcyon, que tardó diez minutos en bajar.
- Dos cohetes que cayeron sin paracaídas abierto bajaron a 75 y 92 m/s: equivale a un Cd de 3,4 sobre el área frontal, que se usa como resistencia del cuerpo.

### Primera etapa tras la separación

Masa puntual con la resistencia de la actitud que le toca. Con menos de medio calibre de margen se supone que voltea, con los coeficientes de volteo de la documentación técnica de OpenRocket (3.5: 0,56 sobre el perfil del cuerpo y 1,42 sobre las aletas; sus ensayos de caída quedaron entre un 3 y un 14 %). Con aletas suficientes cae de morro con la cara delantera plana, que a menos de 10° apenas da sustentación (AEDC-TR-72-180). El vuelo rápido y el de 6 GDL dan el mismo punto de caída a menos del 3 %.

No se ha contrastado con la caída de una primera etapa real.

### Resistencia

Error cuadrático medio (sesgo) de Cd contra 38 modelos en vuelo libre de la NACA y la NASA (RM L9I30, RM L53I01 y TR R-100), con el modelo anterior y el actual:

| Mach | Versión 0.5 | Versión 0.6 |
|---|---|---|
| hasta 0,9 | 22,7 % (+16) | 9,1 % (+1) |
| 0,9 a 1,1 | 20,8 % (+14) | 9,7 % (−1) |
| 1,1 a 1,7 | 18,5 % (+13) | 5,4 % (+2) |

- La columna 0.5 se midió con 37 modelos, sin la ojiva semiesférica.
- Los coeficientes (`TR` en `aero.ts`) se ajustaron con estos datos y con los de túnel. Ajustándolos sin ver una de las cuatro fuentes, el error transónico en ella va del 7 al 12 % (`validation/fit_transonic.ts`).
- Lo que más cambió fue la base: detrás de un cilindro se usaba 0,20 a Mach 0,8 y lo medido es 0,125.

Error contra túnel de viento o vuelo (CP en % de la longitud):

| Referencia | Subsónico | Transónico (0,8–1,2) | Supersónico |
|---|---|---|---|
| CP, Arcas (TN D-4013/4014) | 4,3 | 5,8 | 1,2 |
| CP, Blue Scout | 1,6 | 1,3 | – |
| CP, RM-10 | – | – | 3,9 |
| CP, TN D-3182 | – | – | 1,6 |
| CNα, Blue Scout | 3,6 % | 7,0 % | – |
| CNα, TN D-3182 | – | – | 2,5 % |
| Cd, Arcas | 12,3 % | 28,6 % | 8,5 % |
| Cd, Arcas sin aletas | 6,3 % | 17,2 % | 9,8 % |
| Cd, RM A53D02 (hasta Mach 10) | 14,8 % | 10,4 % | 12,1 % |
| Cd, TN D-3182 | – | – | 2,5 % |
| Cd, Blue Scout | 14,4 % | 12,3 % | – |
| Cd, RM-10 (vuelo) | – | 9,0 % | 4,5 % |
| Cd, L8A05 (vuelo) | 13,5 % | 13,9 % | – |

- El Arcas empeora respecto a la 0.5 y se queda corto: su modelo lleva herrajes en la raíz de las aletas, sobre una cola de 15°, que aquí no están en la geometría. No se ha ajustado nada para taparlo.
- Con colas cortas y muy cerradas, o terminadas en punta, el error llega al 50 %.

### Motores, control y lo demás

- Vuelo de 6 GDL contra RocketPy con la misma curva de Cd: apogeo a menos del 0,5 % en tres casos hasta Mach 4,3. La velocidad al salir del raíl sale un 5 % mayor porque RocketPy descuenta la posición de los botones.
- Núcleo rápido contra 6 GDL en 40 cohetes al azar con 2 a 9 m/s de viento: Mach a menos del 0,3 %, apogeo a menos del 3 % y deriva a menos del 9 % (en la 0.5, 2, 5 y 34 %).
- Isp contra CEA: menos del 2,5 %. N2O saturado contra CoolProp: menos del 0,5 % en presión y densidad de líquido.
- Inyector de N2O: flujo crítico a menos del 0,3 % de CoolProp. Con el modelo de Dyer y Solomon, el coeficiente de descarga que piden los ensayos publicados de Stanford (NTRS 20190001326) y Varsovia (Aerospace 2021, 8, 317) queda entre 0,66 y 0,72; con flujo líquido haría falta de 0,49 a 0,69.
- Grano BATES del cohete sonda de la UPC (2026): 193,6 kg frente a 193,9; presión máxima 2,74 MPa en ambos; empuje máximo 35,3 frente a 35,1 kN.
- Presión máxima contra openMotor (`validation/openmotor_check.py`, con el perímetro calculado por scikit-image): BATES 0 %, finocyl +1 %, excéntrico −4 %. Los demás granos no se han contrastado.
- Flexión: la frecuencia de una viga libre-libre uniforme sale a menos del 0,1 % de la exacta, y la estabilidad del lazo con flexión coincide con la simulación en el tiempo en todos los casos probados.
- Chapoteo: péndulo equivalente de Abramson (NASA SP-106). El criterio de estabilidad coincide con integrar en el tiempo en 199 de 200 casos al azar; el que falla está en el límite. No se ha contrastado con ensayos.
- `.ork`: los archivos exportados se abren en OpenRocket 24.12 con la misma masa en seco. Con motor comercial, el centro de gravedad queda a menos de 1 mm; con motor propio, a menos de 2,5 cm y la masa a menos del 1 %. El apogeo de tres diseños subsónicos difiere entre un 1 y un 5 %. Importando los ejemplos oficiales de una y dos etapas, el apogeo queda a menos del 13 % del que guardó OpenRocket, salvo en los que tienen piezas sin equivalente, que el programa avisa.
- TVC, uniones, térmica de tobera, erosión, calentamiento de la piel y cargas estructurales: sin contraste con ensayos. La viga cierra en equilibrio y las fórmulas coinciden con el cálculo a mano (pruebas).

## Optimizador contra búsqueda multidireccional

El método de OpenRocket (y de Roketo) es local y con un solo arranque. Reimplementado aquí y comparado con el mismo simulador, 8 arranques y el mismo presupuesto (medianas):

| Problema | Un arranque | Con reinicios | CMA-ES |
|---|---|---|---|
| Sólido comercial, máximo apogeo (6 variables) | 5,47 km  | 5,50 km  | 5,50 km |
| Líquido, mínima masa para 5 km (12 variables) | 18,06 kg  | 16,88 kg  | **15,83 kg** |
| Líquido, máximo apogeo (12 variables) | 8,27 km  | 8,27 km  | **12,62 km** |
| Dos etapas de grano propio, mínima masa para 5 km (22 variables) | 18,52 kg (4/8 válidos) | 15,81 kg (5/8 válidos) | **12,25 kg** |

## Límites conocidos

- Cargas: casi estáticas, con cuerpo rígido. Las uniones se comprueban con fórmulas y valores de catálogo, contra la rotura y sin fatiga ni vibraciones: ensaya el pegado y los pasadores.
- Mapa: OpenStreetMap puede no tener casas aisladas. Sirve para comparar rumbos, no para autorizar un lanzamiento.
- Viento: la previsión tiene rejilla de unos 25 km y no ve el relieve ni la brisa local. Mide el viento en la plataforma antes de lanzar.
- Las ondas de choque y los diamantes del chorro son un esquema a partir de fórmulas sencillas, no CFD.
- Transónico: sigue siendo la zona con más error, un 10 % de media.
- CP subsónico: en el Arcas sale un 4 % de la longitud más atrás de lo medido, 0,7 calibres de margen de más. Deja holgura.
- Dos etapas en serie como máximo; sin aceleradores laterales; los racimos de un `.ork` se convierten en un motor equivalente.
- Combustión erosiva: se avisa por garganta/canal, no se simula.
- Primera etapa: no se calcula el efecto del chorro de la segunda sobre ella. Se avisa si la alcanza o si están a menos de 0,3 m al encender.
- Fabricar: las piezas salen con 0,3 mm de holgura. La tobera impresa sirve de molde o maqueta, no para encender. Los precios los pones tú.
- La masa de refrigeración o ablativo no se incluye. Motor, carcasa y depósitos son estimaciones de primer orden.
- El inyector de N2O supone líquido saturado a la entrada: si la línea ya trae vapor, el caudal real es menor.
- TVC: solo la primera flexión, con la rigidez de los tubos, y el primer modo de chapoteo en cilindros lisos. Sin ruido ni deriva de sensores. La trayectoria se vuela con cuerpo rígido.
- El catálogo de piezas de alimentación es una muestra de 10.

## Origen y licencias

Escrito desde literatura pública, no portado de OpenRocket, Roketo ni openMotor.

- Granos: ley de Vieille por tramos y presentación al estilo de la hoja SRM de Richard Nakka, con sus coeficientes para KNSB, KNDX y KNSU. El caso de validación y la extensión de caras vienen de un proyecto de cohete sonda de cinco estudiantes de la UPC-ESEIAAT, entre ellos Pablo Urioste, basado a su vez en SRM-GrainBurn2D de Alejandro Hernández Rubio (TFG, UPC, 2018).
- `src/data/motors.json`: ThrustCurve.org, a través de `thrustcurve-db` (ISC).
- `src/data/datcom.json` y los datos de túnel: digitalización de `lo-fi-rocket` (MIT, licencia en `validation/data/`).
- `validation/vuelos/`: ejemplos de RocketPy (MIT), con los datos que cedió cada equipo; el permiso figura en cada archivo.
- `validation/data/vuelo-libre-nasa.json`: leído de las figuras de informes de la NACA y la NASA de dominio público; cada caso indica el suyo.
- Viento: Open-Meteo (CC BY 4.0), con el modelo IFS del ECMWF. Se pide desde el navegador.
- `src/data/cea.json`: calculado con NASA CEA.
- Mapa y zonas: © colaboradores de OpenStreetMap (ODbL). Foto aérea: PNOA, © Instituto Geográfico Nacional (CC-BY 4.0). Se piden desde el navegador, no se incluyen en el repositorio.
- Coordenadas de las bases: web de SpainRocketry (Alcolea de Cinca), guía de operaciones de EuRoC 2022 (Santa Margarida), web de la RRS (Mojave) y Wikipedia (las demás).

Los textos completos están en [AVISOS.txt](AVISOS.txt).

© 2026 Pablo Urioste. Todos los derechos reservados; ver [LICENSE](LICENSE).
