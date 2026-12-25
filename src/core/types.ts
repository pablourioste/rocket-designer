/** Definición de un diseño. SI en todo; x se mide desde la punta de la ojiva hacia la cola. */
export type NoseShape = 'ogiva' | 'vonkarman' | 'cono' | 'elipse' | 'parabola';
export type FinSection = 'cuadrada' | 'redondeada' | 'perfil' | 'biselada' | 'cuna';
export interface Fins { n: number; root: number; tip: number; span: number; sweep: number; thick: number; /** Distancia del borde de salida de la raíz al final del tubo (antes de la cola). */ gap: number; section: FinSection; /** Fracción de cuerda que ocupa cada bisel (0.5 = doble cuña). */ bevel: number; mat: string; cant: number }
export interface Lump { name: string; mass: number; x: number; len: number; /** Diámetro propio; si se da, se comprueba que cabe en la ojiva. */ dia?: number }
export interface SolidProp { type: 'solido'; id: string; name: string; dia: number; len: number; massTotal: number; massProp: number; t: number[]; F: number[] }
/** Contorno de la tobera. etaN de cada motor se refiere a un cono de 15°. */
export interface NozzleOpt { kind: 'cono' | 'campana'; /** Semiángulo del cono [°]. */ half: number; /** Longitud de la campana respecto al cono de 15°. */ frac: number; /** Semiángulo convergente [°]. */ conv: number; /** Material de garganta. */ throat: string }
export interface LiquidProp {
  type: 'liquido'; prop: string; thrust: number; burn: number; pc: number; of: number;
  etaC: number; etaN: number; feed: 'regulado' | 'autopresion'; dpInj: number; dpLine: number;
  tankMat: string; fs: number; ullage: number; peDesign: number; T0: number; plumbing: number; chamberMat: string; noz?: NozzleOpt;
}
/** Etapa sin motor (lienzo en blanco o planeador lastrado). */
export interface NoProp { type: 'ninguno' }
export type GrainKind = 'bates' | 'tubular' | 'estrella' | 'finocyl' | 'frontal' | 'excentrico' | 'ranura' | 'varilla';
/** Motor sólido propio: grano, propelente con ley de Vieille, tobera y carcasa. */
export interface GrainProp { type: 'grano'; grain: { kind: GrainKind; /** Diámetro exterior del grano. */ D: number; /** Longitud de cada segmento. */ L: number; seg: number; gapSeg: number; /** Diámetro del canal (o de la varilla en 'varilla'). */ core: number; pts: number; /** Profundidad de ranura o de punta, medida desde el canal. */ depth: number; width: number; offset: number; endsBurn: boolean };
  prop: string; custom?: Propellant; dt: number; eps: number; noz?: NozzleOpt; etaC: number; etaN: number; /** Erosión de garganta a 6,9 MPa [m/s]. */ ero: number; caseMat: string; fs: number; liner: number }
/** r = a·p^n por tramos de presión (SI: Pa, m/s). */
export interface Propellant { name: string; rho: number; T: number; M: number; k: number; tabs: { p1: number; a: number; n: number }[]; note?: string }
export type Prop = SolidProp | LiquidProp | GrainProp | NoProp;
/** Primera etapa. La interetapa une el fuselaje superior con el del impulsor y puede ensancharse. */
export interface Booster { body: { dia: number; len: number; mat: string; wall: number; auto?: boolean }; inter: number; tail: { len: number; dia: number }; fins: Fins; prop: Prop; extra: number; /** Paracaídas de la primera etapa: CdS [m²] y altura a la que abre bajando [m]; 0 u omitida, en su apogeo. */ cds: number; open?: number; sepDelay: number; ignDelay: number }
export interface TVC { on: boolean; max: number; rate: number; kp: number; kd: number }
export interface Design {
  name: string;
  nose: { shape: NoseShape; len: number; mat: string; wall: number };
  body: { dia: number; len: number; mat: string; wall: number; /** Largo automático: el justo para que quepan carga y motor. */ auto?: boolean };
  tail: { len: number; dia: number };
  fins: Fins; masses: Lump[];
  rec: { drogueCdS: number; mainCdS: number; mainAlt: number };
  prop: Prop;
  booster?: Booster;
  launch: { alt: number; rail: number; angle: number; heading: number; wind: number; windDir: number; dT: number; /** Ráfaga de diseño para las cargas [m/s]. */ gust?: number; /** Lugar de lanzamiento. */ site?: string; lat?: number; lon?: number; /** Radio de la zona de seguridad [m]. */ zone?: number; /** Viento por alturas; si falta, constante en dirección con ley de potencia. */ prof?: import('./wind.ts').WindProf };
  /** Corrección del Cd medida con vuelos propios. */
  cal?: { cd: number; note?: string };
  joints?: import('./joints.ts').Joints;
  rough: number; /** Resistencia añadida por guías, tornillos, juntas y antenas, como fracción de la del cohete limpio sin la base. Por defecto, MISC. */ misc?: number; tvc: TVC;
}
/** Lo que les faltaba de media a 13 vuelos reales (validation/flights.ts). */
export const MISC = .13;
export const MATERIALS: Record<string, { name: string; rho: number; G: number; /** Módulo elástico en el plano [Pa]. */ E: number; yield: number; Tmax: number; /** Calor específico [J/kgK] y conductividad [W/mK] a través del espesor. */ c: number; k: number }> = {
  fibra: { name: 'Fibra de vidrio (G10)', rho: 1850, G: 4.1e9, E: 18e9, yield: 260e6, Tmax: 410, c: 900, k: 0.3 },
  carbono: { name: 'Fibra de carbono', rho: 1600, G: 5e9, E: 50e9, yield: 500e6, Tmax: 420, c: 900, k: 0.8 },
  aluminio: { name: 'Aluminio 6061-T6', rho: 2700, G: 26e9, E: 69e9, yield: 276e6, Tmax: 480, c: 900, k: 167 },
  acero: { name: 'Acero inox. 304', rho: 8000, G: 77e9, E: 193e9, yield: 215e6, Tmax: 1100, c: 500, k: 16 },
  carton: { name: 'Cartón fenólico', rho: 950, G: .5e9, E: 5e9, yield: 40e6, Tmax: 390, c: 1400, k: 0.2 },
  contrachapado: { name: 'Contrachapado de abedul', rho: 680, G: .62e9, E: 9e9, yield: 40e6, Tmax: 400, c: 1500, k: 0.15 },
};

/** Espesor que se calienta de verdad en unos 10 s: todo en un metal fino, solo la superficie en un aislante. */
export const heatDepth = (mat: string, t: number) => { const m = MATERIALS[mat]; return Math.min(t, 1.1 * Math.sqrt(m.k / (m.rho * m.c) * 10)); };
