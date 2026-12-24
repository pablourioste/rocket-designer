'''Extrae los vuelos reales de los cuadernos de ejemplo de RocketPy (MIT) a validation/vuelos/*.json.

  git clone https://github.com/RocketPy-Team/RocketPy && pip install rocketpy netCDF4
  python validation/extraer_vuelos.py volcar  RUTA/RocketPy genesis_flight_sim.ipynb   (uno por cuaderno)
  python validation/extraer_vuelos.py compactar RUTA/RocketPy

Los JSON del repositorio salieron del commit d703905 de RocketPy. El apogeo medido es el de docs/examples/index.rst.
Fuera: Camoes (lleva aerofrenos), Hedy (faltan archivos en el repositorio) y Halcyon (su simulación no terminó a tiempo).
Valkyrie no trae la atmósfera del día y vuela con la estándar.'''
import sys, tempfile, os
CMD, RP = sys.argv[1], os.path.abspath(sys.argv[2]); TMP = os.path.join(tempfile.gettempdir(), 'vuelos_rp'); os.makedirs(TMP, exist_ok=True); AQUI = os.path.dirname(os.path.abspath(__file__))
if CMD == 'volcar':
    import json,sys,os,re,warnings,numpy as np; warnings.filterwarnings('ignore')
    import matplotlib; matplotlib.use('Agg')
    import rocketpy
    name=sys.argv[3]
    os.chdir(os.path.join(RP, 'docs/examples')); nb=json.load(open(name)); g={'__name__':'nb'}; errs=[]
    class IP: 
        def __getattr__(s,k): return lambda *a,**k: None
    g['get_ipython']=lambda: IP()
    for i,c in enumerate(nb['cells']):
        if c['cell_type']!='code': continue
        s='\n'.join(l for l in ''.join(c['source']).split('\n') if not re.match(r'\s*[%!]',l))
        try: exec(compile(s,f'c{i}','exec'),g)
        except Exception as e: errs.append((i,type(e).__name__+': '+str(e)[:160]))
    from rocketpy import Flight,Environment,Rocket
    from rocketpy.simulation import FlightDataImporter
    fl={k:v for k,v in g.items() if isinstance(v,Flight)}
    k=next((q for q in ('test_flight','flight','flight_reanalysis') if q in fl),list(fl)[0]) if fl else None
    if not k: print('SIN VUELO',errs); sys.exit()
    F=fl[k]; R=F.rocket; E=F.env; M=R.motor; tb=float(M.burn_out_time)
    f=lambda q,x: float(q.get_value_opt(x)) if hasattr(q,'get_value_opt') else float(q(x))
    def G(fn,xs): 
        o=[]
        for x in xs:
            try: o.append(float(fn(float(x))))
            except Exception as e: o.append(None)
        return o
    el=float(E.elevation); ap=float(F.apogee)-el; zt=max(ap*1.15,1200)
    zs=np.concatenate([np.linspace(0,200,9),np.linspace(300,zt,40)]); ts=np.linspace(0,tb,41); Ms=np.linspace(0.02,max(1.5,float(F.max_mach_number)*1.2),40)
    surf=[]
    for s,p in R.aerodynamic_surfaces:
        z=p.z if hasattr(p,'z') else float(p); d={'type':type(s).__name__,'pos':float(z)}
        for a in ('length','kind','base_radius','rocket_radius','top_radius','bottom_radius','n','root_chord','tip_chord','span','sweep_length','cant_angle','bluffness','power'):
            if hasattr(s,a):
                v=getattr(s,a)
                try: d[a]=float(v) if not isinstance(v,str) else v
                except Exception: pass
        surf.append(d)
    meas=None
    for q,v in g.items():
        if isinstance(v,FlightDataImporter) and hasattr(v,'altitude'):
            A=v.altitude.get_source() if hasattr(v.altitude,'get_source') else v.altitude.source; A=np.array(A); meas=A; break
    for q in ('actual_z',):
        if q in g:
            try: meas=np.array(g[q])if not hasattr(g[q],'source') else np.array(g[q].source)
            except Exception: pass
    if meas is not None:
        meas=meas[np.isfinite(meas).all(1)]; i=np.unique(np.linspace(0,len(meas)-1,min(len(meas),900)).astype(int)); meas=meas[i].round(3).tolist()
    ta=float(F.apogee_time); tt=np.linspace(0,ta,120)
    o=dict(file=name,var=k,mass_dry=float(R.dry_mass),mass_nomotor=float(R.mass),radius=float(R.radius),orient=R.coordinate_system_orientation,csys=R._csys,I_dry=float(R.dry_I_11),
     t=ts.tolist(),m=G(R.total_mass,ts),cg=G(R.center_of_mass,ts),I=None,thrust=G(M.thrust,np.linspace(0,tb,240)),tb=tb,Itot=float(M.total_impulse),nozzle=float(R.nozzle_position),rn=float(M.nozzle_radius),mprop0=float(M.propellant_initial_mass),
     cdOff=G(R.power_off_drag_by_mach if hasattr(R,'power_off_drag_by_mach') else R.power_off_drag,Ms),cdOn=G(R.power_on_drag_by_mach if hasattr(R,'power_on_drag_by_mach') else R.power_on_drag,Ms),M=Ms.tolist(),surf=surf,rail=float(F.rail_length),railEff=float(F.effective_1rl),inc=float(F.inclination),head=float(F.heading),elev=el,lat=float(E.latitude),lon=float(E.longitude),date=str(getattr(E,'date',None)),
     z=zs.tolist(),u=G(E.wind_velocity_x,zs+el),v=G(E.wind_velocity_y,zs+el),T=G(E.temperature,zs+el),p=G(E.pressure,zs+el),rho=G(E.density,zs+el),
     sm=[float(R.static_margin(0)),float(R.static_margin(tb))],cp0=float(R.cp_position(0.1)),
     rp=dict(apogee=ap,ta=ta,vmax=float(F.max_speed),mmax=float(F.max_mach_number),amax=float(F.max_acceleration),vrail=float(F.out_of_rail_velocity),x=float(F.apogee_x),y=float(F.apogee_y),t=tt.tolist(),zt=[float(F.z(t))-el for t in tt]),meas=meas,errs=errs)
    try: o['I']=[float(F.rocket.dry_I_11)]; 
    except Exception: pass
    tt2=ts
    try:
        # inercia transversal total respecto al CG
        mu=[]; 
        for t in ts:
            mp=float(M.propellant_mass(t)); cp=float(R.center_of_propellant_position(t)); cd=float(R.center_of_dry_mass_position); c=float(R.center_of_mass(t)); mu.append(float(R.dry_I_11)+float(R.dry_mass)*(cd-c)**2+float(M.propellant_I_11(t))+mp*(cp-c)**2)
        o['I']=mu
    except Exception as e: o['Ierr']=str(e)
    o['clase']=type(M).__name__; o['airbrakes']=len(getattr(R,'air_brakes',[]) or [])
    json.dump(o,open(f"{TMP}/{name.split('_flight')[0]}.json",'w'))
    print('OK',name[:18],type(M).__name__,'ap',round(ap),'mmax',round(o['rp']['mmax'],2),'medida',(round(max(a[1] for a in meas)),len(meas),round(min(a[1] for a in meas))) if meas else None,'surf',[s['type'] for s in surf],'Cd.3',round(np.interp(.3,o['M'],o['cdOff']),3),'err',errs[:2],o.get('Ierr'),'frenos',o['airbrakes'])

else:
    import json,re,glob,os,numpy as np
    off={'valetudo':('Valetudo',2019,825.39,860),'bella_lui':('Bella Lui',2020,460.50,458.97),'ndrt_2020':('NDRT',2020,1296.77,1316.75),'andromeda':('Andromeda',2022,3614.95,3415),'astra':('Astra',2022,3043.07,3250),'erebus':('Erebus',2022,2750.90,3020),'prometheus_2022':('Prometheus',2022,4190.05,3898.37),'cavour':('Cavour',2023,2818.90,2789),'juno3':('Juno III',2023,3026.05,3213),'genesis':('Genesis',2023,3076.45,2916),'halcyon':('Halcyon',2023,3212.78,3450),'lince':('Lince',2023,3284.12,3587),'defiance':('Defiance',2024,9238.01,9308.32),'valkyrie':('Valkyrie',2025,2247.84,2098.02)}
    KIND={'vonKarman':'vonkarman','Von Karman':'vonkarman','tangent':'ogiva','elliptical':'elipse','conical':'cono','ogive':'ogiva'}
    def perm(n):
        for f in glob.glob(f'{RP}/docs/examples/{n}*.ipynb'):
            t=''.join(''.join(c['source'])+'\n' for c in json.load(open(f))['cells'] if c['cell_type']=='markdown'); m=re.search(r'[Pp]ermission.*?(?:\n|$)',t); return m.group(0).strip()[:200] if m else None
    def th(x,y,n,eps):
        # Reduce puntos conservando forma (Douglas-Peucker en escala relativa)
        x=np.array(x,float);y=np.array(y,float);keep={0,len(x)-1};st=[(0,len(x)-1)]
        while st:
            a,b=st.pop()
            if b-a<2: continue
            l=y[a]+(y[b]-y[a])*(x[a+1:b]-x[a])/((x[b]-x[a]) or 1);e=np.abs(y[a+1:b]-l);i=int(e.argmax())
            if e[i]>eps: keep.add(a+1+i);st+=[(a,a+1+i),(a+1+i,b)]
        k=sorted(keep);return x[k],y[k]
    R=lambda a,n=4:[None if v is None else float(f'{v:.{n}g}') for v in a]
    for k,(nm,yr,sp,me) in off.items():
        p=f'{TMP}/{k}.json'
        if not os.path.exists(p): print('falta',k); continue
        d=json.load(open(p)); s=d['csys']; no=[q for q in d['surf'] if q['type']=='NoseCone'][0]; x=lambda z:round((no['pos']-z)*s,4)
        fins=[dict(n=int(q['n']),root=round(q['root_chord'],4),tip=round(q['tip_chord'],4),span=round(q['span'],4),sweep=round(q['sweep_length'],4),r=round(q['rocket_radius'],5),x=x(q['pos'])) for q in d['surf'] if q['type']=='TrapezoidalFins']
        tail=[dict(x=x(q['pos']),len=round(q['length'],4),r0=round(q['top_radius'],5),r1=round(q['bottom_radius'],5)) for q in d['surf'] if q['type']=='Tail']
        F=np.linspace(0,d['tb'],240); ft,ff=th(F,d['thrust'],0,max(d['thrust'])*.004); I0=np.trapezoid(d['thrust'],F); ff=ff*d['Itot']/np.trapezoid(ff,ft)
        Mm=max(.3,d['rp']['mmax']*1.15); cd=[(m,a,b) for m,a,b in zip(d['M'],d['cdOff'],d['cdOn']) if m<=Mm and a and a>.05]
        me_=None
        if d['meas'] and k!='juno3':
            a=np.array(d['meas'],float); i=int(a[:,1].argmax()); top=a[i,1]; j=i
            t0=a[np.argmax(a[:,1]>top*.02),0]; a=a[a[:,0]<=a[i,0]+1]; mt,mz=th(a[:,0],a[:,1],0,max(4,top*.002)); me_=[R(mt),R(mz)]
            # solo hasta el apogeo
        o=dict(id=k,name=nm,year=yr,perm=perm(k),motor=d['clase'],apMed=me,apRPpub=sp,rp=dict(ap=round(d['rp']['apogee'],1),t=round(d['rp']['ta'],2),mmax=round(d['rp']['mmax'],3),vrail=round(d['rp']['vrail'],2),sm=[round(q,2) for q in d['sm']]),
          nose=dict(shape=KIND[no['kind']],len=round(no['length'],4)),r=d['radius'],fins=fins,tail=tail,xe=x(d['nozzle']),rn=round(d['rn'],4),
          t=R(d['t'][::4]),m=R(d['m'][::4],5),cg=[round((no['pos']-c)*s,4) for c in d['cg'][::4]],I=R(d['I'][::4]),Ft=R(ft),F=R(ff),
          M=R([c[0] for c in cd][::1],3),cdOff=R([c[1] for c in cd],3),cdOn=R([c[2] for c in cd],3),
          rail=round(d['railEff'],3),inc=d['inc'],head=d['head'],elev=round(d['elev'],1),z=R(d['z']),u=R(d['u'],3),v=R(d['v'],3),T=R(d['T'],5),p=R(d['p'],6),std=k=='valkyrie',meas=me_)
        json.dump(o,open(f'{AQUI}/vuelos/{k}.json','w'),separators=(',',':'),ensure_ascii=False); print(k,os.path.getsize(f'{AQUI}/vuelos/{k}.json'),o['perm'],len(me_[0]) if me_ else None,me_[0][-1] if me_ else '',max(me_[1]) if me_ else '')
