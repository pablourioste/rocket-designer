'''Extrae el descenso medido (altímetro y GPS) de los vuelos de ejemplo de RocketPy (MIT) a validation/caidas.json.
  python validation/extraer_caidas.py RUTA/RocketPy
CdS, altura de apertura y masas son los que publica cada equipo en su cuaderno. Tiempos desde el apogeo; x este, y norte desde el apogeo [m].'''
import json, csv, sys, os, warnings, numpy as np
warnings.filterwarnings('ignore'); RP = os.path.abspath(sys.argv[1]); R = RP + '/data/rockets/'; H = os.path.dirname(os.path.abspath(__file__))
def rd(p, cols=(0, 1), sk=1):
    o = []
    for r in list(csv.reader(open(R + p, errors='ignore')))[sk:]:
        try: v = [float(r[c]) for c in cols]
        except (ValueError, IndexError): continue
        if np.all(np.isfinite(v)): o.append(v)
    return np.array(o)
def perfil(fecha, lat, lon, el):
    from rocketpy import Environment
    e = Environment(date=fecha, latitude=lat, longitude=lon, elevation=el, datum='WGS84', timezone='Portugal'); e.set_atmospheric_model(type='Reanalysis', file=RP + '/data/weather/euroc_2023_all_windows.nc', dictionary='ECMWF')
    z = np.arange(0, 3700, 150.); g = lambda f: [round(float(f(el + q)), 3) for q in z]; return dict(z=z.tolist(), u=g(e.wind_velocity_x), v=g(e.wind_velocity_y), T=g(e.temperature), p=g(e.pressure))
V = lambda k: json.load(open(f'{H}/vuelos/{k}.json'))
def vuelo(k): f = V(k); return dict(m=f['m'][-1], r=f['r'], elev=f['elev'], z=f['z'], u=f['u'], v=f['v'], T=f['T'], p=f['p'])
FT = .3048; ndrt = rd('NDRT_2020/ndrt_2020_flight_data.csv', (3, 4)); ndrt[:, 1] *= FT
j3 = rd('juno3/cots_GNSS.csv', (0, 1, 4, 5)); j3[:, 1] = (j3[:, 1] - 4583) * FT
hal, halg = rd('astg/altimeter_halcyon.csv'), rd('astg/gnss_halcyon.csv', (0, 1, 2)); cam, camg = rd('camoes/flight_data.csv'), rd('camoes/gnss_flight.csv', (0, 1, 2))
C = [ # nombre, aire y masa, altura(t), gps(t, lat, lon), CdS del freno, CdS del principal, altura del principal, retardo, nota
  ('Genesis', vuelo('genesis'), rd('genesis/flight_data_faraday.csv'), None, .285, 1.1, 870, 1, ''),
  ('Bella Lui', vuelo('bella_lui'), rd('EPFL_Bella_Lui/bella_lui_flight_data_filtered.csv', (2, 3)), None, np.pi / 4, 0, 0, 1, ''),
  ('NDRT', vuelo('ndrt_2020'), ndrt, None, 1.5 * np.pi * .6096 ** 2 / 4, 2.2 * np.pi * 3.048 ** 2 / 4, 167.64, 1, ''),
  ('Valkyrie', vuelo('valkyrie'), rd('valkyrie/flightInfo_merged.csv'), None, .2589, 0, 0, 1.73, 'solo se ve abrir el freno'),
  ('Andromeda', vuelo('andromeda'), rd('andromeda/flight_data.csv', (0, 3)), None, .8467 + 8.363, 0, 0, 0, 'los dos paracaídas salieron en el apogeo'),
  ('Lince', vuelo('lince'), rd('lince/main_data.csv'), None, 3.9, 0, 0, 0, ''),
  ('Juno III', vuelo('juno3'), j3[:, :2], j3[:, [0, 2, 3]], .885, 0, 0, .5, ''),
  ('Camões', dict(m=22.8, r=.0715, elev=107, **perfil((2023, 10, 14, 14), 39.39, -8.2895, 107)), cam, camg, .33, 0, 0, 1.5, 'solo actuó el freno'),
  ('Halcyon', dict(m=25.283, r=.0775, elev=130, **perfil((2023, 10, 13, 14), 39.3887, -8.2878, 130)), hal, halg, 9.621, 0, 0, 5, ''),
  ('Cavour', vuelo('cavour'), rd('polito/altimeter_cavour.csv'), rd('polito/altimeter_cavour.csv', (0, 3, 4)), None, 0, 0, 0, 'sin paracaídas abierto'),
  ('Astra', vuelo('astra'), rd('astra/flight_data.csv'), None, None, 0, 0, 0, 'sin paracaídas abierto')] # Erebus queda fuera: su registro baja 3000 m en 14 s desde parado, imposible
O = []
for n, a, h, g, d, mn, zm, lag, nota in C:
    h = h[np.argsort(h[:, 0])]; i = int(h[:, 1].argmax()); t0 = h[i, 0]; T = h[i:]; fin = np.argmax(T[:, 1] < 15) or len(T); T = T[:fin]; T = T[::max(1, len(T) // 120)]
    k = (np.array(a['z']) < T[0, 1] + 600); air = {q: [round(float(x), 4) for x, s in zip(a[q], k) if s] for q in ('z', 'u', 'v', 'T', 'p')}
    e = dict(name=n, m=a['m'], r=a['r'], elev=a['elev'], **air, drogue=d and round(float(d), 4), main=round(float(mn), 4), zMain=zm, lag=lag, nota=nota, t=[round(float(x - t0), 2) for x in T[:, 0]], h=[round(float(x), 1) for x in T[:, 1]])
    if g is not None:
        g = g[np.argsort(g[:, 0])]; q = g[(g[:, 0] >= t0 - 1.5) & (g[:, 0] <= t0 + T[-1, 0] - t0 + .5)]; la0, lo0 = np.interp(t0, g[:, 0], g[:, 1]), np.interp(t0, g[:, 0], g[:, 2]); x = (q[:, 2] - lo0) * 111320 * np.cos(np.radians(la0)); y = (q[:, 1] - la0) * 110990; s = max(1, len(q) // 60)
        w = (g[:, 0] > t0 - 6) & (g[:, 0] < t0 + 3); vx = np.polyfit(g[w, 0], g[w, 2], 1)[0] * 111320 * np.cos(np.radians(la0)) if w.sum() > 5 else 0; vy = np.polyfit(g[w, 0], g[w, 1], 1)[0] * 110990 if w.sum() > 5 else 0
        e['gps'] = dict(t=[round(float(v - t0), 2) for v in q[::s, 0]], x=[round(float(v)) for v in x[::s]], y=[round(float(v)) for v in y[::s]], v0=[round(float(vx), 1), round(float(vy), 1)])
    O.append(e); print(n, len(e['t']), e['t'][-1], 'gps' in e and (e['gps']['v0'], e['gps']['x'][-1], e['gps']['y'][-1]))
json.dump(O, open(H + '/caidas.json', 'w'), ensure_ascii=False, separators=(',', ':'))
