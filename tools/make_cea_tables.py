"""Genera src/data/cea.json con NASA CEA (pip install cea). Equilibrio, camara infinita."""
import json, numpy as np, cea
P={
 'N2O/Etanol':(["C2H5OH(L)","N2O"],[298.15,298.15],[1.5,2,2.5,3,3.5,4,4.5,5,5.5,6,7,8]),
 'LOX/Etanol':(["C2H5OH(L)","O2(L)"],[298.15,90.17],[.7,.9,1.0,1.1,1.2,1.3,1.4,1.5,1.6,1.8,2.0,2.3]),
 'LOX/RP-1':(["RP-1","O2(L)"],[298.15,90.17],[1.4,1.6,1.8,2.0,2.2,2.3,2.4,2.5,2.6,2.8,3.0,3.4]),
 'LOX/CH4':(["CH4(L)","O2(L)"],[111.6,90.17],[1.8,2.1,2.4,2.6,2.8,3.0,3.2,3.4,3.6,3.8,4.0,4.5]),
}
PC=[10,15,20,30,40,60,80,100]
out={}
for k,(names,T,OF) in P.items():
    reac=cea.Mixture(names); prod=cea.Mixture(names,products_from_reactants=True)
    sol=cea.RocketSolver(prod,reactants=reac)
    t={'of':OF,'pc':PC,'cstar':[],'gamma':[],'Tc':[],'mw':[],'check':[]}
    for of in OF:
        rows=[[],[],[],[]]
        for pc in PC:
            w=reac.of_ratio_to_weights(np.array([0.,1.]),np.array([1.,0.]),of)
            hc=reac.calc_property(cea.ENTHALPY,w,np.array(T))/cea.R
            r=cea.RocketSolution(sol); sol.solve(r,w,float(pc),[pc/1.01325],supar=[8.0],hc=hc,iac=True)
            assert r.converged,(k,of,pc)
            rows[0].append(round(float(max(r.c_star)),1)); 
            i=1 # garganta
            rows[1].append(round(float(r.gamma_s[i]),4)); rows[2].append(round(float(r.T[0]),0)); rows[3].append(round(float(r.MW[0]),3))
            if pc==30 : t['check'].append([of,pc]+[round(float(x),4) for x in (r.ae_at[2],r.Isp[2],r.Isp_vacuum[2],r.ae_at[3],r.Isp_vacuum[3],r.Mach[1])])
        for a,b in zip(('cstar','gamma','Tc','mw'),rows): t[a].append(b)
    out[k]=t; print(k,t['cstar'][5],t['gamma'][5],t['Tc'][5],t['check'][5])
json.dump(out,open('src/data/cea.json','w'),separators=(',',':'),ensure_ascii=False)
