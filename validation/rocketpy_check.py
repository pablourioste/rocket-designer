"""Repite los mismos vuelos en RocketPy (pip install rocketpy) con la misma curva de Cd, empuje, masas y viento."""
import json, math, warnings; warnings.filterwarnings('ignore')
from rocketpy import Environment, Rocket, GenericMotor, Flight
out=[]
for c in json.load(open('validation/data/rocketpy_cases.json')):
    d=c['d']; L=c['L']; p=d['prop']; f=d['fins']; R=d['body']['dia']/2
    env=Environment(latitude=40,longitude=0,elevation=0); W=d['launch']['wind']
    env.set_atmospheric_model(type='custom_atmosphere',wind_u=0,wind_v=lambda h:-W*min(2,(max(h,1)/10)**.14))
    lm=p['len']; rm=p['dia']/2
    m=GenericMotor(thrust_source=[[a,b] for a,b in zip(p['t'],p['F'])],burn_time=p['t'][-1],chamber_radius=rm*.9,chamber_height=lm*.999,chamber_position=0,propellant_initial_mass=p['massProp'],nozzle_radius=.02,
        dry_mass=c['motorDry'],center_of_dry_mass_position=0,dry_inertia=(c['motorDry']*(lm**2/12+rm**2/4),)*2+(c['motorDry']*rm**2/2,),nozzle_position=-lm/2,coordinate_system_orientation='nozzle_to_combustion_chamber')
    y=c['dry']; r=Rocket(radius=R,mass=y['m'],inertia=(y['Iyy'],y['Iyy'],y['Ixx']),power_off_drag=c['cd'],power_on_drag=c['cd'],center_of_mass_without_motor=0,coordinate_system_orientation='tail_to_nose')
    cg=y['cg']; r.add_motor(m,position=cg-(L-lm/2)); r.add_nose(length=d['nose']['len'],kind='von karman',position=cg)
    r.add_trapezoidal_fins(n=4,root_chord=f['root'],tip_chord=f['tip'],span=f['span'],sweep_length=f['sweep'],position=cg-(d['nose']['len']+d['body']['len']-f['gap']-f['root']))
    r.set_rail_buttons(0.3-(L-cg)+.4,0.3-(L-cg))
    F=Flight(rocket=r,environment=env,rail_length=d['launch']['rail'],inclination=90-d['launch']['angle'],heading=0,terminate_on_apogee=True)
    o=dict(name=c['name'],apogeo=float(F.apogee),vmax=float(F.max_speed),mach=float(F.max_mach_number),tapo=float(F.apogee_time),vrail=float(F.out_of_rail_velocity),deriva=float(math.hypot(F.apogee_x,F.apogee_y)))
    s=c['mine']; o['mio']=dict(apogeo=s['apogee'],vmax=s['vmax'],mach=s['mmax'],tapo=s['tApo'],vrail=s['vrail'])
    out.append(o); print(o['name']); [print(f"   {k:7s} RocketPy {o[k]:9.2f}  Propio {v:9.2f}  {100*(v/o[k]-1):+.2f}%") for k,v in o['mio'].items()]
json.dump(out,open('validation/data/rocketpy_result.json','w'),indent=1)
