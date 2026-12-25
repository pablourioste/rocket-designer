/** Idiomas. El código está en castellano; lo visible se traduce al pintarlo con las tablas de textos.txt (castellano|inglés|catalán, «*» es una parte variable). */
export const LANGS = [['en', 'English'], ['ca', 'Català'], ['es', 'Castellano']], KEY = 'rocket-designer.lang';
let lang = 'en', col = 0, rows = [], D = new Map(), L = new Map(), P = [], weak = [], cache = new Map(); try { const q = localStorage.getItem(KEY); if (LANGS.some(l => l[0] === q)) lang = q; } catch { /* sin almacenamiento */ }
export const miss = new Set(), getLang = () => lang, locale = () => ({ en: 'en-GB', ca: 'ca-ES', es: 'es-ES' })[lang];
const letters = s => (s.match(/[A-Za-zÀ-ÿ]/g) ?? []).length, escR = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function setTexts(raw) { rows = raw.split('\n').filter(Boolean).map(l => l.split('|')); build(); }
export function setLang(l) { lang = l; try { localStorage.setItem(KEY, l); } catch { /* sin almacenamiento */ } build(); }
function build() {
  D = new Map(); L = new Map(); P = []; weak = []; cache = new Map(); miss.clear(); col = { en: 1, ca: 2, es: 0 }[lang]; if (!col) return; const add = (k, v) => { if (!k.includes('*')) { D.set(k, v); const l = k.toLowerCase(); if (!L.has(l)) L.set(l, v); return; } const lit = k.split('*'), n = letters(lit.join('')), q = { re: new RegExp('^' + lit.map(escR).join('([^]*?)') + '$', 'i'), v: v.split('*'), n, big: lit.reduce((a, b) => b.length > a.length ? b : a).toLowerCase() }; (n < 7 ? weak : P).push(q); };
  for (const r of rows) { const k = r[0], v = r[col]; if (v === undefined) continue; add(k, v); if (/^[^*]+\*+$/.test(k)) add(k.replace(/\*+$/, '').trimEnd(), v.replace(/\*+$/, '').trimEnd()); if (/^\*[^*]+$/.test(k)) add(k.slice(1).trimStart(), v.slice(1).trimStart()); } P.sort((a, b) => b.n - a.n); weak.sort((a, b) => b.n - a.n);
}
const numeric = s => !letters(s) || /^[\s−+±<>≤≥]*[\d.,]+\s?(km|m|cm|mm|kg|g|s|m\/s|cal|kN|N|bar|K|kPa|MPa|kN·s|N·s|kW|%|°C?|Hz|J)?$/.test(s), low = v => /^(.[A-Z0-9]|Mach|Von|Monte|CN|Cd|Rocket)/.test(v) ? v : v[0].toLowerCase() + v.slice(1), CON = { en: { ' y ': ' and ', ' o ': ' or ' }, ca: { ' y ': ' i ', ' o ': ' o ' } };
/** Traducción de un trozo, o null si no está en las tablas. */
function find(s, deep = 0) {
  if (!s) return ''; let v = D.get(s); if (v !== undefined) return v; if (numeric(s)) return s; const l = s.toLowerCase(); v = L.get(l); if (v !== undefined) return s[0] === l[0] && s[0] !== s[0].toUpperCase() ? low(v) : s === s.toUpperCase() ? v : v[0].toUpperCase() + v.slice(1);
  if (deep > 5) return null; const use = (q, strict) => { if (!l.includes(q.big)) return null; const m = q.re.exec(s); if (!m) return null; let o = q.v[0]; for (let i = 1; i < m.length; i++) { const w = /^(\s*)([^]*?)(\s*)$/.exec(m[i]), pt = /^[.;:,]\s+/.exec(w[2])?.[0], u = pt && find(w[2].slice(pt.length), deep + 1); let t = find(w[2], deep + 1); if (t === null && u) t = pt + u; if (t === null && strict) return null; if (t === null && letters(w[2]) > 2) miss.add('· ' + w[2]); o += w[1] + (t ?? w[2]) + w[3] + q.v[i]; } return o; };
  for (const q of P) { v = use(q, false); if (v !== null) return v; } for (const q of weak) { v = use(q, true); if (v !== null) return v; }
  if (s[0] !== s[0].toUpperCase()) { const c = s[0].toUpperCase() + s.slice(1); for (const q of P) if (l.includes(q.big) && q.re.test(c)) { const k = s; s = c; v = use(q, false); s = k; if (v !== null) return low(v); } }
  for (const sep of [/((?<=[^\d])\. |(?<=\d)\. (?=[A-ZÁÉÍÓÚ])|; )/, /( · )/, /( [≥≤] )/, /^(\d+\. )/, /(: )/, /(, )/, /( y | o )/, /( \(|\)|\.$)/]) { const a = s.split(sep); if (a.length < 3) continue; let hit = 0; const parts = [], o = a.map((p, i) => { if (i % 2) return CON[lang][p] ?? p; const t = p ? find(p, deep + 1) : ''; if (t !== null && p && (t !== p || !numeric(p) || CON[lang][a[1]])) hit++; else if (t === null && letters(p) > 2) parts.push(p); return t ?? p; }); if (hit) { for (const p of parts) miss.add('· ' + p); return o.join(''); } } return null;
}
const fmt = s => lang === 'en' ? s.replace(/(\d),(?=\d)/g, '$1.').replace(/(\d) %/g, '$1%') : s;
/** Traduce un texto suelto. */
export function tx(s) {
  if (!col || typeof s !== 'string' || !s) return s; let v = cache.get(s); if (v !== undefined) return v; const m = /^(\s*)([^]*?)(\s*)$/.exec(s), c = m[2]; if (letters(c) < 1) v = fmt(s); else { const t = find(c); if (t === null && letters(c) > 2 && !/^[\d.,]+ (m\/s, Mach|kg\/|\/rad|1\/rad)/.test(c) && miss.size < 3000) miss.add(c); v = m[1] + fmt(t ?? c) + m[3]; } if (cache.size > 30000) cache.clear(); cache.set(s, v); return v;
}
/** Traduce el texto y los rótulos de un trozo de HTML o SVG. */
export function tr(h) {
  if (!col || typeof h !== 'string') return h; const a = h.split(/(<[a-zA-Z/!][^>]*>)/); for (let i = 0; i < a.length; i++) { const q = a[i]; if (!q) continue; if (i % 2 === 0) { a[i] = tx(q); continue; } let t = q; if (/ (title|aria-label|placeholder|label)="/.test(t)) t = t.replace(/ (title|aria-label|placeholder|label)="([^"]*)"/g, (_, k, v) => ` ${k}="${tx(v)}"`); if (t.startsWith('<input')) { if (/ data-s| id="cfgname"/.test(t)) t = t.replace(/ value="([^"]*)"/, (_, v) => ` value="${tx(v)}"`); else if (lang === 'en') t = t.replace(/ value="(-?\d+),(\d+)"/, ' value="$1.$2"'); } a[i] = t; } return a.join('');
}
/** Los textos de los lienzos pasan por aquí. Con raw a true se dejan como están, por ejemplo los nombres de los pueblos. */
if (typeof CanvasRenderingContext2D !== 'undefined') for (const k of ['fillText', 'strokeText', 'measureText']) { const f = CanvasRenderingContext2D.prototype[k]; CanvasRenderingContext2D.prototype[k] = function (t, ...r) { return f.call(this, this.raw ? t : tx(String(t)), ...r); }; }
/** Cabeceras de los CSV. */
const H = { altura_m: ['altitude_m', 'alcada_m'], este_m: ['east_m', 'est_m'], norte_m: ['north_m', 'nord_m'], empuje_N: ['thrust_N', 'empenta_N'], resistencia_N: ['drag_N', 'resistencia_N'], margen_cal: ['margin_cal', 'marge_cal'], inclinacion_deg: ['tilt_deg', 'inclinacio_deg'], cabeceo_Hz: ['pitch_Hz', 'capcineig_Hz'], amortiguamiento: ['damping', 'esmorteiment'], giro_Hz: ['spin_Hz', 'gir_Hz'], deflexion_deg: ['deflection_deg', 'deflexio_deg'], caida_este_m: ['landing_east_m', 'caiguda_est_m'], caida_norte_m: ['landing_north_m', 'caiguda_nord_m'], caida_1a_etapa_este_m: ['stage1_landing_east_m', 'caiguda_1a_etapa_est_m'], caida_1a_etapa_norte_m: ['stage1_landing_north_m', 'caiguda_1a_etapa_nord_m'] };
export const head = k => col && H[k] ? H[k][col - 1] : k;
export const FLAG = {
  en: '<svg viewBox="0 0 30 20" class="fl"><path fill="#012169" d="M0 0h30v20H0z"/><path d="M0 0l30 20M30 0L0 20" stroke="#fff" stroke-width="4"/><path d="M0 0l15 10M30 20L15 10" stroke="#C8102E" stroke-width="1.6" transform="translate(0 .7)"/><path d="M30 0L15 10M0 20l15-10" stroke="#C8102E" stroke-width="1.6" transform="translate(0 -.7)"/><path d="M15 0v20M0 10h30" stroke="#fff" stroke-width="6.6"/><path d="M15 0v20M0 10h30" stroke="#C8102E" stroke-width="4"/></svg>',
  ca: '<svg viewBox="0 0 30 20" class="fl"><path fill="#FCDD09" d="M0 0h30v20H0z"/><path d="M0 3.330h30M0 7.780h30M0 12.220h30M0 16.670h30" stroke="#DA121A" stroke-width="2.220"/></svg>',
  es: '<svg viewBox="0 0 30 20" class="fl"><path fill="#AA151B" d="M0 0h30v20H0z"/><path fill="#F1BF00" d="M0 5h30v10H0z"/><path fill="#AA151B" d="M7.500 7.500h3.400v3.600a1.700 1.700 0 0 1-3.400 0z" opacity=".85"/></svg>' };
